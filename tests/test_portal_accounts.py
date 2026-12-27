"""Patient portal documents, conversations, account texts, theme, CSP and seed script."""
import os
import re
import sqlite3
import subprocess
import sys

from tests.test_smoke import _login

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XHR = {"X-Requested-With": "XMLHttpRequest"}
PW = "SecurePass@2025!"
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF]")


def _q(path, sql, args=()):
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    rows = con.execute(sql, args).fetchall()
    con.commit()
    con.close()
    return rows


def _doc(path, doc_id, by="patient", source="document", pid="P_A001", deleted=1):
    _q(path, "INSERT OR REPLACE INTO documents (id,patient_id,type,date,description,uploaded_by,source,deleted,deleted_at) "
             "VALUES (?,?,?,?,?,?,?,?,?)", (doc_id, pid, "OCT", "2026-01-01", "x", by, source, deleted, "2026-01-02 10:00"))


class TestPortalDocuments:
    def test_patient_sees_and_restores_only_own_uploads(self, app, db_path):
        _doc(db_path, "D_OWN")
        _doc(db_path, "D_MED", by="medecin", source="imagerie")
        _doc(db_path, "D_OTHER", pid="P_ELSE")
        c = app.test_client(); _login(c, "patient_a", PW)
        ids = {d["id"] for d in c.get("/api/portal/documents/deleted").get_json()}
        assert "D_OWN" in ids and not ids & {"D_MED", "D_OTHER"}
        assert c.post("/api/portal/documents/D_MED/restore", headers=XHR).status_code == 404
        assert c.post("/api/portal/documents/D_OTHER/restore", headers=XHR).status_code == 404
        assert c.post("/api/portal/documents/D_OWN/restore", headers=XHR).status_code == 200
        assert _q(db_path, "SELECT deleted FROM documents WHERE id='D_OWN'")[0]["deleted"] == 0

    def test_doctor_and_anonymous_are_refused(self, app):
        c = app.test_client()
        assert c.get("/api/portal/documents/deleted").status_code == 403
        _login(c, "medecin_a", PW)
        assert c.get("/api/portal/documents/deleted").status_code == 403


class TestConversations:
    def _send(self, c, **body):
        return c.post("/api/patients/P_A001/messages/patient", json=body, headers=XHR).get_json()["message"]

    def test_reply_stays_in_its_conversation(self, app):
        p = app.test_client(); _login(p, "patient_a", PW)
        first = self._send(p, contenu="un", new_conversation=True)["conversation_id"]
        second = self._send(p, contenu="deux", new_conversation=True)["conversation_id"]
        assert first != second
        assert self._send(p, contenu="suite", conversation_id=first)["conversation_id"] == first
        d = app.test_client(); _login(d, "medecin_a", PW)
        r = d.post("/api/patients/P_A001/messages", json={"contenu": "réponse", "conversation_id": first}, headers=XHR)
        assert r.get_json()["message"]["conversation_id"] == first

    def test_unknown_or_closed_conversation_is_not_used(self, app):
        d = app.test_client(); _login(d, "medecin_a", PW)
        p = app.test_client(); _login(p, "patient_a", PW)
        cid = self._send(p, contenu="x", new_conversation=True)["conversation_id"]
        d.post(f"/api/conversations/{cid}/close", json={}, headers=XHR)
        assert self._send(p, contenu="y", conversation_id=cid)["conversation_id"] != cid
        assert self._send(p, contenu="z", conversation_id="CONVNOPE")["conversation_id"] != "CONVNOPE"

    def test_iphone_voice_message_is_accepted(self, app):
        import io
        p = app.test_client(); _login(p, "patient_a", PW)
        m4a = b"\x00\x00\x00\x20ftypM4A " + b"\x00" * 64
        r = p.post("/api/patients/P_A001/messages/patient", headers=XHR, content_type="multipart/form-data",
                   data={"audio": (io.BytesIO(m4a), "voix.m4a"), "audio_duration_sec": "4"})
        assert r.status_code == 200
        got = p.get(f"/api/messages/{r.get_json()['message']['id']}/audio")
        assert got.data == m4a and got.mimetype == "audio/mp4"


class TestAccounts:
    def test_notifications_have_no_emoji(self, app, db_path):
        p = app.test_client(); _login(p, "patient_a", PW)
        p.post("/api/patients/P_A001/messages/patient", json={"contenu": "bonjour"}, headers=XHR)
        a = app.test_client(); _login(a, "admin_test", "AdminPass@2025!")
        uid = a.post("/api/admin/medecins", json={"username": "dr.emoji", "password": PW, "nom": "E", "prenom": "M"}, headers=XHR).get_json()["id"]
        for action in ("deactivate", "activate", "unlock", "validate"):
            a.post(f"/api/admin/users/{uid}/{action}", json={}, headers=XHR)
        a.delete(f"/api/admin/users/{uid}", headers=XHR)
        from security_utils import decrypt_field
        msgs = [decrypt_field(r["message"]) for r in _q(db_path, "SELECT message FROM notifications")]
        assert msgs and not [m for m in msgs if EMOJI.search(m)]

    def test_patient_can_keep_a_theme_but_not_edit_identity(self, app, db_path):
        c = app.test_client(); _login(c, "patient_a", PW)
        assert c.put("/api/settings/profile", json={"theme": "contrast"}, headers=XHR).status_code == 200
        assert c.get("/me").get_json()["theme"] == "contrast"
        assert c.put("/api/settings/profile", json={"nom": "X", "prenom": "Y", "username": "hacker"}, headers=XHR).status_code == 403

    def test_profile_save_keeps_theme(self, app):
        c = app.test_client(); _login(c, "medecin_b", PW)
        c.put("/api/settings/profile", json={"theme": "dark"}, headers=XHR)
        c.put("/api/settings/profile", json={"nom": "Test", "prenom": "Dr", "username": "medecin_b"}, headers=XHR)
        assert c.get("/me").get_json()["theme"] == "dark"

    def test_admin_edit_keeps_patient_names_encrypted(self, app, db_path):
        from security_utils import _is_encrypted
        a = app.test_client(); _login(a, "admin_test", "AdminPass@2025!")
        r = a.put("/api/admin/users/PAT_A", json={"nom": "Dupont", "prenom": "Alice"}, headers=XHR)
        assert r.status_code == 200
        assert _is_encrypted(_q(db_path, "SELECT nom FROM users WHERE id='PAT_A'")[0]["nom"])
        assert a.get("/api/admin/users/PAT_A").get_json()["nom"] == "Dupont"

    def test_forgotten_password_uses_the_decrypted_address(self, app, db_path, monkeypatch):
        import email_notif
        from security_utils import encrypt_field
        _q(db_path, "UPDATE patients SET email=? WHERE id='P_A001'", (encrypt_field("alice@example.com"),))
        _q(db_path, "UPDATE users SET email='' WHERE id='PAT_A'")
        sent = []
        monkeypatch.setattr(email_notif, "_smtp_available", lambda: True)
        monkeypatch.setattr(email_notif, "send_email", lambda to, subject, body: sent.append((to, body)) or True)
        app.test_client().post("/api/forgot-password", json={"username": "patient_a"}, headers=XHR)
        assert sent and sent[0][0] == "alice@example.com" and "/?token=" in sent[0][1]


class TestSessions:
    """A password change must close the sessions opened with the old one."""
    NEW = "OtherPass@2026!"

    def _user(self, db_path, name):
        from werkzeug.security import generate_password_hash
        _q(db_path, "INSERT OR REPLACE INTO users (id,username,password_hash,role,nom,prenom,status) VALUES (?,?,?,'medecin','S','T','active')",
           (name.upper(), name, generate_password_hash(PW)))

    def _in(self, c):
        return c.get("/me").status_code == 200

    def test_own_change_keeps_this_session_only(self, app, db_path):
        self._user(db_path, "sess_own")
        here, there = app.test_client(), app.test_client()
        _login(here, "sess_own", PW); _login(there, "sess_own", PW)
        r = here.post("/api/change-password", json={"current_password": PW, "new_password": self.NEW}, headers=XHR)
        assert r.status_code == 200
        assert self._in(here) and not self._in(there)
        assert there.get("/api/patients").status_code in (401, 403)

    def test_admin_reset_closes_every_session(self, app, db_path):
        self._user(db_path, "sess_adm")
        c = app.test_client(); _login(c, "sess_adm", PW)
        a = app.test_client(); _login(a, "admin_test", "AdminPass@2025!")
        assert a.post("/api/admin/users/SESS_ADM/reset-password", json={"new_password": self.NEW}, headers=XHR).status_code == 200
        assert not self._in(c) and self._in(a)

    def test_reset_link_closes_every_session_and_other_links(self, app, db_path):
        self._user(db_path, "sess_link")
        c = app.test_client(); _login(c, "sess_link", PW)
        for t in ("tok-a", "tok-b"):
            _q(db_path, "INSERT INTO password_resets (token,user_id,expires_at,used) VALUES (?,?,?,0)", (t, "SESS_LINK", "2099-01-01 00:00:00"))
        pub = app.test_client()
        assert pub.post("/api/reset-password", json={"token": "tok-a", "new_password": self.NEW}, headers=XHR).status_code == 200
        assert not self._in(c)
        assert pub.post("/api/reset-password", json={"token": "tok-b", "new_password": PW}, headers=XHR).status_code == 400

    def test_copied_cookie_is_dead_after_logout_but_other_devices_stay(self, app, db_path):
        self._user(db_path, "sess_out")
        c, other = app.test_client(), app.test_client()
        _login(c, "sess_out", PW); _login(other, "sess_out", PW)
        copied = c.get_cookie("session").value
        c.post("/logout", json={}, headers=XHR)
        thief = app.test_client(); thief.set_cookie("session", copied)
        assert not self._in(thief) and self._in(other)

    def test_password_change_forgets_trusted_devices(self, app):
        from routes.auth import _is_device_trusted, _mint_trusted_token, _TRUSTED_COOKIE
        with app.test_request_context():
            token = _mint_trusted_token("U9", 1)
        with app.test_request_context(headers={"Cookie": f"{_TRUSTED_COOKIE}={token}"}):
            assert _is_device_trusted("U9", 1) and not _is_device_trusted("U9", 2)


class TestHonestEmailWording:
    """Nothing says « sent » when no e-mail can leave."""

    def test_without_smtp(self, app, db_path, monkeypatch):
        import email_notif
        from security_utils import encrypt_field
        monkeypatch.setattr(email_notif, "_smtp_available", lambda: False)
        d = app.test_client(); _login(d, "medecin_a", PW)
        assert d.post("/api/email/send-reminders", json={}, headers=XHR).status_code == 503
        assert d.post("/api/patients/P_A001/messages", json={"contenu": "x"}, headers=XHR).get_json()["emailing"] is False
        same = [app.test_client().post("/api/forgot-password", json={"username": u}, headers=XHR).get_json() for u in ("patient_a", "nobody")]
        assert same[0] == same[1] and same[0]["email_available"] is False
        _q(db_path, "INSERT OR REPLACE INTO patients (id,nom,prenom,email,medecin_id,antecedents,allergies) VALUES ('P_INV',?,?,?,'MED_A','[]','[]')",
           (encrypt_field("N"), encrypt_field("P"), encrypt_field("n@example.com")))
        r = d.post("/api/patients/P_INV/send-invite", json={}, headers=XHR).get_json()
        assert r["email_sent"] is False and "/?invite=" in r["invite_url"]
        other = app.test_client(); _login(other, "medecin_b", PW)
        assert other.post("/api/patients/P_INV/send-invite", json={}, headers=XHR).status_code == 403

    def test_settings_reset_link(self, app, db_path, monkeypatch):
        import email_notif
        monkeypatch.setattr(email_notif, "_smtp_available", lambda: False)
        _q(db_path, "UPDATE users SET email='b@example.com' WHERE id='MED_B'")
        c = app.test_client(); _login(c, "medecin_b", PW)
        assert c.post("/api/settings/request-pw-reset", json={"email": "b@example.com"}, headers=XHR).status_code == 503


class TestEmails:
    def test_layout_escapes_and_has_no_emoji(self, monkeypatch):
        import email_notif
        out = []
        monkeypatch.setattr(email_notif, "send_email", lambda to, subject, body: out.append(subject + body) or True)
        email_notif.send_credentials_email("a@b.fr", "<b>Zoé</b>", "N'Guyen", "u", "p<w", "https://x.test")
        email_notif.send_message_email("a@b.fr", "Zoé", "N", "<script>", "Dr. Jean Dr. Martin", {"date": "2026-12-26", "heure": "09:10", "type": "OCT"}, "https://x.test")
        email_notif.send_account_validated_email("a@b.fr", "Zoé", "N", "u", "")
        text = "".join(out)
        assert "<script>" not in text and "<b>Zoé" not in text and "p&lt;w" in text
        assert "Dr Jean Martin" in text and "26/12/2026" in text
        assert not EMOJI.search(text)


def test_csp_allows_no_outside_host(app):
    csp = app.test_client().get("/").headers["Content-Security-Policy"]
    assert "http" not in csp and ".com" not in csp and ".net" not in csp
    assert "object-src 'none'" in csp and "frame-ancestors 'none'" in csp


def _seed(tmp_path, *args, **env):
    from cryptography.fernet import Fernet
    key = tmp_path / "key"
    if not key.exists():
        key.write_text(Fernet.generate_key().decode())
    base = {**os.environ, "OPHTALMO_DB_PATH": str(tmp_path / "new.db"), "DATABASE_URL": "", "SESSION_COOKIE_SECURE": "0",
            "FIELD_ENCRYPTION_KEY": key.read_text(), **env}
    return subprocess.run([sys.executable, os.path.join(ROOT, "seed_stress.py"), *args], env=base, capture_output=True, text=True)


def test_seed_stress_on_a_fresh_install(tmp_path):
    r = _seed(tmp_path, "--patients", "12")
    assert r.returncode == 0, r.stderr
    rows = _q(str(tmp_path / "new.db"), "SELECT nom, medecin_id FROM patients WHERE id NOT IN ('P001','P002')")
    assert len(rows) >= 12 and all(x["nom"].startswith("gAAAAA") and x["medecin_id"] for x in rows)
    again = _seed(tmp_path)
    assert again.returncode != 0 and "--yes" in again.stderr      # never piles up by accident


def test_seed_stress_refuses_production(tmp_path):
    r = _seed(tmp_path, SESSION_COOKIE_SECURE="1")
    assert r.returncode != 0 and not (tmp_path / "new.db").exists()
