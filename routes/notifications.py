import re, json, time
from flask import Blueprint, jsonify, Response, stream_with_context, request
from database import get_db, current_user
from security_utils import decrypt_field
from extensions import limiter

bp = Blueprint('notifications', __name__)

# Fernet tokens are base64url strings starting with gAAAAA (version byte 0x80)
_FERNET_RE = re.compile(r'gAAAAA[A-Za-z0-9_\-]{40,}={0,2}')


def _decrypt_message(msg: str) -> str:
    """Replace any embedded Fernet tokens inside a notification message with their plaintext."""
    if not msg or 'gAAAAA' not in msg:
        return msg
    def _replace(m):
        decrypted = decrypt_field(m.group(0))
        # decrypt_field returns the original string on failure, so this is safe
        return decrypted
    return _FERNET_RE.sub(_replace, msg)


# Read and cleared are kept per user (notification_state): the doctor's copy and the
# patient's copy of the same event live separate lives. notifications.lu only says that
# some doctor has read it, and is no longer used for display.
_STATE = "LEFT JOIN notification_state s ON s.notification_id = n.id AND s.user_id = ?"


def _scope(u):
    """(SQL condition on n, params): the notifications this user receives."""
    if u['role'] == 'medecin':
        # Sent to me, about a patient of mine, or to every doctor (admin events excluded)
        return ("""(n.medecin_id = ? OR n.patient_id IN (SELECT id FROM patients WHERE medecin_id = ?)
                 OR (COALESCE(n.patient_id, '') = '' AND COALESCE(n.medecin_id, '') = '' AND n.from_role != 'admin'))""",
                (u['id'], u['id']))
    if u['role'] == 'patient':
        return "n.patient_id = ? AND n.from_role = 'medecin' AND n.type != 'patient_added'", (u.get('patient_id'),)
    return "1 = 0", ()


@bp.route('/api/notifications', methods=['GET'])
def get_notifications():
    u = current_user()
    if not u:
        return jsonify([]), 401
    db = get_db()
    scope, params = _scope(u)
    rows = db.execute(f"""
        SELECT n.*, COALESCE(s.lu, 0) AS mine_lu FROM notifications n {_STATE}
        WHERE {scope} AND COALESCE(s.hidden, 0) = 0
        ORDER BY n.date DESC LIMIT {30 if u['role'] == 'medecin' else 10}
    """, (u['id'], *params)).fetchall()

    result = []
    for row in rows:
        n = dict(row)
        n['lu'] = bool(n.pop('mine_lu'))
        n['message'] = _decrypt_message(n.get('message') or '')
        try:
            n['data'] = json.loads(n.get('data') or '{}')
        except Exception:
            n['data'] = {}
        result.append(n)
    return jsonify(result)


_SSE_POLL_INTERVAL = 15   # seconds between DB checks
_SSE_MAX_DURATION  = 300  # seconds before closing (client auto-reconnects via EventSource)


@bp.route('/api/stream/notifications', methods=['GET'])
@limiter.limit("10 per minute")
def stream_notifications():
    """Server-Sent Events stream — pushes new notifications every 15 s.

    Each connection lives at most _SSE_MAX_DURATION seconds then closes cleanly;
    the browser EventSource reconnects automatically. This bounds resource usage
    even when running under a threading worker. With the gevent worker class
    (see Procfile) time.sleep is non-blocking, so thousands of connections are
    handled concurrently without starving threads.
    """
    u = current_user()
    if not u:
        return Response('data: {"error":"unauthenticated"}\n\n',
                        mimetype='text/event-stream', status=401)

    scope, params = _scope(u)
    params   = (u['id'], *params)
    deadline = time.monotonic() + _SSE_MAX_DURATION

    def _generate():
        last_seen_id = None
        while time.monotonic() < deadline:
            try:
                db = get_db()
                where = f"FROM notifications n {_STATE} WHERE {scope} AND COALESCE(s.hidden, 0) = 0"
                row = db.execute(f"SELECT n.id {where} ORDER BY n.date DESC LIMIT 1", params).fetchone()
                unread = db.execute(f"SELECT COUNT(*) {where} AND COALESCE(s.lu, 0) = 0", params).fetchone()[0]

                latest_id = row['id'] if row else None
                if latest_id != last_seen_id:
                    last_seen_id = latest_id
                    payload = json.dumps({"unread": unread, "latest": latest_id})
                    yield f"event: notifications\ndata: {payload}\n\n"
                else:
                    yield ": heartbeat\n\n"
            except Exception:
                yield ": error\n\n"
            time.sleep(_SSE_POLL_INTERVAL)
        # Signal client to reconnect after max duration
        yield "event: reconnect\ndata: {}\n\n"

    return Response(stream_with_context(_generate()),
                    mimetype='text/event-stream',
                    headers={
                        'Cache-Control': 'no-cache',
                        'X-Accel-Buffering': 'no',
                    })


@bp.route('/api/notifications/<nid>/lu', methods=['POST'])
def mark_lu(nid):
    u = current_user()
    if not u:
        return jsonify({"error": "Non connecté"}), 401
    db = get_db()
    scope, params = _scope(u)
    if not db.execute(f"SELECT 1 FROM notifications n WHERE n.id=? AND {scope}", (nid, *params)).fetchone():
        return jsonify({"error": "Notification non trouvée"}), 404
    db.execute(
        "INSERT INTO notification_state (notification_id, user_id, lu, hidden) VALUES (?,?,1,0) "
        "ON CONFLICT (notification_id, user_id) DO UPDATE SET lu=1", (nid, u['id'])
    )
    if u['role'] == 'medecin':
        db.execute("UPDATE notifications SET lu=1 WHERE id=?", (nid,))
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/notifications', methods=['DELETE'])
def clear_notifications():
    """Empty this doctor's own list. Patients and colleagues keep theirs."""
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    scope, params = _scope(u)
    db.execute(
        "INSERT INTO notification_state (notification_id, user_id, lu, hidden) "
        f"SELECT n.id, ?, 1, 1 FROM notifications n WHERE {scope} "
        "ON CONFLICT (notification_id, user_id) DO UPDATE SET lu=1, hidden=1", (u['id'], *params)
    )
    db.commit()
    return jsonify({"ok": True})
