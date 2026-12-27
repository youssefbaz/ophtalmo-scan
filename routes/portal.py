"""
routes/portal.py: what a patient may do with the documents they sent themselves.

Doctors have their own trash (/api/patients/<pid>/documents/deleted). A patient only
ever sees and restores files they uploaded AND deleted, never clinical images.
"""
from flask import Blueprint, jsonify
from database import get_db, current_user, log_audit
from security_utils import get_client_ip, get_user_agent

bp = Blueprint('portal', __name__)

_OWN_DELETED = "patient_id=? AND uploaded_by='patient' AND source='document' AND deleted=1"


def _patient_id():
    u = current_user()
    return u.get('patient_id') if u and u['role'] == 'patient' else None


@bp.route('/api/portal/documents/deleted', methods=['GET'])
def portal_deleted_documents():
    pid = _patient_id()
    if not pid:
        return jsonify({"error": "Accès refusé"}), 403
    rows = get_db().execute(
        f"SELECT id, type, date, description, deleted_at FROM documents WHERE {_OWN_DELETED} "
        "ORDER BY deleted_at DESC LIMIT 50", (pid,)
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@bp.route('/api/portal/documents/<doc_id>/restore', methods=['POST'])
def portal_restore_document(doc_id):
    pid = _patient_id()
    if not pid:
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if not db.execute(f"SELECT 1 FROM documents WHERE id=? AND {_OWN_DELETED}", (doc_id, pid)).fetchone():
        return jsonify({"error": "Document introuvable"}), 404
    db.execute("UPDATE documents SET deleted=0, deleted_at='' WHERE id=? AND patient_id=?", (doc_id, pid))
    log_audit(db, 'RESTORE', 'documents', doc_id, current_user()['id'], pid, 'by patient',
              ip_address=get_client_ip(), user_agent=get_user_agent())
    db.commit()
    return jsonify({"ok": True})
