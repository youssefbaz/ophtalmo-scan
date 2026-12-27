"""Email notification module — sends reminders via SMTP.

Supports any SMTP provider (Gmail, Outlook, Mailjet SMTP, etc.).
Set SMTP_HOST=smtp.gmail.com, SMTP_PORT=587 for Gmail with App Password.
"""
import os, re, ssl, smtplib, datetime, logging, html
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

logger = logging.getLogger(__name__)

SMTP_HOST     = os.environ.get("SMTP_HOST", "")
SMTP_PORT     = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER     = os.environ.get("SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
EMAIL_FROM    = os.environ.get("EMAIL_FROM", "") or SMTP_USER


def _smtp_available():
    return bool(SMTP_HOST and SMTP_USER and SMTP_PASSWORD)


def send_email(to_address: str, subject: str, body_html: str) -> bool:
    """Send an HTML email via SMTP. Returns True on success."""
    if not _smtp_available():
        logger.warning("SMTP credentials missing — email not sent.")
        return False
    if not to_address or '@' not in to_address:
        logger.warning(f"Invalid email address '{to_address}' — ignored.")
        return False
    try:
        msg = MIMEMultipart('alternative')
        msg['Subject'] = subject
        msg['From']    = EMAIL_FROM
        msg['To']      = to_address
        msg.attach(MIMEText(body_html, 'html', 'utf-8'))
        # Port 465 = implicit SSL (SMTP_SSL); port 587/25 = STARTTLS
        # Both paths use a verified SSL context — no plaintext fallback.
        ssl_ctx = ssl.create_default_context()
        if SMTP_PORT == 465:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=15, context=ssl_ctx) as server:
                server.login(SMTP_USER, SMTP_PASSWORD)
                server.sendmail(EMAIL_FROM, [to_address], msg.as_string())
        else:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
                server.ehlo()
                # Abort if the server doesn't advertise STARTTLS — refuse plaintext
                if not server.has_extn('STARTTLS'):
                    raise smtplib.SMTPException(
                        f"Server {SMTP_HOST}:{SMTP_PORT} does not support STARTTLS — refusing plaintext delivery."
                    )
                server.starttls(context=ssl_ctx)
                server.ehlo()
                server.login(SMTP_USER, SMTP_PASSWORD)
                server.sendmail(EMAIL_FROM, [to_address], msg.as_string())
        logger.info(f"Email sent to {to_address}: {subject}")
        return True
    except Exception as e:
        logger.error(f"Email error ({to_address}): {e}")
        return False


def email_html(title: str, body_html: str, *, rows=None, button=None, note: str = '') -> str:
    """Shared layout for every email. `title`, `rows`, `button` label/url and `note` are
    escaped here; `body_html` is inserted as is, so the caller escapes what it puts in it."""
    esc = lambda v: html.escape(str(v or ''))
    table = ''
    if rows:
        table = '<table style="width:100%;border-collapse:collapse;margin:18px 0;border-top:1px solid #e2e4e9">' + ''.join(
            f'<tr><td style="padding:10px 0;width:38%;color:#59606b;border-bottom:1px solid #e2e4e9">{esc(k)}</td>'
            f'<td style="padding:10px 0;font-weight:bold;border-bottom:1px solid #e2e4e9">{esc(v)}</td></tr>'
            for k, v in rows) + '</table>'
    btn = ''
    if button and str(button[1]).startswith(('http://', 'https://')):
        btn = (f'<p style="margin:24px 0"><a href="{esc(button[1])}" style="display:inline-block;padding:12px 22px;'
               f'background:#2350c9;color:#ffffff;border-radius:7px;text-decoration:none;font-weight:bold">{esc(button[0])}</a></p>')
    small = f'<p style="color:#59606b;font-size:14px">{esc(note)}</p>' if note else ''
    return f"""<html lang="fr"><body style="margin:0;padding:24px;background:#f7f8f9;color:#17191d;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:540px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #e2e4e9;border-radius:10px">
  <div style="font-size:16px;font-weight:bold">OphtalmoScan</div>
  <h1 style="margin:22px 0 12px;font-size:22px;line-height:1.25">{esc(title)}</h1>
  {body_html}{table}{btn}{small}
  <p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #e2e4e9;color:#59606b;font-size:13px">Ce message est envoyé automatiquement. Merci de ne pas y répondre.</p>
</div></body></html>"""


def _dr(name: str) -> str:
    """'Dr. Jean Dr. Martin' or 'Martin' -> 'Dr Jean Martin', 'Dr Martin'."""
    clean = ' '.join(re.sub(r'\bdr\b\.?', '', str(name or ''), flags=re.I).split())
    return f"Dr {clean}" if clean else 'Votre médecin'


def _date_fr(iso: str) -> str:
    try:
        return datetime.date.fromisoformat(str(iso)[:10]).strftime('%d/%m/%Y')
    except ValueError:
        return str(iso or '')


def _hello(prenom: str, nom: str) -> str:
    return f"<p>Bonjour {html.escape(f'{prenom} {nom}'.strip())},</p>"


def send_credentials_email(to_address: str, prenom: str, nom: str,
                           username: str, password: str, app_host: str = '') -> bool:
    """Send login credentials to a newly created patient account."""
    body = email_html(
        "Votre espace patient est ouvert",
        _hello(prenom, nom) + "<p>Vous pouvez voir vos rendez-vous, envoyer vos examens et écrire à votre médecin. "
        "Voici vos identifiants :</p>",
        rows=[("Identifiant", username), ("Mot de passe", password)],
        button=("Me connecter", f"{app_host}/patient"),
        note="Gardez ces identifiants pour vous. Nous ne vous demanderons jamais votre mot de passe par téléphone.")
    return send_email(to_address, "Vos identifiants OphtalmoScan", body)


def send_account_validated_email(to_address: str, prenom: str, nom: str,
                                  username: str, app_host: str = '') -> bool:
    """Notify a user that an administrator has opened their account."""
    body = email_html(
        "Votre compte est ouvert",
        _hello(prenom, nom) + "<p>Un administrateur a validé votre compte. Vous pouvez vous connecter.</p>",
        rows=[("Identifiant", username)], button=("Me connecter", f"{app_host}/"))
    return send_email(to_address, "Votre compte OphtalmoScan est ouvert", body)


def _rdv_html(prenom, nom, date_str, heure, type_rdv, medecin):
    return email_html(
        "Votre rendez-vous de demain",
        _hello(prenom, nom) + "<p>Nous vous attendons demain.</p>",
        rows=[("Date", _date_fr(date_str)), ("Heure", heure), ("Motif", type_rdv), ("Médecin", _dr(medecin))],
        note="Vous ne pouvez pas venir ? Prévenez le cabinet dès que possible.")


def send_message_email(to_address: str, prenom: str, nom: str,
                       message_text: str, doctor_name: str,
                       rdv_info: dict | None = None,
                       app_host: str = '') -> bool:
    """Notify a patient that their doctor sent them a message."""
    doctor = _dr(doctor_name)
    rows = [("Rendez-vous concerné", f"{_date_fr(rdv_info.get('date'))} à {rdv_info.get('heure') or ''}, {rdv_info.get('type') or ''}")] if rdv_info else None
    text = html.escape(message_text).replace('\n', '<br>')
    body = email_html(
        f"Message du {doctor}" if doctor.startswith('Dr') else "Message de votre médecin",
        _hello(prenom, nom) + f'<p style="padding:14px 16px;background:#f7f8f9;border-radius:7px">{text}</p>',
        rows=rows, button=("Lire et répondre", f"{app_host}/patient"))
    return send_email(to_address, f"Message du {doctor}, OphtalmoScan" if doctor.startswith('Dr') else "Message de votre médecin, OphtalmoScan", body)


def send_rdv_email_reminders(app, counts: dict | None = None):
    """Send email reminders for tomorrow's RDVs (called by scheduler)."""
    with app.app_context():
        from database import get_db
        from security_utils import decrypt_field
        db = get_db()
        tomorrow = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()
        rows = db.execute(
            """SELECT r.id, r.heure, r.type, r.medecin,
                      p.nom, p.prenom, p.email
               FROM rdv r
               JOIN patients p ON r.patient_id = p.id
               WHERE r.date = ? AND r.statut IN ('confirmé','programmé')
                 AND r.email_envoye = 0
                 AND p.email != '' AND p.email IS NOT NULL""",
            (tomorrow,)
        ).fetchall()

        sent = tried = 0
        for row in rows:
            email  = decrypt_field(row['email']  or '')
            prenom = decrypt_field(row['prenom'] or '')
            nom    = decrypt_field(row['nom']    or '')
            if not email or '@' not in email:
                continue
            tried += 1
            subject = f"Rappel : rendez-vous le {_date_fr(tomorrow)} à {row['heure']}"
            body    = _rdv_html(prenom, nom, tomorrow, row['heure'], row['type'], row['medecin'])
            if send_email(email, subject, body):
                db.execute("UPDATE rdv SET email_envoye=1 WHERE id=?", (row['id'],))
                sent += 1

        if counts is not None:
            counts['failed'] = tried - sent
        if sent:
            db.commit()
        logger.info(f"Email reminders: {sent}/{len(rows)} sent for {tomorrow}.")
        return sent
