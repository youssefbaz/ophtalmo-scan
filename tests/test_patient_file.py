"""Patient file: eye and exam date on images, image flag and access, injections, schema."""
import base64
import datetime
import io
import sqlite3

import pytest
from PIL import Image

from tests.test_smoke import _authed as _login

URL = "/api/patients/P_A001"


def _authed(app, user):
    c = _login(app, user)
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"  # like the browser: required for non-JSON writes
    return c


def _jpeg(color=(200, 80, 20)):
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), color).save(buf, "JPEG")
    return buf.getvalue()


def _upload(client, url=URL, **fields):
    return client.post(f"{url}/upload", data={"file": (io.BytesIO(_jpeg()), "scan.jpg"), "type": "OCT", **fields},
                       content_type="multipart/form-data")


def _exam_image(client, doc_id):
    return next(d for d in client.get(URL).get_json()["imagerie"] if d["id"] == doc_id)


# ─── Upload: eye and exam date ───────────────────────────────────────────────

@pytest.mark.parametrize("sent,stored", [("OD", "OD"), ("og", "OG"), ("ODG", "ODG"), ("", "")])
def test_upload_stores_eye_and_date(app, sent, stored):
    c = _authed(app, "medecin_a")
    r = _upload(c, oeil=sent, date="2024-02-29")
    assert r.status_code == 200
    doc = _exam_image(c, r.get_json()["id"])
    assert (doc["oeil"], doc["date"], doc["mime"]) == (stored, "2024-02-29", "image/jpeg")


def test_upload_without_date_uses_today(app):
    c = _authed(app, "medecin_a")
    assert _exam_image(c, _upload(c).get_json()["id"])["date"] == datetime.date.today().isoformat()


@pytest.mark.parametrize("fields", [
    {"oeil": "gauche"}, {"oeil": "OD OG"}, {"date": "2026-02-31"}, {"date": "12/03/2024"}, {"date": "1700-01-01"},
    {"date": (datetime.date.today() + datetime.timedelta(days=3)).isoformat()},
])
def test_upload_rejects_bad_eye_or_date(app, db_path, fields):
    con = sqlite3.connect(db_path)
    count = lambda: con.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
    before = count()
    c = _authed(app, "medecin_a")
    assert _upload(c, **fields).status_code == 400
    assert c.post(f"{URL}/upload", json={"type": "OCT", **fields}).status_code == 400
    assert count() == before
    con.close()


def test_update_document(app):
    c = _authed(app, "medecin_a")
    doc_id = _upload(c).get_json()["id"]
    assert c.put(f"{URL}/documents/{doc_id}", json={"oeil": "OG", "date": "2024-05-01", "type": "Rétinographie"}).status_code == 200
    doc = _exam_image(c, doc_id)
    assert (doc["oeil"], doc["date"], doc["type"]) == ("OG", "2024-05-01", "Rétinographie")
    assert c.put(f"{URL}/documents/{doc_id}", json={"oeil": "X"}).status_code == 400
    assert c.put(f"{URL}/documents/{doc_id}", json={"date": "demain"}).status_code == 400
    assert _authed(app, "patient_a").put(f"{URL}/documents/{doc_id}", json={"oeil": "OD"}).status_code == 403
    assert _authed(app, "medecin_b").put(f"{URL}/documents/{doc_id}", json={"oeil": "OD"}).status_code == 403


# ─── has_image and leaks ─────────────────────────────────────────────────────

def test_has_image_covers_files_on_disk_and_legacy_rows(app, db_path):
    c = _authed(app, "medecin_a")
    on_disk = _upload(c).get_json()["id"]
    no_file = c.post(f"{URL}/upload", json={"type": "Compte-rendu"}).get_json()["id"]
    con = sqlite3.connect(db_path)
    con.execute("INSERT OR REPLACE INTO documents (id,patient_id,type,date,source,image_b64) VALUES ('DOC_OLD','P_A001','OCT','2020-01-01','imagerie',?)",
                (base64.b64encode(_jpeg()).decode(),))
    con.commit()
    con.close()
    flags = {d["id"]: d["has_image"] for d in c.get(URL).get_json()["imagerie"]}
    assert (flags[on_disk], flags["DOC_OLD"], flags[no_file]) == (True, True, False)
    assert c.get(f"{URL}/documents/DOC_OLD/image").data == _jpeg()


def test_server_paths_and_image_data_stay_on_the_server(app):
    c = _authed(app, "medecin_a")
    doc_id = _upload(c).get_json()["id"]
    body = c.get(URL).get_data(as_text=True)
    for key in ("image_path", "image_b64", "audio_path"):
        assert key not in body
    assert "image_path" not in c.get(f"{URL}/documents/{doc_id}").get_json()


# ─── Binary image endpoint ───────────────────────────────────────────────────

def test_image_endpoint_bytes_and_headers(app):
    c = _authed(app, "medecin_a")
    url = f"{URL}/documents/{_upload(c).get_json()['id']}/image"
    r = c.get(url)
    assert r.status_code == 200 and r.mimetype == "image/jpeg" and r.data[:2] == b"\xff\xd8"
    assert "private" in r.headers["Cache-Control"] and "no-cache" in r.headers["Cache-Control"]
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert c.get(url, headers={"If-None-Match": r.headers["ETag"]}).status_code == 304


def test_image_endpoint_access(app, client):
    doc_id = _upload(_authed(app, "medecin_a")).get_json()["id"]
    url = f"{URL}/documents/{doc_id}/image"
    etag = {"If-None-Match": f'"{doc_id}"'}
    assert _authed(app, "patient_a").get(url).status_code == 200
    # A known ETag must never open the door: access is checked before the 304.
    other = _authed(app, "medecin_b")
    assert other.get(url).status_code == 403
    assert other.get(url, headers=etag).status_code == 403
    assert app.test_client().get(url, headers=etag).status_code == 401


def test_image_endpoint_without_file(app):
    c = _authed(app, "medecin_a")
    doc_id = c.post(f"{URL}/upload", json={"type": "Compte-rendu"}).get_json()["id"]
    assert c.get(f"{URL}/documents/{doc_id}/image").status_code == 404


# ─── Injections ──────────────────────────────────────────────────────────────

def test_injections_are_numbered_by_date_and_restorable(app):
    c = _authed(app, "medecin_a")
    for i in c.get(f"{URL}/ivt").get_json():
        c.delete(f"{URL}/ivt/{i['id']}")
    add = lambda d: c.post(f"{URL}/ivt", json={"oeil": "OD", "medicament": "Aflibercept", "dose": "2 mg", "date": d}).get_json()
    numbers = lambda: [(i["date"], i["numero"]) for i in reversed(c.get(f"{URL}/ivt").get_json())]
    add("2024-03-01"); add("2024-05-01")
    late = add("2024-04-01")
    assert late["numero"] == 2 and numbers() == [("2024-03-01", 1), ("2024-04-01", 2), ("2024-05-01", 3)]
    c.delete(f"{URL}/ivt/{late['id']}")
    assert numbers() == [("2024-03-01", 1), ("2024-05-01", 2)]
    assert c.post(f"{URL}/ivt/{late['id']}/restore").status_code == 200
    assert len(numbers()) == 3
    for i in c.get(f"{URL}/ivt").get_json():
        c.delete(f"{URL}/ivt/{i['id']}")


def test_injection_validation_and_access(app):
    c = _authed(app, "medecin_a")
    assert c.post(f"{URL}/ivt", json={"oeil": "XX"}).status_code == 400
    assert c.post(f"{URL}/ivt", json={"oeil": "OD", "date": "hier"}).status_code == 400
    other = _authed(app, "medecin_b")
    assert other.get(f"{URL}/ivt").status_code == 403
    assert other.post(f"{URL}/ivt", json={"oeil": "OD"}).status_code == 403


# ─── Schema ──────────────────────────────────────────────────────────────────

def _columns(con, table):
    return {r[1] for r in con.execute(f"PRAGMA table_info({table})")}


def test_profile_works_on_a_fresh_database(app, db_path):
    con = sqlite3.connect(db_path)
    assert "theme" in _columns(con, "users") and {"oeil", "mime"} <= _columns(con, "documents")
    con.close()
    assert _authed(app, "medecin_a").get("/api/settings/profile").status_code == 200


def test_existing_database_gets_the_new_columns(app, tmp_path):
    from database import migrations
    con = sqlite3.connect(tmp_path / "old.db")
    con.row_factory = sqlite3.Row
    migrations._create_tables(con)
    con.executescript("ALTER TABLE users DROP COLUMN theme; ALTER TABLE documents DROP COLUMN oeil; ALTER TABLE documents DROP COLUMN mime;")
    con.execute("INSERT INTO documents (id, patient_id) VALUES ('D1', 'P1')")
    con.commit()
    with app.app_context():
        migrations._migrate(con)
        migrations._migrate(con)  # idempotent
    assert "theme" in _columns(con, "users")
    assert con.execute("SELECT oeil FROM documents WHERE id='D1'").fetchone()[0] == ""
    con.close()
