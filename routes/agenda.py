"""
Daily agenda view + post-op gap alert scheduler helper.
"""
import datetime
import logging
from flask import Blueprint, request, jsonify
from database import get_db, current_user, require_role, add_notif
from security_utils import decrypt_field, decrypt_question_fields

bp = Blueprint('agenda', __name__)
logger = logging.getLogger(__name__)


# ─── DAILY AGENDA ─────────────────────────────────────────────────────────────

@bp.route('/api/agenda/day', methods=['GET'])
@require_role('medecin')
def get_day_agenda():
    """Return all RDVs for a given date (default: today) for the logged-in doctor."""
    u = current_user()
    date_str = request.args.get('date', datetime.date.today().isoformat())
    db = get_db()
    rows = db.execute("""
        SELECT r.*, p.nom AS patient_nom, p.prenom AS patient_prenom,
               p.telephone, p.email
        FROM rdv r
        JOIN patients p ON r.patient_id = p.id
        WHERE r.date = ? AND p.medecin_id = ?
          AND (r.deleted IS NULL OR r.deleted = 0) AND (p.deleted IS NULL OR p.deleted = 0)
        ORDER BY r.heure, r.id
    """, (date_str, u['id'])).fetchall()

    result = [dict(r) for r in rows]
    for r in result:
        r['urgent']         = bool(r['urgent'])
        r['patient_nom']    = decrypt_field(r.get('patient_nom',    '') or '')
        r['patient_prenom'] = decrypt_field(r.get('patient_prenom', '') or '')
        r['telephone']      = decrypt_field(r.get('telephone',      '') or '')
        r['email']          = decrypt_field(r.get('email',          '') or '')
    return jsonify(result)


# ─── WEEK VIEW ────────────────────────────────────────────────────────────────

@bp.route('/api/agenda/week', methods=['GET'])
@require_role('medecin')
def get_week_agenda():
    """Return RDVs for the 7 days starting from 'date' (default: today)."""
    u = current_user()
    start = request.args.get('date', datetime.date.today().isoformat())
    try:
        start_dt = datetime.date.fromisoformat(start)
    except ValueError:
        start_dt = datetime.date.today()
    end_dt = (start_dt + datetime.timedelta(days=6)).isoformat()
    start   = start_dt.isoformat()

    db = get_db()
    rows = db.execute("""
        SELECT r.*, p.nom AS patient_nom, p.prenom AS patient_prenom
        FROM rdv r
        JOIN patients p ON r.patient_id = p.id
        WHERE r.date BETWEEN ? AND ? AND p.medecin_id = ?
          AND (r.deleted IS NULL OR r.deleted = 0) AND (p.deleted IS NULL OR p.deleted = 0)
        ORDER BY r.date, r.heure
    """, (start, end_dt, u['id'])).fetchall()

    result = [dict(r) for r in rows]
    for r in result:
        r['urgent']         = bool(r['urgent'])
        r['patient_nom']    = decrypt_field(r.get('patient_nom',    '') or '')
        r['patient_prenom'] = decrypt_field(r.get('patient_prenom', '') or '')
    return jsonify(result)


# ─── WORK LISTS (every patient of the doctor, in one request) ─────────────────

_MES_PATIENTS = ("(p.medecin_id = ? OR p.id IN (SELECT patient_id FROM patient_doctors WHERE medecin_id = ?)) "
                 "AND (p.deleted IS NULL OR p.deleted = 0)")


@bp.route('/api/questions', methods=['GET'])
@require_role('medecin')
def get_all_questions():
    """All questions for this doctor's patients, newest first.
    ?archived=1 returns the archived ones instead."""
    u = current_user()
    archived = 1 if request.args.get('archived') == '1' else 0
    rows = get_db().execute(f"""
        SELECT q.*, p.nom AS patient_nom, p.prenom AS patient_prenom
        FROM questions q JOIN patients p ON q.patient_id = p.id
        WHERE COALESCE(q.deleted, 0) = ? AND {_MES_PATIENTS}
        ORDER BY {'q.deleted_at' if archived else 'q.date'} DESC
    """, (archived, u['id'], u['id'])).fetchall()
    result = []
    for r in rows:
        q = decrypt_question_fields(dict(r))
        for side in ('question', 'reponse'):
            # The file path stays on the server; the client only needs to know there is audio.
            q[f'has_{side}_audio'] = bool((q.pop(f'{side}_audio_path', '') or '').strip())
            q[f'{side}_audio_duration'] = int(q.get(f'{side}_audio_duration') or 0)
        q['reponse_validee'] = bool(q.get('reponse_validee'))
        q['patient_nom']     = decrypt_field(q.get('patient_nom') or '')
        q['patient_prenom']  = decrypt_field(q.get('patient_prenom') or '')
        result.append(q)
    return jsonify(result)


@bp.route('/api/agenda/documents-a-valider', methods=['GET'])
@require_role('medecin')
def get_documents_to_validate():
    """Documents sent by patients that this doctor has not validated yet, oldest first."""
    u = current_user()
    rows = get_db().execute(f"""
        SELECT d.id, d.patient_id, d.type, d.date, d.description, p.nom, p.prenom
        FROM documents d JOIN patients p ON d.patient_id = p.id
        WHERE COALESCE(d.valide, 0) = 0 AND COALESCE(d.deleted, 0) = 0 AND d.uploaded_by = 'patient'
          AND (d.medecin_id = ? OR d.medecin_id = '' OR d.medecin_id IS NULL)
          AND {_MES_PATIENTS}
        ORDER BY d.date
    """, (u['id'], u['id'], u['id'])).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r['nom']    = decrypt_field(r['nom'] or '')
        r['prenom'] = decrypt_field(r['prenom'] or '')
    return jsonify(result)


# ─── POST-OP GAP NOTIFICATIONS (called by scheduler) ─────────────────────────

def check_postop_gaps(app):
    """Scan all patients for overdue post-op steps and create notifications.
    Meant to be called once daily by APScheduler."""
    with app.app_context():
        db = get_db()
        today = datetime.date.today().isoformat()
        rows = db.execute("""
            SELECT s.id, s.patient_id, s.etape, s.date_prevue,
                   p.nom, p.prenom, p.medecin_id
            FROM suivi_postop s
            JOIN patients p ON s.patient_id = p.id
            WHERE s.statut = 'a_faire' AND s.date_prevue < ?
        """, (today,)).fetchall()

        for row in rows:
            days_late = (datetime.date.today() -
                         datetime.date.fromisoformat(row['date_prevue'])).days
            # Only notify once every ~7 days to avoid flooding
            if days_late in (1, 7, 14, 30):
                p_nom    = decrypt_field(row['nom']    or '')
                p_prenom = decrypt_field(row['prenom'] or '')
                add_notif(
                    db,
                    "postop_gap",
                    f"Contrôle post-opératoire {row['etape']} en retard de {days_late} "
                    f"jour{'s' if days_late > 1 else ''} : {p_prenom} {p_nom}",
                    "system",
                    row['patient_id']
                )
        logger.info(f"Post-op gap check: {len(rows)} overdue steps found for {today}.")
