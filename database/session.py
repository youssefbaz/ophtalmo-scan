import datetime, logging, secrets
from functools import wraps
from flask import g, session, jsonify
from database.connection import get_db

logger = logging.getLogger(__name__)


# ─── SESSION HELPER ───────────────────────────────────────────────────────────
# The session lives in a signed cookie, so the server cannot delete it. Two marks let it
# refuse one anyway: the user's session_version (password changed) and closed_sessions (logout).

def open_session(user_row):
    """Start a session after a successful login."""
    session.clear()
    session.permanent = True
    session["username"] = user_row["username"]
    session["sid"]      = secrets.token_hex(16)
    session["sv"]       = int(user_row["session_version"] or 0)


def close_session(db):
    """Log out: this cookie is refused from now on, even a copy. The caller commits."""
    sid = session.get("sid")
    if sid:
        now = datetime.datetime.now()
        # A cookie expires on its own long before 30 days, its mark is useless after that.
        db.execute("DELETE FROM closed_sessions WHERE closed_at < ?",
                   ((now - datetime.timedelta(days=30)).strftime("%Y-%m-%d %H:%M:%S"),))
        db.execute("DELETE FROM closed_sessions WHERE sid=?", (sid,))
        db.execute("INSERT INTO closed_sessions (sid, closed_at) VALUES (?,?)",
                   (sid, now.strftime("%Y-%m-%d %H:%M:%S")))
    session.clear()


def revoke_sessions(db, user_id, keep_current=False):
    """End every open session of a user, and unused reset links. The caller commits."""
    db.execute("UPDATE users SET session_version=COALESCE(session_version,0)+1 WHERE id=?", (user_id,))
    db.execute("DELETE FROM password_resets WHERE user_id=? AND used=0", (user_id,))
    if keep_current:
        session["sv"] = int(db.execute("SELECT session_version FROM users WHERE id=?", (user_id,)).fetchone()[0])


def _session_refused(db, user):
    if int(session.get("sv") or 0) != int(user.get("session_version") or 0):
        return True
    sid = session.get("sid")
    return bool(sid) and db.execute("SELECT 1 FROM closed_sessions WHERE sid=?", (sid,)).fetchone() is not None


def current_user():
    if "current_user" in g:
        return g.current_user
    username = session.get("username")
    if not username:
        g.current_user = None
        return None
    row = get_db().execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    user = dict(row) if row else None
    if user:
        # Block inactive / non-active accounts immediately
        if user.get('status') not in ('active', None):
            session.clear()
            user = None
        # Also enforce account lockout on existing sessions
        elif user.get('locked_until'):
            now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            if str(user['locked_until']) > now:
                session.clear()
                user = None
        if user and _session_refused(get_db(), user):
            session.clear()
            user = None
    g.current_user = user
    return g.current_user


# ─── ROLE DECORATOR ───────────────────────────────────────────────────────────

def require_role(*roles):
    def decorator(f):
        @wraps(f)
        def wrapped(*args, **kwargs):
            u = current_user()
            if not u or u["role"] not in roles:
                return jsonify({"error": "Accès refusé"}), 403
            return f(*args, **kwargs)
        return wrapped
    return decorator


# ─── MEDECIN CODE HELPER ──────────────────────────────────────────────────────

def next_medecin_code(db):
    row = db.execute(
        "SELECT MAX(CAST(SUBSTR(medecin_code,2) AS INTEGER)) FROM users "
        "WHERE medecin_code GLOB 'M[0-9]*'"
    ).fetchone()
    n = (row[0] or 0) + 1
    return f"M{n:03d}"


# ─── PATIENT ACCESS CONTROL ──────────────────────────────────────────────────

def medecin_can_access_patient(db, medecin_id: str, patient_id: str) -> bool:
    """True if the doctor owns the patient (primary medecin_id) or is linked
    via the patient_doctors junction table. Used to block cross-patient IDOR."""
    if not medecin_id or not patient_id:
        return False
    row = db.execute(
        "SELECT 1 FROM patients WHERE id=? AND medecin_id=? "
        "UNION ALL "
        "SELECT 1 FROM patient_doctors WHERE patient_id=? AND medecin_id=? "
        "LIMIT 1",
        (patient_id, medecin_id, patient_id, medecin_id)
    ).fetchone()
    return row is not None


