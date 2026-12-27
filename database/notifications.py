import json, uuid, datetime, logging

logger = logging.getLogger(__name__)


# ─── NOTIFICATIONS ────────────────────────────────────────────────────────────

# The text names patients: it is encrypted here, the only place that writes it, and
# decrypted in routes/notifications.py, the only place that reads it.
def add_notif(db, type_, message, from_role, patient_id=None, data=None, medecin_id=None, commit=True):
    from security_utils import encrypt_field
    db.execute(
        "INSERT INTO notifications (id,type,message,from_role,patient_id,date,lu,data,medecin_id) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        (
            str(uuid.uuid4())[:8],
            type_, encrypt_field(message or ''), from_role, patient_id,
            datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
            0, json.dumps(data or {}), medecin_id or '',
        )
    )
    if commit:
        db.commit()


