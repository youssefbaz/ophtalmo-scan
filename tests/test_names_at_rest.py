"""A patient's name is never readable in the database, and stays readable in the application."""
import datetime
import sqlite3

import pytest

from tests.test_patient_file import _authed
from tests.test_smoke import _authed as _login

NOM, PRENOM, PW = "Zylberquist", "Apolline", "SecurePass@2025!"
XHR = {"X-Requested-With": "XMLHttpRequest"}


def _dump(db_path):
    con = sqlite3.connect(db_path)
    try:
        return "\n".join(line for line in con.iterdump() if "INSERT INTO" in line)
    finally:
        con.close()


def _hidden(db_path, *words):
    # Account names (patient.apolline.zylberquist) are lower case and stay readable: they are used to log in.
    text = _dump(db_path)
    return not [w for w in words if w in text]


@pytest.fixture
def admin(app):
    c = _login(app, "admin_test", "AdminPass@2025!")
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    return c


def _account(admin, username):
    return next(u for u in admin.get("/api/admin/users").get_json() if u["username"] == username)


def test_every_way_to_create_an_account(app, db_path, admin):
    doc = _authed(app, "medecin_a")
    names = lambda i: {"nom": f"{NOM}{i}", "prenom": PRENOM}
    made = {}
    r = doc.post("/api/patients", json={**names(1), "ddn": "1980-01-01", "email": "a1@example.com", "send_email": False}).get_json()
    made[1] = r["credentials"]["username"]
    r = admin.post("/api/admin/patients", json={**names(2), "ddn": "1980-01-01", "email": "a2@example.com", "medecin_id": "MED_A", "send_email": False}).get_json()
    made[2] = r["credentials"]["username"]
    r = doc.post("/api/import/csv", json={"content": f"Nom,Prénom,E-mail\n{NOM}3,{PRENOM},\n"}).get_json()
    made[3] = r["added"][0]["credentials"]["username"]
    made[4] = "register.four"
    assert doc.post("/api/register", json={**names(4), "username": made[4], "password": PW, "role": "patient", "patient_id": "P_A001"}).status_code == 201
    made[5] = "free.five"
    assert app.test_client().post("/api/patient-register", json={**names(5), "username": made[5], "password": PW, "ddn": "1980-01-01", "email": "a5@example.com"}, headers=XHR).status_code == 201
    # Account made by hand for a patient who has none: the default account name comes from the real name.
    con = sqlite3.connect(db_path)
    con.execute("DELETE FROM users WHERE username=?", (made[1],))
    pid = next(p["id"] for p in doc.get("/api/patients").get_json() if p["nom"] == f"{NOM}1")
    con.commit()
    made[1] = doc.post(f"/api/patients/{pid}/create-account", json={}).get_json()["username"]
    assert made[1] == f"patient.{PRENOM}.{NOM}1".lower()

    # Things that write names or reasons elsewhere: notifications and the audit log.
    doc.post(f"/api/patients/{pid}/chirurgie", json={"date_chirurgie": "2026-01-05", "type_chirurgie": "Cataracte OG", "add_to_agenda": False})
    doc.post(f"/api/patients/{pid}/historique", json={"date": "2026-01-04", "motif": "MotifTresPrive"})
    admin.post(f"/api/admin/users/{_account(admin, made[2])['id']}/deactivate", json={})
    assert _hidden(db_path, NOM, PRENOM, "MotifTresPrive")

    # Still readable where it should be.
    for i, username in made.items():
        rows = [u for u in admin.get("/api/admin/users").get_json() if u["username"] == username]
        assert (rows[0]["nom"], rows[0]["prenom"]) == (f"{NOM}{i}", PRENOM), i
    assert any(f"{NOM}1" in n["message"] for n in doc.get("/api/notifications").get_json())
    assert any(a["detail"] == "MotifTresPrive" for a in doc.get(f"/api/patients/{pid}/audit").get_json())
    assert [p["nom"] for p in admin.get(f"/api/admin/patients?q={NOM.lower()}1").get_json()] == [f"{NOM}1"]
    me = _login(app, made[5], PW).get("/me").get_json()
    assert (me["nom"], me["prenom"]) == (f"{NOM}5", PRENOM)


def test_migration_encrypts_old_rows_once_and_loses_nothing(app, tmp_path):
    from database import migrations
    from security_utils import decrypt_field
    con = sqlite3.connect(tmp_path / "old.db")
    con.row_factory = sqlite3.Row
    migrations._create_tables(con)
    con.execute("INSERT INTO patients (id,nom,prenom,email) VALUES ('P9',?,?,'z@example.com')", (NOM, PRENOM))
    con.execute("INSERT INTO users (id,username,password_hash,role,nom,prenom,patient_id) VALUES ('U9','z','h','patient',?,?,'P9')", (NOM, PRENOM))
    con.execute("INSERT INTO users (id,username,password_hash,role,nom,prenom) VALUES ('U8','dr','h','medecin','Martin','Jean')")
    con.execute("INSERT INTO notifications (id,message,patient_id) VALUES ('N9',?,'P9')", (f"Message de {PRENOM} {NOM}",))
    con.executemany("INSERT INTO audit_log (id,action,table_name,record_id,detail,created_at) VALUES (?,'INSERT','patients','P9',?,'2025-01-01')",
                    [(f"A{i:05d}", f"{PRENOM} {NOM} {i}") for i in range(2300)])
    con.commit()
    tables = {"patients": ("nom", "prenom", "email"), "users": ("nom", "prenom"), "notifications": ("message",), "audit_log": ("detail",)}
    raw = lambda: {t: [tuple(r) for r in con.execute(f"SELECT id, {', '.join(c)} FROM {t} ORDER BY id")] for t, c in tables.items()}
    plain = lambda d: {t: [tuple(decrypt_field(x or "") for x in r) for r in rows] for t, rows in d.items()}
    before = raw()
    with app.app_context():
        migrations._migrate(con)
        first = raw()
        migrations._migrate(con)
    assert raw() == first, "a second start must not touch encrypted rows"
    after = plain(first)
    after["users"] = [u for u in after["users"] if u[0] != "U000"]  # admin added by the migration
    assert after == before
    assert not [w for w in (NOM, PRENOM) if w in str(first)]
    assert ("U8", "Martin", "Jean") in first["users"], "doctors' names are not patient data"
    con.close()


def test_pdf_of_a_deleted_prescription_is_gone(app):
    c, url = _authed(app, "medecin_a"), "/api/patients/P_A001/ordonnances"
    oid = c.post(url, json={"type": "bilan", "contenu": {"examens": ["OCT"]}}).get_json()["id"]
    assert c.get(f"{url}/{oid}/pdf").status_code == 200
    c.delete(f"{url}/{oid}", json={})
    assert c.get(f"{url}/{oid}/pdf").status_code == 404


def test_summary_lists_only_appointments_still_to_come(app, monkeypatch):
    from database import get_db
    from routes import _pdf, patients_import
    seen = []
    monkeypatch.setattr(_pdf, "txt", lambda v, _t=_pdf.txt: (seen.append(str(v)), _t(v))[1])
    today, now = datetime.date.today().isoformat(), datetime.datetime.now()
    if not 0 < now.hour < 23:
        pytest.skip("needs an hour before and after now on the same day")
    rdv = lambda h, t: {"date": today, "heure": f"{h:02d}:00", "type": t, "statut": "confirmé"}
    p = {"id": "P", "nom": "N", "prenom": "P", "antecedents": [], "allergies": [], "historique": [], "historique_total": 0, "ivt": [],
         "ordonnances": [], "rdv": [rdv(now.hour - 1, "DejaPasse"), rdv(now.hour + 1, "EncoreAVenir")]}
    with app.app_context():
        patients_import._summary_pdf(get_db(), p, {"id": "MED_A", "role": "medecin", "nom": "Test", "prenom": "Dr", "organisation": ""})
    assert "EncoreAVenir" in seen and "DejaPasse" not in seen
