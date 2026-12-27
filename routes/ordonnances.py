import json, uuid, datetime, logging
from flask import Blueprint, request, jsonify, Response
from database import get_db, current_user, require_role, log_audit, medecin_can_access_patient
from security_utils import decrypt_patient, encrypt_ordonnance_fields, decrypt_ordonnance_fields


logger = logging.getLogger(__name__)

bp = Blueprint('ordonnances', __name__)


@bp.route('/api/patients/<pid>/ordonnances', methods=['GET'])
def get_ordonnances(pid):
    u = current_user()
    if not u:
        return jsonify([]), 401
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    rows = db.execute(
        "SELECT * FROM ordonnances WHERE patient_id=? AND (deleted IS NULL OR deleted=0) ORDER BY date DESC",
        (pid,)
    ).fetchall()
    result = []
    for r in rows:
        o = decrypt_ordonnance_fields(dict(r))
        try:
            o['contenu'] = json.loads(o['contenu'] or '{}')
        except Exception:
            o['contenu'] = {}
        result.append(o)
    return jsonify(result)


@bp.route('/api/patients/<pid>/ordonnances', methods=['POST'])
def add_ordonnance(pid):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    data = request.json or {}
    db = get_db()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    if not db.execute("SELECT id FROM patients WHERE id=?", (pid,)).fetchone():
        return jsonify({"error": "Patient non trouvé"}), 404
    oid = "O" + str(uuid.uuid4())[:6].upper()
    raw = {"contenu": json.dumps(data.get('contenu', {})), "notes": data.get('notes', '')}
    enc = encrypt_ordonnance_fields(raw)
    db.execute(
        "INSERT INTO ordonnances (id,patient_id,date,medecin,type,contenu,notes) "
        "VALUES (?,?,?,?,?,?,?)",
        (oid, pid,
         data.get('date', datetime.date.today().isoformat()),
         u['nom'],
         data.get('type', 'medicaments'),
         enc['contenu'],
         enc['notes'])
    )
    log_audit(db, 'INSERT', 'ordonnances', oid, u['id'], pid,
              data.get('type', 'medicaments'))
    db.commit()
    return jsonify({"ok": True, "id": oid}), 201


@bp.route('/api/patients/<pid>/ordonnances/<oid>', methods=['DELETE'])
@require_role('medecin')
def delete_ordonnance(pid, oid):
    db = get_db()
    u = current_user()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    if not db.execute("SELECT id FROM ordonnances WHERE id=? AND patient_id=?", (oid, pid)).fetchone():
        return jsonify({"error": "Non trouvé"}), 404
    db.execute(
        "UPDATE ordonnances SET deleted=1, deleted_at=? WHERE id=? AND patient_id=?",
        (datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), oid, pid)
    )
    u = current_user()
    log_audit(db, 'DELETE', 'ordonnances', oid, u['id'] if u else None, pid, 'soft-delete')
    db.commit()
    return jsonify({"ok": True})


# ─── ORDONNANCE PDF EXPORT ────────────────────────────────────────────────────

_TITLES = {'medicaments': 'Ordonnance', 'lunettes': 'Ordonnance de lunettes', 'bilan': "Ordonnance d'examens"}


def _pdf_blocks(type_, contenu):
    """Prescription content as readable French, for each of the three types."""
    from reportlab.platypus import ListFlowable, ListItem, Paragraph
    from routes._pdf import BODY, num, table, txt

    data = contenu if isinstance(contenu, dict) else {}
    if type_ == 'lunettes':
        def eye(code, label):
            v = lambda k: txt(num(data.get(f'{code}_{k}')))
            axe, add = v('axe'), v('add') or txt(num(data.get('addition')))
            return [f"<b>{code.upper()}</b>, {label}", v('sph'), v('cyl'), f"{axe}°" if axe else '', add]
        blocks = [table([['', 'Sphère', 'Cylindre', 'Axe', 'Addition'], eye('od', 'œil droit'), eye('og', 'œil gauche')], [2, 1, 1, 1, 1])]
        if data.get('type_verre'):
            blocks.append(Paragraph(f"Verres {txt(data['type_verre'])}", BODY))
            blocks[-1].spaceBefore = 10
        return blocks

    if type_ == 'bilan':
        lines = [txt(x) for x in data.get('examens') or [] if x]
    else:
        # Old records may be a bare list, or use English keys.
        lines = []
        for m in data.get('medicaments') or (contenu if isinstance(contenu, list) else []):
            m = m if isinstance(m, dict) else {'nom': m}
            duree = str(m.get('duree') or m.get('duration') or '').strip()
            how = ', '.join(txt(x) for x in (m.get('posologie') or m.get('dosage'),
                                             duree and (duree if duree.lower().startswith('pendant') else f'pendant {duree}')) if x)
            lines.append(f"<b>{txt(m.get('nom') or m.get('name'))}</b>" + (f"<br/>{how}" if how else ''))
    if not lines:
        return [Paragraph("Cette ordonnance ne contient aucune ligne.", BODY)]
    return [ListFlowable([ListItem(Paragraph(x, BODY), spaceAfter=9) for x in lines],
                         bulletType='1', bulletFormat='%s.', bulletFontName='Geist', bulletFontSize=10.5, leftIndent=18)]


@bp.route('/api/patients/<pid>/ordonnances/<oid>/pdf', methods=['GET'])
@require_role('medecin')
def ordonnance_pdf(pid, oid):
    """The prescription as a printable A4 sheet."""
    db = get_db()
    u = current_user()
    p_row = db.execute("SELECT * FROM patients WHERE id=?", (pid,)).fetchone()
    o_row = db.execute("SELECT * FROM ordonnances WHERE id=? AND patient_id=? AND COALESCE(deleted, 0)=0", (oid, pid)).fetchone()
    if not p_row or not o_row:
        return jsonify({"error": "Non trouvé"}), 404
    o = decrypt_ordonnance_fields(dict(o_row))
    try:
        contenu = json.loads(o['contenu'] or '{}')
    except ValueError:
        contenu = {}
    try:
        from reportlab.platypus import Paragraph
        from routes import _pdf
        doctor, practice = _pdf.doctor_identity(db, o.get('medecin'), u)
        blocks = _pdf_blocks(o.get('type'), contenu)
        if o.get('notes'):
            blocks += [Paragraph('Remarque', _pdf.HEAD), Paragraph(_pdf.txt(o['notes']), _pdf.BODY)]
        blocks.append(_pdf.signature(doctor))
        pdf = _pdf.build(_TITLES.get(o.get('type'), 'Ordonnance'), decrypt_patient(dict(p_row)), doctor, practice,
                         o.get('date'), blocks, footer=f"Ordonnance {oid}")
    except Exception:
        logger.exception("ordonnance_pdf failed for %s", oid)
        return jsonify({"error": "Le PDF n'a pas pu être créé."}), 500
    log_audit(db, 'EXPORT', 'ordonnances', oid, u['id'], pid, 'pdf')
    db.commit()
    return Response(pdf, mimetype='application/pdf', headers={
        "Content-Disposition": f'attachment; filename="ordonnance_{oid}.pdf"', "Cache-Control": "private, no-store"})
