import uuid, datetime, logging, re
from flask import Blueprint, request, jsonify
from database import get_db, current_user, add_notif, medecin_can_access_patient
from security_utils import decrypt_field, decrypt_patient, valid_date, valid_heure

# Detect Fernet tokens accidentally stored in plain-text fields
_FERNET_RE = re.compile(r'^gAAAAA[A-Za-z0-9_\-]{40,}={0,2}$')

def _clean_medecin(value: str) -> str:
    """Return an empty string if value looks like an encrypted Fernet token."""
    if value and _FERNET_RE.match(value.strip()):
        return ''
    return value or ''

logger = logging.getLogger(__name__)

_STATUTS = {'programmé', 'programme', 'confirmé', 'en_attente', 'arrivé', 'en_cours', 'terminé', 'annulé', 'refusé'}

# Parcours en salle d'attente : chaque étape a son heure.
_ETAPES = {'arrivé': 'arrive_at', 'en_cours': 'debut_at', 'terminé': 'fin_at'}


def _etape_times(row, statut):
    """Times to store when an appointment moves to `statut`.
    The step reached gets the current time (kept if already set), later steps are
    cleared, so going back one step (undo) never leaves a wrong time behind."""
    keys  = row.keys()
    times = {c: (row[c] or '') if c in keys else '' for c in _ETAPES.values()}
    if statut == row['statut']:
        return times
    order = list(_ETAPES)
    rank  = order.index(statut) if statut in order else -1
    for i, s in enumerate(order):
        if i > rank:
            times[_ETAPES[s]] = ''
        elif i == rank and not times[_ETAPES[s]]:
            times[_ETAPES[s]] = datetime.datetime.now().strftime('%H:%M')
    return times


def _fr_date(iso):
    """2026-12-26 -> 26/12/2026 (unchanged if not a date)."""
    p = str(iso or '').split('-')
    return f"{p[2]}/{p[1]}/{p[0]}" if len(p) == 3 else str(iso or '')


def _conflict_msg(date, heure):
    return f"Ce patient a déjà un rendez-vous le {_fr_date(date)} à {heure}."

bp = Blueprint('rdv', __name__)


@bp.route('/api/rdv', methods=['GET'])
def get_rdv():
    u = current_user()
    if not u:
        return jsonify([]), 401
    db = get_db()
    if u['role'] == 'patient':
        rows = db.execute("""
            SELECT r.*, p.nom AS patient_nom, p.prenom AS patient_prenom
            FROM rdv r JOIN patients p ON r.patient_id = p.id
            WHERE r.patient_id = ?
              AND (r.deleted IS NULL OR r.deleted = 0)
            ORDER BY r.date, r.heure
        """, (u.get('patient_id'),)).fetchall()
    else:
        # Show RDVs explicitly assigned to this doctor (medecin_id),
        # plus legacy RDVs for this doctor's patients (backward compat)
        rows = db.execute("""
            SELECT r.*, p.nom AS patient_nom, p.prenom AS patient_prenom
            FROM rdv r JOIN patients p ON r.patient_id = p.id
            WHERE (r.medecin_id = ?
               OR ((r.medecin_id IS NULL OR r.medecin_id = '') AND p.medecin_id = ?))
              AND (r.deleted IS NULL OR r.deleted = 0)
              AND (p.deleted IS NULL OR p.deleted = 0)
            ORDER BY r.date, r.heure
        """, (u['id'], u['id'])).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r['urgent'] = bool(r['urgent'])
        r['patient_nom']    = decrypt_field(r.get('patient_nom', '') or '')
        r['patient_prenom'] = decrypt_field(r.get('patient_prenom', '') or '')
        r['medecin'] = _clean_medecin(r.get('medecin', '') or '')
        if u['role'] == 'patient':
            # Note du médecin et passage en salle d'attente : pour le cabinet seulement.
            for private in ('notes', 'arrive_at', 'debut_at', 'fin_at', 'deleted', 'deleted_at'):
                r.pop(private, None)
    return jsonify(result)


@bp.route('/api/rdv', methods=['POST'])
def add_rdv():
    u = current_user()
    if not u:
        return jsonify({}), 401
    data = request.json or {}
    db = get_db()
    pid = data.get('patient_id') or u.get('patient_id')
    _p = db.execute("SELECT * FROM patients WHERE id=?", (pid,)).fetchone()
    if not _p:
        return jsonify({"error": "Patient non trouvé"}), 404
    p = decrypt_patient(dict(_p))
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return jsonify({"error": "Accès refusé"}), 403
    # Médecins can only book for their own patients (primary or linked).
    # A patient booking with a new doctor is allowed — they auto-link below.
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403

    rdv_date  = data.get('date', '')
    rdv_heure = data.get('heure', '')

    if rdv_date and not valid_date(rdv_date):
        return jsonify({"error": "Format de date invalide (YYYY-MM-DD attendu)."}), 400
    if rdv_heure and not valid_heure(rdv_heure):
        return jsonify({"error": "Format d'heure invalide (HH:MM attendu)."}), 400

    # Patients can only book in the future. Doctors keep the freedom to record
    # past appointments (back-dating a visit, etc.).
    if u['role'] == 'patient' and rdv_date:
        import datetime as _dt
        if rdv_date < _dt.date.today().isoformat():
            return jsonify({"error": "Vous ne pouvez pas demander un rendez-vous à une date passée."}), 400

    urgent = bool(data.get('urgent', False))
    # Un patient demande, le médecin décide : seul le médecin choisit le statut.
    statut = 'en_attente' if u['role'] == 'patient' else data.get('statut') or ('en_attente' if urgent else 'programmé')
    if statut not in _STATUTS:
        return jsonify({"error": "Statut inconnu."}), 400

    # ── Conflict detection (same patient + date + heure already booked) ────────
    if rdv_date and rdv_heure:
        conflict = db.execute(
            "SELECT id FROM rdv WHERE patient_id=? AND date=? AND heure=? "
            "AND statut NOT IN ('annulé','refusé') AND (deleted IS NULL OR deleted=0)",
            (pid, rdv_date, rdv_heure)
        ).fetchone()
        if conflict:
            return jsonify({"error": _conflict_msg(rdv_date, rdv_heure), "conflict": True}), 409

    rdv_id         = "RDV" + str(uuid.uuid4())[:6].upper()
    rdv_type       = data.get('type', 'Consultation')
    rdv_medecin    = data.get('medecin', u['nom'] if u['role'] == 'medecin' else '')
    rdv_medecin_id = data.get('medecin_id', '') or (u['id'] if u['role'] == 'medecin' else '')

    try:
        db.execute(
            "INSERT INTO rdv (id,patient_id,date,heure,type,statut,medecin,medecin_id,notes,urgent,demande_par) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (rdv_id, pid, rdv_date, rdv_heure,
             rdv_type, statut,
             rdv_medecin, rdv_medecin_id, data.get('notes',''),
             1 if urgent else 0, u['role'])
        )

        # ── Auto-link patient to the booking doctor if not already in their list ──
        is_new_patient_for_doctor = False
        if rdv_medecin_id:
            already_primary = (p.get('medecin_id') == rdv_medecin_id)
            already_linked  = db.execute(
                "SELECT 1 FROM patient_doctors WHERE patient_id=? AND medecin_id=?",
                (pid, rdv_medecin_id)
            ).fetchone()
            if not already_primary and not already_linked:
                db.execute(
                    "INSERT INTO patient_doctors (patient_id, medecin_id) VALUES (?,?) ON CONFLICT DO NOTHING",
                    (pid, rdv_medecin_id)
                )
                is_new_patient_for_doctor = True

        if urgent or u['role'] == 'patient':
            if is_new_patient_for_doctor:
                msg = (f"{'Demande urgente' if urgent else 'Nouveau patient'} : "
                       f"{p['prenom']} {p['nom']} demande un rendez-vous et a été ajouté à votre liste de patients.")
            else:
                msg = f"{'Rendez-vous urgent' if urgent else 'Rendez-vous'} demandé par {p['prenom']} {p['nom']}, le {_fr_date(rdv_date)} à {rdv_heure}"
            add_notif(db, "rdv_urgent" if urgent else "rdv_demande", msg, u['role'], pid,
                      {"rdv_id": rdv_id, "medecin_id": rdv_medecin_id},
                      medecin_id=rdv_medecin_id or None, commit=False)

        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(f"add_rdv failed: {exc}")
        return jsonify({"error": "Erreur lors de la création du rendez-vous."}), 500

    # ── Send confirmation email (fire-and-forget, outside transaction) ────────
    email = None
    if u['role'] == 'medecin' and statut == 'confirmé':
        email = _send_rdv_confirmation(p, rdv_date, rdv_heure, rdv_type, rdv_medecin)

    return jsonify({
        "ok": True,
        "email": email,
        "rdv": {
            "id": rdv_id, "date": rdv_date, "heure": rdv_heure,
            "type": rdv_type, "statut": statut,
            "medecin": rdv_medecin, "urgent": urgent
        }
    })


def _email_state(p):
    """Can this patient get an email? 'en_cours' (yes), 'non_configure' or 'sans_adresse'."""
    import email_notif
    if '@' not in (p.get('email') or ''):
        return 'sans_adresse'
    return 'en_cours' if email_notif._smtp_available() else 'non_configure'


def _send_rdv_confirmation(p, date_str, heure, type_rdv, medecin):
    """Send the confirmation in the background. Returns _email_state(): the screen says
    'en cours d'envoi', never 'envoyé', because the result is not known yet."""
    import threading
    import email_notif
    state = _email_state(p)
    if state == 'en_cours':
        body = email_notif.email_html(
            "Votre rendez-vous est confirmé", email_notif._hello(p.get('prenom') or '', p.get('nom') or ''),
            rows=[("Date", _fr_date(date_str)), ("Heure", heure), ("Motif", type_rdv), ("Médecin", email_notif._dr(medecin))],
            note="Vous ne pouvez pas venir ? Prévenez le cabinet dès que possible.")
        threading.Thread(target=email_notif.send_email, daemon=True,
                         args=(p['email'], f"Rendez-vous confirmé le {_fr_date(date_str)} à {heure}", body)).start()
    return state


@bp.route('/api/rdv/<rdv_id>', methods=['DELETE'])
def delete_rdv(rdv_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    row = db.execute(
        "SELECT * FROM rdv WHERE id=? AND (deleted IS NULL OR deleted=0)", (rdv_id,)
    ).fetchone()
    if not row:
        return jsonify({"error": "RDV non trouvé"}), 404
    # Must either own the RDV directly (medecin_id) or have access to the patient
    if row['medecin_id'] != u['id'] and not medecin_can_access_patient(db, u['id'], row['patient_id']):
        return jsonify({"error": "Accès refusé"}), 403
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    try:
        # Seulement une étape encore à faire : un contrôle fait ou manqué garde son état.
        db.execute("UPDATE suivi_postop SET statut='annulé' WHERE rdv_id=? AND statut='a_faire'", (rdv_id,))
        db.execute("UPDATE rdv SET deleted=1, deleted_at=? WHERE id=?", (now, rdv_id))
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(f"delete_rdv failed: {exc}")
        return jsonify({"error": "Erreur lors de la suppression."}), 500
    return jsonify({"ok": True})


@bp.route('/api/rdv/<rdv_id>/restore', methods=['POST'])
def restore_rdv(rdv_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    row = db.execute("SELECT * FROM rdv WHERE id=? AND deleted=1", (rdv_id,)).fetchone()
    if not row:
        return jsonify({"error": "RDV non trouvé"}), 404
    if row['medecin_id'] != u['id'] and not medecin_can_access_patient(db, u['id'], row['patient_id']):
        return jsonify({"error": "Accès refusé"}), 403
    db.execute("UPDATE rdv SET deleted=0, deleted_at=NULL WHERE id=?", (rdv_id,))
    # La suppression avait annulé l'étape de suivi post-opératoire liée : la remettre aussi.
    db.execute("UPDATE suivi_postop SET statut='a_faire' WHERE rdv_id=? AND statut='annulé'", (rdv_id,))
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/rdv/<rdv_id>', methods=['PUT'])
def update_rdv(rdv_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    data = request.json or {}
    db = get_db()
    row = db.execute("SELECT * FROM rdv WHERE id=?", (rdv_id,)).fetchone()
    if not row:
        return jsonify({"error": "RDV non trouvé"}), 404
    if row['medecin_id'] != u['id'] and not medecin_can_access_patient(db, u['id'], row['patient_id']):
        return jsonify({"error": "Accès refusé"}), 403

    old_date   = row['date']
    old_heure  = row['heure']
    new_date   = data.get('date',  old_date)
    new_heure  = data.get('heure', old_heure)
    new_statut = data.get('statut', row['statut'])
    if new_statut != row['statut'] and new_statut not in _STATUTS:
        return jsonify({"error": "Statut inconnu."}), 400
    times = _etape_times(row, new_statut)

    # Conflict check when date or time changes
    if (new_date != row['date'] or new_heure != row['heure']) and new_date and new_heure:
        conflict = db.execute(
            "SELECT id FROM rdv WHERE patient_id=? AND date=? AND heure=? "
            "AND statut NOT IN ('annulé','refusé') AND id != ? "
            "AND (deleted IS NULL OR deleted=0)",
            (row['patient_id'], new_date, new_heure, rdv_id)
        ).fetchone()
        if conflict:
            return jsonify({"error": _conflict_msg(new_date, new_heure), "conflict": True}), 409

    if new_date and not valid_date(new_date):
        return jsonify({"error": "Format de date invalide (YYYY-MM-DD attendu)."}), 400
    if new_heure and not valid_heure(new_heure):
        return jsonify({"error": "Format d'heure invalide (HH:MM attendu)."}), 400

    try:
        db.execute(
            "UPDATE rdv SET date=?, heure=?, type=?, statut=?, medecin=?, notes=?, urgent=?, "
            "arrive_at=?, debut_at=?, fin_at=? WHERE id=?",
            (
                new_date,
                new_heure,
                data.get('type',   row['type']),
                new_statut,
                data.get('medecin',row['medecin']),
                data.get('notes',  row['notes']),
                1 if data.get('urgent', row['urgent']) else 0,
                times['arrive_at'], times['debut_at'], times['fin_at'],
                rdv_id
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(f"update_rdv failed: {exc}")
        return jsonify({"error": "Erreur lors de la mise à jour."}), 500

    date_changed = (new_date != old_date or new_heure != old_heure)
    return jsonify({
        "ok":           True,
        "date_changed": date_changed,
        "old_date":     old_date,
        "old_heure":    old_heure,
        "new_date":     new_date,
        "new_heure":    new_heure,
        "patient_id":   row['patient_id'],
        "rdv_type":     data.get('type', row['type']),
        "old_statut":   row['statut'],
        "statut":       new_statut,
        **times,
    })


@bp.route('/api/rdv/<rdv_id>/notify-change', methods=['POST'])
def notify_rdv_change(rdv_id):
    """Send an email to the patient informing them that their RDV date changed."""
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    data = request.json or {}
    db   = get_db()
    row  = db.execute("SELECT * FROM rdv WHERE id=?", (rdv_id,)).fetchone()
    if not row:
        return jsonify({"error": "RDV non trouvé"}), 404
    if row['medecin_id'] != u['id'] and not medecin_can_access_patient(db, u['id'], row['patient_id']):
        return jsonify({"error": "Accès refusé"}), 403

    p_row = db.execute("SELECT * FROM patients WHERE id=?", (row['patient_id'],)).fetchone()
    if not p_row:
        return jsonify({"error": "Patient introuvable"}), 404
    p = decrypt_patient(dict(p_row))
    state = _email_state(p)
    if state == 'sans_adresse':
        return jsonify({"error": "Ce patient n'a pas d'adresse e-mail valide."}), 400
    if state == 'non_configure':
        return jsonify({"error": "L'envoi d'e-mails n'est pas activé. Prévenez le patient par téléphone."}), 503

    import email_notif
    old_date, old_heure = data.get('old_date', ''), data.get('old_heure', '')
    rows = [("Ancienne date", f"{_fr_date(old_date)} à {old_heure}")] if old_date else []
    rows += [("Nouvelle date", f"{_fr_date(row['date'])} à {row['heure']}"), ("Motif", row['type'] or 'Rendez-vous'),
             ("Médecin", email_notif._dr(row['medecin']))]
    body = email_notif.email_html(
        "Votre rendez-vous est déplacé", email_notif._hello(p.get('prenom') or '', p.get('nom') or ''),
        rows=rows, note="Cette date ne vous convient pas ? Prévenez le cabinet.")
    # Envoi direct, pas en arrière-plan : le médecin doit savoir si le patient est vraiment prévenu.
    if not email_notif.send_email(p['email'], f"Votre rendez-vous est déplacé au {_fr_date(row['date'])} à {row['heure']}", body):
        return jsonify({"error": "L'e-mail n'est pas parti. Réessayez, ou prévenez le patient par téléphone."}), 502
    return jsonify({"ok": True, "message": f"E-mail envoyé à {p['email']}"})


@bp.route('/api/rdv/<rdv_id>/valider', methods=['POST'])
def valider_rdv(rdv_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    data = request.json or {}
    db = get_db()
    row = db.execute(
        "SELECT r.*, p.nom, p.prenom FROM rdv r JOIN patients p ON r.patient_id=p.id WHERE r.id=?",
        (rdv_id,)
    ).fetchone()
    if not row:
        return jsonify({"error": "RDV non trouvé"}), 404
    if row['medecin_id'] != u['id'] and not medecin_can_access_patient(db, u['id'], row['patient_id']):
        return jsonify({"error": "Accès refusé"}), 403

    new_statut = data.get('statut', 'confirmé')
    new_notes  = data.get('notes', row['notes'])
    new_date   = data.get('date',  row['date'])
    new_heure  = data.get('heure', row['heure'])
    if new_statut not in _STATUTS:
        return jsonify({"error": "Statut inconnu."}), 400

    if new_statut == row['statut'] and new_date == row['date'] and new_heure == row['heure'] and new_notes == row['notes']:
        return jsonify({"ok": True, "unchanged": True})   # double clic : ni seconde notification, ni second e-mail

    patient_nom    = decrypt_field(row['nom']    or '')
    patient_prenom = decrypt_field(row['prenom'] or '')

    try:
        db.execute(
            "UPDATE rdv SET statut=?, notes=?, date=?, heure=? WHERE id=?",
            (new_statut, new_notes, new_date, new_heure, rdv_id)
        )
        add_notif(db, "rdv_validé",
                  f"Rendez-vous {'annulé' if new_statut in ('annulé', 'refusé') else 'confirmé'} "
                  f"pour {patient_prenom} {patient_nom}, le {_fr_date(new_date)} à {new_heure}",
                  u['role'], row['patient_id'], commit=False)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(f"valider_rdv failed: {exc}")
        return jsonify({"error": "Erreur lors de la validation."}), 500

    # Send confirmation email (fire-and-forget, outside transaction)
    email = None
    if new_statut == 'confirmé':
        p = db.execute("SELECT * FROM patients WHERE id=?", (row['patient_id'],)).fetchone()
        if p:
            email = _send_rdv_confirmation(decrypt_patient(dict(p)), new_date, new_heure, row['type'], row['medecin'])

    return jsonify({"ok": True, "email": email})
