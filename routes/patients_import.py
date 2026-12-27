"""
routes/patients_import.py — CSV import/export, global search, audit log, and post-op gap detection.
"""
import json, hashlib, hmac, re, csv, io, datetime, logging, unicodedata
from flask import Blueprint, request, jsonify, Response, current_app
from database import get_db, current_user, add_notif, require_role, log_audit
from llm import call_llm, SYSTEM_IMPORT
from security_utils import decrypt_patient, decrypt_field, encrypt_patient_fields, sanitize
from routes.patients_helpers import _build_patient, _anonymize, _auto_create_account, _next_patient_id, _assert_owns_patient

logger = logging.getLogger(__name__)

bp = Blueprint('patients_import', __name__)


_AI_IMPORT_MAX = 6000  # characters: about what the answer (3000 tokens) can give back

_COLUMNS = {
    "nom": "nom", "nom de famille": "nom", "last name": "nom", "prenom": "prenom", "first name": "prenom",
    "ddn": "ddn", "date de naissance": "ddn", "date naissance": "ddn", "naissance": "ddn", "ne le": "ddn", "nee le": "ddn",
    "sexe": "sexe", "genre": "sexe", "telephone": "telephone", "tel": "telephone", "portable": "telephone", "mobile": "telephone",
    "email": "email", "e mail": "email", "mail": "email", "courriel": "email", "adresse e mail": "email",
    "antecedents": "antecedents", "allergies": "allergies", "allergie": "allergies",
}


def _key(label):
    plain = unicodedata.normalize('NFD', str(label or '').lower()).encode('ascii', 'ignore').decode()
    return _COLUMNS.get(re.sub(r'[^a-z]+', ' ', plain).strip())


def _iso_date(v):
    """French or ISO date to ISO; '' when it cannot be read with certainty."""
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y"):
        try:
            return datetime.datetime.strptime(str(v or '').strip()[:10], fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return ''


def _read_table(text):
    """Patients of a CSV whose header names at least 'nom' and 'prénom'. None if it is not one."""
    text = text.lstrip('\ufeff').strip()
    first = text.split('\n', 1)[0]
    sep = max(',;\t', key=first.count)
    rows = list(csv.reader(io.StringIO(text), delimiter=sep))
    head = [_key(c) for c in rows[0]] if rows else []
    if 'nom' not in head or 'prenom' not in head:
        return None
    out = []
    for r in rows[1:]:
        p = {}
        for k, v in zip(head, r):
            if k and v.strip() and not p.get(k):
                p[k] = v.strip()
        p["ddn"]  = _iso_date(p.get("ddn"))
        p["sexe"] = {"m": "M", "h": "M", "f": "F"}.get(p.get("sexe", "")[:1].lower(), "")
        for k in ("antecedents", "allergies"):
            p[k] = [x.strip() for x in re.split(r'[,;|]', p.get(k, "")) if x.strip()]
        out.append(p)
    return out


def _parse_ai_list(answer):
    """The JSON array in an AI answer, or None."""
    clean = re.sub(r'```(?:json)?|```', '', answer or '').strip()
    m = re.search(r'\[.*\]', clean, re.DOTALL) or re.search(r'\{.*\}', clean, re.DOTALL)
    try:
        data = json.loads(m.group(0))
    except (AttributeError, ValueError):
        return None
    return data if isinstance(data, list) else [data]


@bp.route('/api/import/csv', methods=['POST'])
def import_csv():
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    data     = request.json or {}
    csv_text = data.get('content', '')

    if not csv_text.strip():
        return jsonify({"ok": False, "error": "La liste est vide."}), 400

    # A table with a clear header is read here: complete whatever its length, and no name leaves the server.
    patients_list = _read_table(csv_text)
    if patients_list is None:
        # Free text or unknown columns: the AI sorts it out. It reads a limited length, so say so
        # instead of importing half a list in silence.
        if len(csv_text) > _AI_IMPORT_MAX:
            return jsonify({"ok": False, "error": "Cette liste est trop longue pour être lue sans titres de colonnes. "
                            "Ajoutez une première ligne « Nom, Prénom, Date de naissance, E-mail », ou importez-la en plusieurs parties."}), 413
        try:
            result_str = call_llm(f"Extrais tous les patients de ce texte et retourne le JSON:\n{csv_text}", SYSTEM_IMPORT, max_tokens=3000)
        except Exception as e:
            logger.error(f"LLM import failed: {e}")
            return jsonify({"ok": False, "error": "Service IA indisponible, réessayez dans quelques minutes."}), 503
        patients_list = _parse_ai_list(result_str)
        if patients_list is None:
            return jsonify({"ok": False, "error": "La liste n'a pas pu être lue. Vérifiez son contenu, puis réessayez."}), 422
    patients_list = [p for p in patients_list if isinstance(p, dict) and (p.get("nom") or p.get("prenom"))]
    if not patients_list:
        return jsonify({"ok": False, "error": "Aucun patient trouvé dans cette liste."}), 422

    db = get_db()
    try:
        host  = request.host_url.rstrip('/')
        added = []
        for pd_data in patients_list:
            pid    = _next_patient_id(db)
            nom    = sanitize(pd_data.get("nom",""),    max_len=100)
            prenom = sanitize(pd_data.get("prenom",""), max_len=100)
            email  = sanitize(pd_data.get("email",""),  max_len=200)
            ddn_plain = sanitize(pd_data.get("ddn", ""), max_len=20)
            try:
                birth_year = int(ddn_plain[:4]) if len(ddn_plain) >= 4 else 0
            except (ValueError, TypeError):
                birth_year = 0
            pii = encrypt_patient_fields({
                "nom": nom, "prenom": prenom,
                "ddn":       ddn_plain,
                "telephone": sanitize(pd_data.get("telephone",""), max_len=30),
                "email":     email,
            })
            db.execute(
                "INSERT INTO patients (id,nom,prenom,ddn,sexe,telephone,email,antecedents,allergies,medecin_id,birth_year) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (pid, pii["nom"], pii["prenom"], pii["ddn"],
                 pd_data.get("sexe",""), pii["telephone"], pii["email"],
                 json.dumps(pd_data.get("antecedents",[])), json.dumps(pd_data.get("allergies",[])),
                 u['id'], birth_year)
            )
            creds = _auto_create_account(db, pid, nom=nom, prenom=prenom, email=email, app_host=host)
            added.append({"id": pid, "nom": nom, "prenom": prenom, "credentials": creds})
        db.commit()
        add_notif(db, "import", f"{len(added)} patient{'s' if len(added) > 1 else ''} importé{'s' if len(added) > 1 else ''}", "medecin", medecin_id=u['id'])
        return jsonify({"ok": True, "added": added, "count": len(added)})
    except Exception:
        db.rollback()
        logger.exception("import_csv failed")
        return jsonify({"ok": False, "error": "L'import a échoué. Aucun patient n'a été ajouté."}), 500


@bp.route('/api/patients/<pid>/export', methods=['GET'])
def export_patient(pid):
    u = current_user()
    if not u or u['role'] not in ('medecin', 'admin'):
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    _assert_owns_patient(db, u, pid)
    p = _build_patient(db, pid)
    if not p:
        return jsonify({"error": "Non trouvé"}), 404
    anon = {
        "code":           hmac.new(str(current_app.secret_key).encode(), p["id"].encode(), hashlib.sha256).hexdigest()[:10].upper(),
        "sexe":           p["sexe"],
        "age":            datetime.datetime.now().year - int(p["ddn"][:4]) if p.get("ddn") else 0,
        "antecedents":    p["antecedents"],
        "allergies":      p["allergies"],
        "date_chirurgie": p.get("date_chirurgie",""),
        "type_chirurgie": p.get("type_chirurgie",""),
        "historique":     [{k: v for k, v in h.items() if k not in ('id', 'patient_id', 'medecin', 'created_at', 'deleted', 'deleted_at')} for h in p["historique"]],
        "nb_rdv":         len(p["rdv"]),
        "export_date":    datetime.datetime.now().strftime("%Y-%m-%d")
    }
    return jsonify(anon)


@bp.route('/api/patients/export-csv', methods=['GET'])
@require_role('medecin')
def export_patients_csv():
    u = current_user()
    db = get_db()
    rows = db.execute(
        "SELECT id, nom, prenom, ddn, sexe, telephone, email, "
        "antecedents, allergies, date_chirurgie, type_chirurgie, created_at "
        "FROM patients WHERE medecin_id=? AND (deleted IS NULL OR deleted=0) ORDER BY nom, prenom",
        (u['id'],)
    ).fetchall()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["ID","Nom","Prénom","DDN","Sexe","Téléphone","Email",
                     "Antécédents","Allergies","Date chirurgie","Type chirurgie","Créé le"])
    for r in rows:
        p           = decrypt_patient(dict(r))
        antecedents = ', '.join(json.loads(p['antecedents'] or '[]'))
        allergies   = ', '.join(json.loads(p['allergies']   or '[]'))
        writer.writerow([
            p['id'], p['nom'], p['prenom'], p['ddn'], p['sexe'],
            p['telephone'], p['email'], antecedents, allergies,
            p['date_chirurgie'], p['type_chirurgie'], p['created_at']
        ])
    csv_content = output.getvalue()
    return Response(
        csv_content,
        mimetype='text/csv; charset=utf-8',
        headers={"Content-Disposition": "attachment; filename=patients_export.csv"}
    )


@bp.route('/api/search', methods=['GET'])
def search_global():
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify([]), 403
    q = request.args.get('q', '').strip()
    if len(q) < 2:
        return jsonify([])
    db  = get_db()
    ql  = f"%{q.lower()}%"
    results = []

    scope_where  = "WHERE p.medecin_id=? AND (p.deleted IS NULL OR p.deleted=0)" if u['role'] == 'medecin' else "WHERE (p.deleted IS NULL OR p.deleted=0)"
    scope_params = (u['id'],) if u['role'] == 'medecin' else ()
    pat_rows = db.execute(
        f"SELECT id, nom, prenom, ddn FROM patients p {scope_where}", scope_params
    ).fetchall()
    for r in pat_rows:
        dec     = decrypt_patient(dict(r))
        nom_l   = (dec['nom']    or '').lower()
        prenom_l = (dec['prenom'] or '').lower()
        id_l    = (dec['id']     or '').lower()
        if q in nom_l or q in prenom_l or q in id_l:
            results.append({
                "type":  "patient", "pid": dec["id"],
                "label": f"{dec['prenom']} {dec['nom']}",
                "sub":   f"Patient · {dec['ddn'] or '—'}"
            })

    del_filter = "AND (h.deleted IS NULL OR h.deleted=0)"
    scope_join = (
        f"JOIN patients p ON h.patient_id=p.id WHERE p.medecin_id=? {del_filter}"
        if u['role'] == 'medecin' else
        f"JOIN patients p ON h.patient_id=p.id WHERE 1=1 {del_filter}"
    )
    scope_params2 = (u['id'],) if u['role'] == 'medecin' else ()
    hist_rows = db.execute(
        f"SELECT h.id, h.patient_id, h.date, h.motif, h.diagnostic, p.nom, p.prenom "
        f"FROM historique h {scope_join} "
        f"AND (lower(h.motif) LIKE ? OR lower(h.diagnostic) LIKE ? OR lower(h.notes) LIKE ?)",
        scope_params2 + (ql, ql, ql)
    ).fetchall()
    for r in hist_rows:
        dec = decrypt_patient({"nom": r["nom"], "prenom": r["prenom"]})
        results.append({
            "type":  "consultation", "pid": r["patient_id"],
            "label": f"{r['motif'] or r['diagnostic'] or 'Consultation'}",
            "sub":   f"{dec['prenom']} {dec['nom']} · {r['date']}"
        })

    return jsonify(results[:12])


@bp.route('/api/patients/<pid>/audit', methods=['GET'])
@require_role('medecin')
def get_audit(pid):
    db = get_db()
    rows = db.execute(
        "SELECT a.*, u.username FROM audit_log a "
        "LEFT JOIN users u ON a.user_id = u.id "
        "WHERE a.patient_id=? ORDER BY a.created_at DESC LIMIT 100",
        (pid,)
    ).fetchall()
    return jsonify([{**dict(r), 'detail': decrypt_field(r['detail'] or '')} for r in rows])


@bp.route('/api/patients/<pid>/pdf', methods=['GET'])
@require_role('medecin', 'admin')
def patient_pdf(pid):
    """Patient summary for a colleague: identity, alerts, last visits, injections, prescriptions."""
    u  = current_user()
    db = get_db()
    p = _build_patient(db, pid)
    if not p:
        return jsonify({"error": "Non trouvé"}), 404
    try:
        pdf = _summary_pdf(db, p, u)
    except Exception:
        logger.exception("patient_pdf failed for %s", pid)
        return jsonify({"error": "Le PDF n'a pas pu être créé."}), 500
    log_audit(db, 'EXPORT', 'patients', pid, u['id'], pid, 'pdf')
    db.commit()
    return Response(pdf, mimetype='application/pdf', headers={
        "Content-Disposition": f'attachment; filename="patient_{pid}_{datetime.date.today().isoformat()}.pdf"',
        "Cache-Control": "private, no-store"})


def _summary_pdf(db, p, u):
    from reportlab.platypus import KeepTogether, Paragraph
    from routes import _pdf
    from routes._pdf import BODY, HEAD, date_fr, dose, num, table, txt

    SHOWN = 3  # consultations printed in full
    today = datetime.date.today().isoformat()
    para  = lambda s: Paragraph(s, BODY)
    names = lambda v: ', '.join(txt(x) for x in v or [] if x)

    op = f"{txt(p.get('type_chirurgie') or 'Opération')}, le {date_fr(p['date_chirurgie'])}" if p.get('date_chirurgie') else ''
    facts = [('Dossier', txt(p['id'])), ('Téléphone', txt(p.get('telephone'))), ('E-mail', txt(p.get('email'))),
             ('Antécédents', names(p['antecedents']) or 'Aucun renseigné'),
             ('Allergies', f"<b>{names(p['allergies'])}</b>" if names(p['allergies']) else 'Aucune renseignée'), ('Opération', op)]
    blocks = [table([[k, v] for k, v in facts if v], [1, 3.4], header=False)]

    def refraction(h, e):
        sph, cyl, axe = (txt(num(h.get(f'refraction_{e}_{k}'))) for k in ('sph', 'cyl', 'axe'))
        cyl = cyl and f"({cyl}{f' à {axe}°' if axe else ''})"
        return ' '.join(x for x in (sph, cyl) if x)

    def tonus(h, e):
        v = str(h.get(f'tension_{e}') or '').strip()
        try:
            high = float(v.replace(',', '.')) > _pdf.TONUS_ELEVE
        except ValueError:
            return txt(v)
        return f"<b>{txt(num(v))} mmHg, élevé</b>" if high else f"{txt(num(v))} mmHg"

    visits = sorted(p['historique'], key=lambda h: h.get('date') or '', reverse=True)
    blocks.append(Paragraph('Dernières consultations' if len(visits) > SHOWN else 'Consultations', HEAD))
    if not visits:
        blocks.append(para('Aucune consultation.'))
    for h in visits[:SHOWN]:
        rows = [[k, a, b] for k, a, b in (
            ('Acuité', txt(num(h.get('acuite_od'))), txt(num(h.get('acuite_og')))),
            ('Tonus', tonus(h, 'od'), tonus(h, 'og')),
            ('Réfraction', refraction(h, 'od'), refraction(h, 'og'))) if a or b]
        title = para(f"<b>{date_fr(h.get('date'))}, {txt(h.get('motif') or 'Consultation')}</b>")
        title.spaceBefore, title.spaceAfter = 8, 2
        texts = [para(f"{k} : {txt(h[f])}") for k, f in (('Diagnostic', 'diagnostic'), ('Traitement', 'traitement'),
                                                        ('Segment antérieur', 'segment_ant'), ('Notes', 'notes')) if h.get(f)]
        if texts and rows:
            texts[0].spaceBefore = 4
        # The title never stays alone at the bottom of a page; long notes may still flow over.
        blocks.append(KeepTogether([title] + ([table([['', 'OD', 'OG']] + rows, [1, 1.7, 1.7])] if rows else [])))
        blocks += texts
    older = p['historique_total'] - SHOWN
    if older > 0:
        blocks.append(para(f"Et {older} {'consultations plus anciennes' if older > 1 else 'consultation plus ancienne'}."))
        blocks[-1].spaceBefore = 6

    if p['ivt']:
        count = lambda e: sum(i['oeil'] == e for i in p['ivt'])
        blocks.append(Paragraph(f"Injections intravitréennes : OD {count('OD')}, OG {count('OG')}", HEAD))
        blocks.append(table([['Date', 'Œil', 'Numéro', 'Médicament']] + [
            [date_fr(i['date']), txt(i['oeil']), str(i['numero']), f"{txt(i['medicament'])} {txt(dose(i['dose']))}"] for i in p['ivt'][:8]], [1.2, .8, .9, 3]))
        if len(p['ivt']) > 8:
            n = len(p['ivt']) - 8
            blocks.append(para(f"Et {n} {'injections plus anciennes' if n > 1 else 'injection plus ancienne'}."))

    if p['ordonnances']:
        blocks.append(Paragraph('Dernières ordonnances', HEAD))
        for o in p['ordonnances'][:5]:
            c = o['contenu'] if isinstance(o['contenu'], dict) else {}
            what = names([m.get('nom') for m in c.get('medicaments') or [] if isinstance(m, dict)] or c.get('examens'))
            kind = {'medicaments': 'médicaments', 'lunettes': 'lunettes', 'bilan': 'examens'}.get(o['type'], txt(o['type']))
            blocks.append(para(f"{date_fr(o['date'])}, {kind}{f' : {what}' if what else ''}"))

    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    coming = [r for r in p['rdv'] if f"{r.get('date') or ''} {r.get('heure') or '23:59'}" >= now and r.get('statut') not in ('annulé', 'refusé', 'terminé')]
    if coming:
        blocks.append(Paragraph('Prochains rendez-vous', HEAD))
        blocks += [para(f"{date_fr(r['date'])} à {txt(r.get('heure'))}, {txt(r.get('type'))}") for r in coming[:5]]

    owner = db.execute("SELECT nom FROM users WHERE id=?", (p.get('medecin_id'),)).fetchone()
    doctor, practice = _pdf.doctor_identity(db, u['nom'] if u['role'] == 'medecin' else (decrypt_field(owner['nom']) if owner else ''), u)
    blocks.append(_pdf.signature(doctor))
    return _pdf.build('Résumé du dossier', p, doctor, practice, today, blocks, footer=f"Dossier {p['id']}, document confidentiel")


@bp.route('/api/postop-gaps', methods=['GET'])
@require_role('medecin')
def get_postop_gaps():
    """Return all overdue post-op follow-up steps for this doctor's patients."""
    u = current_user()
    db = get_db()
    today = datetime.date.today().isoformat()
    rows = db.execute("""
        SELECT s.id, s.patient_id, s.etape, s.date_prevue, s.statut,
               p.nom, p.prenom
        FROM suivi_postop s
        JOIN patients p ON s.patient_id = p.id
        WHERE p.medecin_id = ?
          AND s.statut = 'a_faire'
          AND s.date_prevue < ?
          AND (p.deleted IS NULL OR p.deleted = 0)
        ORDER BY s.date_prevue ASC
    """, (u['id'], today)).fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d['nom']    = decrypt_field(d.get('nom',    '') or '')
        d['prenom'] = decrypt_field(d.get('prenom', '') or '')
        result.append(d)
    return jsonify(result)
