"""Who may reach what: patient files, sessions, consents, notifications, patient's own view, PDFs."""
import datetime
import json
import re
import sqlite3

import pytest

from tests.test_patient_file import _authed, _upload
from tests.test_smoke import _authed as _admin_login

# Every URL that names a patient, read from the application itself: a route added later is tested too.
FILE = "P_GUARD"
_ARGS = {"pid": FILE, "patient_id": FILE}


def _patient_routes(app):
    out = []
    for r in app.url_map.iter_rules():
        if set(r.arguments) & set(_ARGS):
            url = re.sub(r"<(?:\w+:)?(\w+)>", lambda m: _ARGS.get(m[1], "X1"), r.rule)
            out += [(m, url) for m in sorted(r.methods - {"HEAD", "OPTIONS"})]
    return sorted(out)


def pytest_generate_tests(metafunc):
    if "route" in metafunc.fixturenames:
        # Collected from the source so that each route is one visible test case.
        import pathlib
        rules = []
        for f in sorted((pathlib.Path(__file__).parent.parent / "routes").glob("*.py")):
            for rule, methods in re.findall(r"@bp\.route\('([^']*<(?:pid|patient_id)>[^']*)'(?:, methods=\[([^\]]*)\])?", f.read_text()):
                for m in re.findall(r"\w+", methods or "GET"):
                    rules.append((m, re.sub(r"<(\w+)>", lambda x: _ARGS.get(x[1], "X1"), rule)))
        metafunc.parametrize("route", sorted(rules), ids=lambda r: f"{r[0]} {r[1]}")


@pytest.fixture(scope="module")
def guarded(app_and_db):
    """A patient of medecin_a with one of everything; patient_a and medecin_b have no link to them."""
    from security_utils import encrypt_patient_fields
    from werkzeug.security import generate_password_hash
    application, path = app_and_db
    pii = encrypt_patient_fields({"nom": "Garde", "prenom": "Léa", "ddn": "1990-05-05", "telephone": "", "email": "lea@example.com"})
    con = sqlite3.connect(path)
    con.execute("INSERT INTO patients (id,nom,prenom,ddn,sexe,email,medecin_id) VALUES (?,?,?,?,'F',?,'MED_A')",
                (FILE, pii["nom"], pii["prenom"], pii["ddn"], pii["email"]))
    con.execute("INSERT INTO users (id,username,password_hash,role,nom,prenom,patient_id,status) VALUES ('PAT_G','patient_g',?,'patient',?,?,?,'active')",
                (generate_password_hash("SecurePass@2025!"), pii["nom"], pii["prenom"], FILE))
    con.commit()
    con.close()
    return application


def _call(client, method, url, **kw):
    return client.open(url, method=method, **({} if method == "GET" else {"json": kw.get("json", {})}))


# ─── Patient files ───────────────────────────────────────────────────────────

def test_route_list_is_complete(app, request):
    listed = {i.callspec.params["route"] for i in request.session.items if "route" in getattr(getattr(i, "callspec", None), "params", {})}
    if listed:
        assert listed == set(_patient_routes(app))


@pytest.mark.parametrize("user", ["medecin_b", "patient_a"])
def test_strangers_get_403(guarded, db_path, route, user):
    def snapshot():
        con = sqlite3.connect(db_path)
        try:
            return [con.execute(f"SELECT * FROM {t}").fetchall() for t in ("patients", "suivi_postop", "patient_consents", "patient_doctors", "historique")]
        finally:
            con.close()
    before = snapshot()
    assert _call(_authed(guarded, user), *route).status_code == 403
    assert snapshot() == before


def test_anonymous_gets_401(guarded, route):
    c = guarded.test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    assert _call(c, *route).status_code == 401


@pytest.mark.parametrize("user", ["medecin_b", "patient_a"])
@pytest.mark.parametrize("url,body", [
    ("/api/consent/grant", {"patient_id": FILE, "consent_type": "ai_analysis"}),
    ("/api/consent/revoke", {"patient_id": FILE, "consent_type": "ai_analysis"}),
    ("/api/rdv", {"patient_id": FILE, "date": "2031-01-01", "heure": "10:00"}),
])
def test_strangers_get_403_when_the_patient_is_in_the_body(guarded, user, url, body):
    assert _authed(guarded, user).post(url, json=body).status_code == 403


def test_a_doctor_cannot_create_accounts_on_their_own(guarded):
    """/api/register let any doctor create another doctor without admin approval."""
    r = _authed(guarded, "medecin_a").post("/api/register", json={"username": "intrus", "password": "SecurePass@2025!", "role": "medecin", "nom": "X"})
    assert r.status_code in (404, 405)


def test_object_ids_do_not_open_another_file(guarded):
    """Records of the guarded patient, asked for by their own id or through another file."""
    a, b, p = _authed(guarded, "medecin_a"), _authed(guarded, "medecin_b"), _authed(guarded, "patient_a")
    rdv = a.post("/api/rdv", json={"patient_id": FILE, "date": "2031-02-01", "heure": "10:00"}).get_json()["rdv"]["id"]
    msg = a.post(f"/api/patients/{FILE}/messages", json={"contenu": "Bonjour"}).get_json()["message"]
    for method, url in (("PUT", f"/api/rdv/{rdv}"), ("DELETE", f"/api/rdv/{rdv}"), ("POST", f"/api/rdv/{rdv}/valider"),
                        ("GET", f"/api/conversations/{msg['conversation_id']}/messages")):
        for c in (b, p):
            assert _call(c, method, url).status_code == 403, url
    hid = a.post(f"/api/patients/{FILE}/historique", json={"date": "2024-01-01", "motif": "x"}).get_json()["id"]
    oid = a.post(f"/api/patients/{FILE}/ordonnances", json={"type": "bilan", "contenu": {"examens": ["OCT"]}}).get_json()["id"]
    for method, url in (("PUT", f"historique/{hid}"), ("DELETE", f"historique/{hid}"), ("GET", f"ordonnances/{oid}/pdf"), ("DELETE", f"ordonnances/{oid}")):
        assert _call(a, method, f"/api/patients/P_A001/{url}").status_code == 404, url


def test_those_who_may_still_can(guarded, db_path):
    for user in ("medecin_a", "patient_g"):
        assert _authed(guarded, user).get(f"/api/patients/{FILE}").status_code == 200
    con = sqlite3.connect(db_path)
    con.execute("INSERT INTO patient_doctors (patient_id, medecin_id) VALUES (?, 'MED_B')", (FILE,))
    con.commit()
    b = _authed(guarded, "medecin_b")
    for url in ("suivi", "trends", "audit", "has-account", "pdf"):
        assert b.get(f"/api/patients/{FILE}/{url}").status_code == 200, url
    con.execute("DELETE FROM patient_doctors WHERE patient_id=?", (FILE,))
    # A patient without a doctor: any doctor may take charge of them, and nothing else.
    con.execute("INSERT INTO patients (id,nom,prenom,medecin_id) VALUES ('P_FREE','Libre','Jo','')")
    con.commit()
    assert b.get("/api/patients/P_FREE").status_code == 403
    assert b.post("/api/patients/P_FREE/claim", json={}).status_code == 200
    assert b.get("/api/patients/P_FREE").status_code == 200
    con.execute("DELETE FROM patients WHERE id='P_FREE'")
    con.commit()
    con.close()


# ─── Session ─────────────────────────────────────────────────────────────────

def _set_idle(client, minutes):
    with client.session_transaction() as s:
        s["_last_active"] = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=minutes)).replace(tzinfo=None).isoformat()


def _stamp(client):
    with client.session_transaction() as s:
        return s.get("_last_active")


def test_idle_session_ends(app):
    c, limit = _authed(app, "medecin_a"), app.config["SESSION_IDLE_TIMEOUT"]
    assert _stamp(c), "login must start the clock"
    _set_idle(c, limit - 1)
    assert c.get("/api/patients").status_code == 200
    _set_idle(c, limit + 1)
    assert c.get("/api/patients").status_code in (401, 403)
    assert c.get("/me").status_code == 401


def test_background_requests_do_not_keep_a_session_alive(app):
    c = _authed(app, "medecin_a")
    _set_idle(c, 5)
    before = _stamp(c)
    for url, headers in (("/api/rdv", {}), ("/api/notifications", {}), ("/api/patients", {"X-Background": "1"}), ("/static/js/ui.js", {})):
        assert c.get(url, headers=headers).status_code == 200
        assert _stamp(c) == before, url
    c.get("/me")
    assert _stamp(c) > before


# ─── Consent ─────────────────────────────────────────────────────────────────

def test_consent_rows_have_an_id_and_the_last_decision_wins(guarded, db_path):
    c = _authed(guarded, "patient_g")
    state = lambda: next(x for x in c.get(f"/api/consent/status/{FILE}").get_json()["consents"] if x["consent_type"] == "ai_analysis")["granted"]
    for url, expected in (("grant", True), ("revoke", False), ("grant", True)):  # same second
        assert c.post(f"/api/consent/{url}", json={"patient_id": FILE, "consent_type": "ai_analysis"}).status_code == 200
        assert state() is expected
    con = sqlite3.connect(db_path)
    ids = [r[0] for r in con.execute("SELECT id FROM patient_consents WHERE patient_id=?", (FILE,))]
    log = con.execute("SELECT table_name, user_id, patient_id FROM audit_log WHERE action='consent_granted' AND patient_id=?", (FILE,)).fetchone()
    con.close()
    assert len(ids) == 3 == len(set(ids)) and all(ids)
    assert log == ("patient_consents", "PAT_G", FILE)


# ─── Notifications ───────────────────────────────────────────────────────────

def test_doctor_and_patient_read_their_own_copy(guarded):
    doc, pat, other = (_authed(guarded, u) for u in ("medecin_a", "patient_g", "medecin_b"))
    doc.post(f"/api/patients/{FILE}/messages", json={"contenu": "Vos résultats sont arrivés"})
    find = lambda c: next((n for n in c.get("/api/notifications").get_json() if n["patient_id"] == FILE and n["type"] == "message_medecin"), None)
    nid = find(pat)["id"]
    seen = lambda c: next(n for n in c.get("/api/notifications").get_json() if n["id"] == nid)["lu"]
    assert other.post(f"/api/notifications/{nid}/lu", json={}).status_code == 404
    assert _authed(guarded, "patient_a").post(f"/api/notifications/{nid}/lu", json={}).status_code == 404
    assert (seen(doc), seen(pat)) == (False, False)
    assert doc.post(f"/api/notifications/{nid}/lu", json={}).status_code == 200
    assert (seen(doc), seen(pat)) == (True, False)
    assert doc.delete("/api/notifications", json={}).status_code == 200
    assert doc.get("/api/notifications").get_json() == []
    assert seen(pat) is False
    assert pat.post(f"/api/notifications/{nid}/lu", json={}).status_code == 200
    assert seen(pat) is True


# ─── What the patient receives ───────────────────────────────────────────────

def test_patient_never_receives_ai_drafts_or_internal_notes(guarded, db_path):
    doc, pat = _authed(guarded, "medecin_a"), _authed(guarded, "patient_g")
    sent = pat.post(f"/api/patients/{FILE}/upload", json={"type": "Courrier"}).get_json()["id"]
    scan = _upload(doc, url=f"/api/patients/{FILE}").get_json()["id"]
    con = sqlite3.connect(db_path)
    con.execute("UPDATE documents SET analyse_ia='SECRET ia', notes='SECRET note', medecin_id='MED_A' WHERE id IN (?,?)", (sent, scan))
    con.execute("INSERT INTO questions (id,patient_id,question,reponse_ia) VALUES ('Q_G',?,'?','SECRET brouillon')", (FILE,))
    con.commit()
    con.close()
    doc.post(f"/api/patients/{FILE}/historique", json={"date": "2024-02-02", "motif": "Contrôle", "notes": "SECRET clinique"})
    doc.post(f"/api/patients/{FILE}/ivt", json={"oeil": "OD", "date": "2024-02-02", "notes": "SECRET geste"})
    doc.post("/api/rdv", json={"patient_id": FILE, "date": "2031-03-01", "heure": "09:00", "notes": "SECRET agenda"})
    urls = [f"/api/patients/{FILE}{x}" for x in ("", "/documents", f"/documents/{sent}", f"/documents/{scan}", "/ivt", "/suivi", "/questions")]
    for url in urls:
        r = pat.get(url)
        assert r.status_code == 200 and "SECRET" not in r.get_data(as_text=True), url
    assert "SECRET ia" in doc.get(f"/api/patients/{FILE}/documents").get_data(as_text=True)


# ─── Consultation: undo a deletion ───────────────────────────────────────────

def test_restore_consultation(guarded):
    c, url = _authed(guarded, "medecin_a"), f"/api/patients/{FILE}/historique"
    hid = c.post(url, json={"date": "2024-03-03", "motif": "À garder", "acuite_od": "8/10"}).get_json()["id"]
    ids = lambda: [h["id"] for h in c.get(f"/api/patients/{FILE}").get_json()["historique"]]
    assert c.post(f"{url}/{hid}/restore", json={}).status_code == 404  # not deleted
    c.delete(f"{url}/{hid}", json={})
    assert hid not in ids()
    assert c.post(f"{url}/{hid}/restore", json={}).status_code == 200
    assert hid in ids()


# ─── PDFs ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("type_,contenu", [
    ("medicaments", {"medicaments": [{"nom": "Azopt <b>&", "posologie": "1 goutte", "duree": "3 mois"}]}),
    ("medicaments", [{"name": "Ancien format", "dosage": "1/j"}]),
    ("lunettes", {"od_sph": "-0.50", "og_sph": "+1.00", "og_axe": "95", "addition": "+2.50", "type_verre": "progressifs"}),
    ("bilan", {"examens": ["OCT maculaire", "Champ visuel"]}),
    ("bilan", {}),
])
def test_prescription_pdf(guarded, type_, contenu):
    from routes.ordonnances import _pdf_blocks
    c = _authed(guarded, "medecin_a")
    oid = c.post(f"/api/patients/{FILE}/ordonnances", json={"type": type_, "contenu": contenu, "notes": "Voir l'opticien"}).get_json()["id"]
    r = c.get(f"/api/patients/{FILE}/ordonnances/{oid}/pdf")
    assert r.status_code == 200 and r.data[:5] == b"%PDF-"
    assert "{" not in repr([getattr(b, "text", "") for b in _pdf_blocks(type_, contenu)]) and _pdf_blocks(type_, contenu)


def test_summary_pdf(guarded):
    r = _authed(guarded, "medecin_a").get(f"/api/patients/{FILE}/pdf")
    assert r.status_code == 200 and r.mimetype == "application/pdf"


# ─── Same-day visits ─────────────────────────────────────────────────────────

def test_same_day_visits_keep_the_order_they_were_entered(guarded):
    c, url = _authed(guarded, "medecin_a"), f"/api/patients/{FILE}"
    for motif, iop in (("Avant injection", "16"), ("Contrôle 1 h après", "34"), ("Visite plus ancienne", "12")):
        c.post(f"{url}/historique", json={"date": "2030-01-01" if iop == "12" else "2030-06-01", "motif": motif, "tension_og": iop})
    assert [h["tension_og"] for h in c.get(url).get_json()["historique"]][:3] == ["34", "16", "12"]
    assert [t["tension_og"] for t in c.get(f"{url}/trends").get_json()][-3:] == ["12", "16", "34"]
    row = next(p for p in c.get("/api/patients").get_json() if p["id"] == FILE)
    assert (row["to_og"], row["to_og_date"]) == ("34", "2030-06-01")


# ─── Export and import ───────────────────────────────────────────────────────

def test_export_without_name_has_no_identifier(guarded):
    text = _authed(guarded, "medecin_a").get(f"/api/patients/{FILE}/export").get_data(as_text=True)
    for secret in (FILE, "Garde", "Léa", "1990-05-05", "lea@example.com"):
        assert secret not in text


def test_import_reads_a_long_table_completely_without_ai(guarded, db_path, monkeypatch):
    import routes.patients_import as imp
    monkeypatch.setattr(imp, "call_llm", lambda *a, **k: pytest.fail("a clear table must not go to the AI"))
    monkeypatch.setattr(imp, "_auto_create_account", lambda *a, **k: None)
    c = _authed(guarded, "medecin_b")
    lines = [f"Import{i};Zoé;0{1 + i % 9}/02/1980;Féminin;HTA, Glaucome" for i in range(400)]
    r = c.post("/api/import/csv", json={"content": "\ufeffNOM;Prénom;Date de naissance;Sexe;Antécédents\n" + "\n".join(lines)}).get_json()
    con = sqlite3.connect(db_path)
    try:
        assert r["ok"] and r["count"] == 400
        p = c.get(f"/api/patients/{r['added'][-1]['id']}").get_json()
        assert (p["nom"], p["ddn"], p["sexe"], p["antecedents"]) == ("Import399", "1980-02-04", "F", ["HTA", "Glaucome"])
    finally:
        con.executemany("DELETE FROM patients WHERE id=?", [(a["id"],) for a in r.get("added", [])])
        con.commit()
        con.close()


def test_import_never_fails_in_silence(guarded, monkeypatch):
    import routes.patients_import as imp
    c = _authed(guarded, "medecin_b")
    monkeypatch.setattr(imp, "call_llm", lambda *a, **k: "[]")
    assert c.post("/api/import/csv", json={"content": "du texte libre"}).status_code == 422
    assert c.post("/api/import/csv", json={"content": "Nom,Prénom\n"}).status_code == 422
    assert c.post("/api/import/csv", json={"content": "x" * 7000}).status_code == 413


# ─── Identity ────────────────────────────────────────────────────────────────

def test_blank_sex_stays_blank(guarded, db_path):
    c, url = _authed(guarded, "medecin_a"), f"/api/patients/{FILE}"
    p = c.get(url).get_json()
    who = {k: p[k] for k in ("nom", "prenom", "ddn", "telephone", "email", "antecedents", "allergies")}
    assert c.put(url, json={**who, "sexe": ""}).status_code == 200
    assert c.get(url).get_json()["sexe"] == ""
    c.put(url, json={**who, "sexe": "F"})
    c.put(url, json=who)  # not mentioned: unchanged
    assert c.get(url).get_json()["sexe"] == "F"


# ─── Permanent purge ─────────────────────────────────────────────────────────

def test_purge_leaves_nothing(guarded, db_path):
    import os
    from routes.patients import _PATIENT_TABLES
    doc, pat = _authed(guarded, "medecin_a"), _authed(guarded, "patient_g")
    admin = _admin_login(guarded, "admin_test", "AdminPass@2025!")
    admin.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    _upload(doc, url=f"/api/patients/{FILE}")
    doc.post(f"/api/patients/{FILE}/messages", json={"contenu": "Bonjour"})
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    audio = os.path.join(os.path.dirname(db_path), "purge_test.enc")
    open(audio, "w").close()
    con.execute("UPDATE messages SET audio_path=? WHERE patient_id=?", (audio, FILE))
    con.commit()
    files = [r[0] for r in con.execute("SELECT image_path FROM documents WHERE patient_id=? AND image_path!=''", (FILE,))] + [audio]
    assert len(files) >= 2 and all(os.path.exists(f) for f in files)

    # A table added later with a patient_id must be in the purge list.
    tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    owned = {t for t in tables if any(c[1] == "patient_id" for c in con.execute(f"PRAGMA table_info({t})"))}
    assert owned - {"users", "audit_log"} == set(_PATIENT_TABLES)

    others = lambda: {t: con.execute(f"SELECT COUNT(*) FROM {t} WHERE patient_id IS NOT ?", (FILE,)).fetchone()[0] for t in _PATIENT_TABLES}
    before = others()
    assert admin.delete(f"/api/patients/{FILE}/purge", json={}).status_code == 409  # must be in the trash first
    assert doc.delete(f"/api/patients/{FILE}/purge", json={}).status_code == 403
    doc.delete(f"/api/patients/{FILE}", json={})
    r = admin.delete(f"/api/patients/{FILE}/purge", json={})
    assert r.status_code == 200 and r.get_json()["files_left"] == 0
    assert not any(os.path.exists(f) for f in files)
    for t in owned - {"audit_log"}:
        assert con.execute(f"SELECT COUNT(*) FROM {t} WHERE patient_id=?", (FILE,)).fetchone()[0] == 0, t
    for t in ("notification_state", "login_attempts"):
        assert con.execute(f"SELECT COUNT(*) FROM {t} WHERE user_id='PAT_G'").fetchone()[0] == 0, t
    log = " ".join(str(tuple(r)) for r in con.execute("SELECT action, detail FROM audit_log WHERE patient_id=? OR user_id='PAT_G'", (FILE,)))
    assert "Garde" not in log and "GDPR_PURGE" in log
    assert others() == before
    con.close()
    assert pat.get("/me").status_code == 401
