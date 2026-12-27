import uuid, datetime
from flask import Blueprint, request, jsonify
from database import get_db, current_user, log_audit, medecin_can_access_patient
from security_utils import valid_date

bp = Blueprint('ivt', __name__)


def _medecin_db(pid):
    """Return (user, db, error_response): only a doctor of this patient may write."""
    u = current_user()
    if not u or u['role'] != 'medecin':
        return None, None, (jsonify({"error": "Accès refusé"}), 403)
    db = get_db()
    if not db.execute("SELECT id FROM patients WHERE id=?", (pid,)).fetchone():
        return None, None, (jsonify({"error": "Patient non trouvé"}), 404)
    if not medecin_can_access_patient(db, u['id'], pid):
        return None, None, (jsonify({"error": "Accès refusé"}), 403)
    return u, db, None


def _renumber(db, pid, oeil):
    """Number the active injections of one eye by date, so a late entry or a deletion stays correct."""
    rows = db.execute(
        "SELECT id FROM ivt WHERE patient_id=? AND oeil=? AND (deleted IS NULL OR deleted=0) ORDER BY date, numero, id",
        (pid, oeil)
    ).fetchall()
    for i, r in enumerate(rows, start=1):
        db.execute("UPDATE ivt SET numero=? WHERE id=?", (i, r['id']))


@bp.route('/api/patients/<pid>/ivt', methods=['GET'])
def get_ivt(pid):
    u = current_user()
    if not u:
        return jsonify([]), 401
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    rows = db.execute(
        "SELECT * FROM ivt WHERE patient_id=? AND (deleted IS NULL OR deleted=0) ORDER BY date DESC, numero DESC", (pid,)
    ).fetchall()
    hidden = ('notes',) if u['role'] == 'patient' else ()  # notes are written for the medical team
    return jsonify([{k: v for k, v in dict(r).items() if k not in hidden} for r in rows])


@bp.route('/api/patients/<pid>/ivt', methods=['POST'])
def add_ivt(pid):
    u, db, err = _medecin_db(pid)
    if err:
        return err
    data       = request.json or {}
    oeil       = data.get('oeil', 'OG')
    medicament = str(data.get('medicament') or 'Ranibizumab')[:120]
    dose       = str(data.get('dose', '0.5mg') or '')[:40]
    date       = data.get('date') or datetime.date.today().isoformat()
    notes      = str(data.get('notes') or '')[:1000]
    if oeil not in ('OD', 'OG'):
        return jsonify({"error": "Œil invalide (OD ou OG)."}), 400
    if not valid_date(date):
        return jsonify({"error": "Format de date invalide (AAAA-MM-JJ attendu)."}), 400

    iid = "IVT" + str(uuid.uuid4())[:6].upper()
    db.execute(
        "INSERT INTO ivt (id, patient_id, oeil, medicament, dose, date, numero, notes, medecin) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        (iid, pid, oeil, medicament, dose, date, 9999, notes, u['nom'])
    )
    _renumber(db, pid, oeil)
    log_audit(db, 'INSERT', 'ivt', iid, u['id'], pid, f"oeil={oeil}")
    db.commit()
    numero = db.execute("SELECT numero FROM ivt WHERE id=?", (iid,)).fetchone()[0]
    return jsonify({"ok": True, "id": iid, "numero": numero}), 201


def _set_deleted(pid, iid, deleted):
    u, db, err = _medecin_db(pid)
    if err:
        return err
    row = db.execute(
        "SELECT oeil FROM ivt WHERE id=? AND patient_id=? AND COALESCE(deleted, 0)=?",
        (iid, pid, 0 if deleted else 1)
    ).fetchone()
    if not row:
        return jsonify({"error": "Non trouvé"}), 404
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M") if deleted else ''
    db.execute("UPDATE ivt SET deleted=?, deleted_at=? WHERE id=?", (int(deleted), now, iid))
    _renumber(db, pid, row['oeil'])
    log_audit(db, 'DELETE' if deleted else 'RESTORE', 'ivt', iid, u['id'], pid, f"oeil={row['oeil']}")
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/patients/<pid>/ivt/<iid>', methods=['DELETE'])
def delete_ivt(pid, iid):
    """Soft-delete: the record is kept for history and audit."""
    return _set_deleted(pid, iid, True)


@bp.route('/api/patients/<pid>/ivt/<iid>/restore', methods=['POST'])
def restore_ivt(pid, iid):
    return _set_deleted(pid, iid, False)
