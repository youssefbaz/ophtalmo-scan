"""Patient list: every measure carries its own date. Patient edit: a name cannot be erased."""
import pytest

PW = "SecurePass@2025!"


@pytest.fixture
def med(app_and_db):
    application, _ = app_and_db
    c = application.test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    assert c.post("/login", json={"username": "medecin_a", "password": PW}).status_code == 200
    return c


def _new(c, **kw):
    r = c.post("/api/patients", json={"nom": "Mesure", "prenom": "Test", "ddn": "1970-01-01", "sexe": "", "email": "m@example.com", "send_email": False, **kw})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["id"]


def _row(c, pid):
    return next(p for p in c.get("/api/patients").get_json() if p["id"] == pid)


def test_measure_dates_differ_from_last_visit(med):
    pid = _new(med)
    visit = lambda **kw: med.post(f"/api/patients/{pid}/historique", json={"motif": "Contrôle", **kw})
    assert visit(date="2024-01-10", acuite_od="8/10", tension_od="25").status_code < 300
    assert visit(date="2025-02-11", acuite_od="9/10").status_code < 300
    assert visit(date="2026-03-12").status_code < 300
    p = _row(med, pid)
    assert p["last_consult"] == "2026-03-12"
    assert (p["av_od"], p["av_od_date"]) == ("9/10", "2025-02-11")
    assert (p["to_od"], p["to_od_date"]) == ("25", "2024-01-10")
    assert (p["to_og"], p["to_og_date"]) == ("", "")


@pytest.mark.parametrize("bad", [{"nom": "", "prenom": "Test"}, {"nom": "Mesure", "prenom": "  "}])
def test_name_cannot_be_erased(med, bad):
    pid = _new(med)
    assert med.put(f"/api/patients/{pid}", json=bad).status_code == 400
    assert _row(med, pid)["nom"] == "Mesure"
