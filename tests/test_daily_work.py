"""Daily work screens: waiting-room times, work lists, statistics, AI status."""
import datetime

import pytest

PW = "SecurePass@2025!"


def _login(app, user):
    application, _ = app
    c = application.test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    r = c.post("/login", json={"username": user, "password": PW})
    assert r.status_code == 200, r.get_data(as_text=True)
    return c


@pytest.fixture
def med(app_and_db):
    return _login(app_and_db, "medecin_a")


@pytest.fixture
def other(app_and_db):
    return _login(app_and_db, "medecin_b")


_n = iter(range(1, 60))


def _rdv(c, **kw):
    body = {"patient_id": "P_A001", "date": "2031-03-%02d" % (next(_n) % 28 + 1), "heure": "09:%02d" % next(_n), "type": "Contrôle", **kw}
    r = c.post("/api/rdv", json=body)
    assert r.status_code == 200, r.get_json()
    return r.get_json()["rdv"]


def _get(c, rid):
    return next(r for r in c.get("/api/rdv").get_json() if r["id"] == rid)


class TestWaitingRoom:
    def test_each_step_stores_its_time(self, med):
        rid = _rdv(med)["id"]
        assert _get(med, rid)["arrive_at"] == ""
        med.put(f"/api/rdv/{rid}", json={"statut": "arrivé"})
        first = _get(med, rid)
        datetime.datetime.strptime(first["arrive_at"], "%H:%M")
        assert first["debut_at"] == "" and first["fin_at"] == ""
        med.put(f"/api/rdv/{rid}", json={"statut": "en_cours"})
        med.put(f"/api/rdv/{rid}", json={"statut": "terminé"})
        r = _get(med, rid)
        assert r["arrive_at"] == first["arrive_at"] and r["debut_at"] and r["fin_at"]

    def test_going_back_clears_later_times(self, med):
        rid = _rdv(med)["id"]
        for s in ("arrivé", "en_cours", "arrivé"):
            med.put(f"/api/rdv/{rid}", json={"statut": s})
        r = _get(med, rid)
        assert r["arrive_at"] and r["debut_at"] == ""
        med.put(f"/api/rdv/{rid}", json={"statut": "confirmé"})
        assert _get(med, rid)["arrive_at"] == ""

    def test_other_edits_keep_times(self, med):
        rid = _rdv(med)["id"]
        med.put(f"/api/rdv/{rid}", json={"statut": "arrivé"})
        t = _get(med, rid)["arrive_at"]
        med.put(f"/api/rdv/{rid}", json={"notes": "fauteuil roulant"})
        r = _get(med, rid)
        assert r["arrive_at"] == t and r["notes"] == "fauteuil roulant"

    def test_unknown_status_refused(self, med):
        rid = _rdv(med)["id"]
        assert med.put(f"/api/rdv/{rid}", json={"statut": "<b>"}).status_code == 400
        assert med.post(f"/api/rdv/{rid}/valider", json={"statut": "x"}).status_code == 400

    def test_other_doctor_cannot_check_in(self, med, other):
        rid = _rdv(med)["id"]
        assert other.put(f"/api/rdv/{rid}", json={"statut": "arrivé"}).status_code == 403


class TestRdvEdits:
    def test_urgent_can_be_changed(self, med):
        rid = _rdv(med)["id"]
        med.put(f"/api/rdv/{rid}", json={"urgent": 1})
        assert _get(med, rid)["urgent"] is True
        med.put(f"/api/rdv/{rid}", json={"notes": "x"})
        assert _get(med, rid)["urgent"] is True

    def test_conflict_message_is_readable(self, med):
        a = _rdv(med, date="2032-05-04", heure="10:00")
        assert a["id"]
        r = med.post("/api/rdv", json={"patient_id": "P_A001", "date": "2032-05-04", "heure": "10:00", "type": "x"})
        assert r.status_code == 409 and r.get_json()["conflict"] is True
        assert "04/05/2032 à 10:00" in r.get_json()["error"]

    def test_refusal_is_not_announced_as_confirmation(self, med):
        rid = _rdv(med, date="2032-06-07", heure="11:15")["id"]
        med.post(f"/api/rdv/{rid}/valider", json={"statut": "annulé"})
        msgs = [n["message"] for n in med.get("/api/notifications").get_json() if "07/06/2032" in n["message"]]
        assert msgs and all("annulé" in m and "confirmé" not in m for m in msgs)


class TestWorkLists:
    def test_all_questions_in_one_call(self, med, other):
        r = med.post("/api/patients/P_A001/questions", json={"question": "Puis-je conduire ?"})
        qid = r.get_json()["question"]["id"]
        mine = med.get("/api/questions").get_json()
        q = next(x for x in mine if x["id"] == qid)
        assert q["question"] == "Puis-je conduire ?" and q["patient_id"] == "P_A001"
        assert q["has_question_audio"] is False and "question_audio_path" not in q
        assert not any(x["id"] == qid for x in other.get("/api/questions").get_json())
        med.post(f"/api/patients/P_A001/questions/{qid}/repondre", json={"reponse": "Oui"})
        med.delete(f"/api/patients/P_A001/questions/{qid}")
        assert not any(x["id"] == qid for x in med.get("/api/questions").get_json())
        assert any(x["id"] == qid for x in med.get("/api/questions?archived=1").get_json())

    def test_lists_need_a_doctor(self, app_and_db):
        c = app_and_db[0].test_client()
        for url in ("/api/questions", "/api/agenda/documents-a-valider"):
            assert c.get(url).status_code in (401, 403)

    def test_documents_to_validate(self, app_and_db, med, other):
        import sqlite3
        con = sqlite3.connect(app_and_db[1])
        con.execute("INSERT INTO documents (id,patient_id,type,date,uploaded_by,valide,source,medecin_id) "
                    "VALUES ('D_TODO','P_A001','OCT','2026-01-02','patient',0,'document','')")
        con.commit(); con.close()
        ids = lambda c: [d["id"] for d in c.get("/api/agenda/documents-a-valider").get_json()]
        assert "D_TODO" in ids(med) and "D_TODO" not in ids(other)
        med.post("/api/patients/P_A001/documents/D_TODO/validate", json={})
        assert "D_TODO" not in ids(med)


class TestStatsAndAi:
    def test_diagnostics_are_decrypted_and_grouped(self, med):
        for d in ("2026-01-05", "2026-02-05"):
            med.post("/api/patients/P_A001/historique", json={"date": d, "motif": "Motif groupé", "diagnostic": "Diag groupé"})
        s = med.get("/api/stats").get_json()
        assert {"label": "Diag groupé", "count": 2} in s["top_diagnostics"]
        assert {"label": "Motif groupé", "count": 2} in s["top_motifs"]

    def test_deleted_and_far_appointments_are_not_counted(self, med):
        before = med.get("/api/stats").get_json()
        rid = _rdv(med, date="2033-01-03", heure="08:00")["id"]
        mid = med.get("/api/stats").get_json()
        assert mid["total_rdv"] == before["total_rdv"] + 1 and mid["rdv_month"] == before["rdv_month"]
        med.delete(f"/api/rdv/{rid}")
        assert med.get("/api/stats").get_json()["total_rdv"] == before["total_rdv"]

    def test_ai_not_configured_is_a_clear_answer(self, med, monkeypatch):
        import llm
        for k in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"):
            monkeypatch.setattr(llm, k, "")
        assert med.get("/api/ai/status").get_json()["configured"] is False
        r = med.post("/api/ai/question", json={"question": "Bonjour"})
        assert r.status_code == 503 and r.get_json()["not_configured"] is True

    def test_ai_status_hides_other_doctors_patients(self, other):
        assert other.get("/api/ai/status?patient_id=P_A001").status_code == 403


class TestRoundTwo:
    """Privacy of the AI draft, honest emails, post-op dates."""

    def _consent(self, app_and_db, on):
        import sqlite3
        con = sqlite3.connect(app_and_db[1])
        # A far date wins over other tests' consents; removed after use so that none is affected.
        con.execute("DELETE FROM patient_consents WHERE created_at='2099-01-01'")
        if on:
            con.execute("INSERT INTO patient_consents (patient_id,user_id,consent_type,granted,granted_at,created_at) "
                        "VALUES ('P_A001','MED_A','ai_analysis',1,'2099-01-01','2099-01-01')")
        con.commit(); con.close()

    def test_draft_uses_live_visits_no_name_and_stays_with_the_doctor(self, app_and_db, med, monkeypatch):
        import routes.questions as rq
        sent = []
        monkeypatch.setattr(rq, "call_llm", lambda prompt, *a, **k: sent.append(prompt) or "BROUILLON SECRET")
        me = med.get("/api/patients/P_A001").get_json()
        assert me["nom"]
        h = med.post("/api/patients/P_A001/historique", json={"date": "2030-12-30", "motif": "x", "diagnostic": "SAISI PAR ERREUR", "tension_od": "55"}).get_json()
        hid = h.get("id") or h["consultation"]["id"]
        assert med.delete(f"/api/patients/P_A001/historique/{hid}").status_code == 200
        self._consent(app_and_db, True)
        try:
            pat = _login(app_and_db, "patient_a")
            r = pat.post("/api/patients/P_A001/questions", json={"question": f"C'est {me['prenom']} {me['nom']}, puis-je nager ?"})
        finally:
            self._consent(app_and_db, False)
        q = r.get_json()["question"]
        assert sent and "SAISI PAR ERREUR" not in sent[0] and "55" not in sent[0]
        body = sent[0].split("Contexte")[0]
        assert me["nom"] not in body and me["prenom"] not in body and "puis-je nager" in body
        assert "BROUILLON" not in r.get_data(as_text=True)
        assert "BROUILLON" not in pat.get("/api/patients/P_A001/questions").get_data(as_text=True)
        assert any(x["id"] == q["id"] and x["reponse_ia"] == "BROUILLON SECRET" for x in med.get("/api/questions").get_json())
        # An empty answer must not send the unread draft.
        assert med.post(f"/api/patients/P_A001/questions/{q['id']}/repondre", json={"reponse": ""}).status_code == 400

    def test_redaction_keeps_other_words(self):
        from routes.ai import redact_patient
        p = {"nom": "de La Rochefoucauld-Montbéliard", "prenom": "Marie-Antoinette", "email": "m@x.fr", "telephone": ""}
        t = redact_patient("Marie-Antoinette de La Rochefoucauld-Montbéliard (m@x.fr), sœur de Marie, DMLA maculaire", p)
        assert "Rochefoucauld" not in t and "Marie" not in t and "m@x.fr" not in t and "DMLA maculaire" in t
        assert redact_patient("Vision floue", {"nom": "", "prenom": None}) == "Vision floue"

    def test_patient_does_not_get_the_doctors_note(self, app_and_db, med):
        rid = _rdv(med, notes="Suspicion de tumeur")["id"]
        assert _get(med, rid)["notes"] == "Suspicion de tumeur"
        pat = _login(app_and_db, "patient_a")
        r = pat.get("/api/rdv")
        assert any(x["id"] == rid for x in r.get_json()) and "tumeur" not in r.get_data(as_text=True)

    def test_email_is_announced_only_when_sent(self, med, monkeypatch):
        import email_notif
        monkeypatch.setattr("routes.rdv.decrypt_patient", lambda p: {**p, "prenom": "A", "nom": "B", "email": "a@b.fr"})
        rid = _rdv(med)["id"]
        monkeypatch.setattr(email_notif, "_smtp_available", lambda: False)
        r = med.post(f"/api/rdv/{rid}/notify-change", json={})
        assert r.status_code == 503 and not r.get_json().get("ok")
        assert med.post(f"/api/rdv/{rid}/valider", json={"statut": "confirmé"}).get_json()["email"] == "non_configure"
        monkeypatch.setattr(email_notif, "_smtp_available", lambda: True)
        monkeypatch.setattr(email_notif, "send_email", lambda *a: False)
        assert med.post(f"/api/rdv/{rid}/notify-change", json={}).status_code == 502
        monkeypatch.setattr(email_notif, "send_email", lambda *a: True)
        assert med.post(f"/api/rdv/{rid}/notify-change", json={"old_date": "2026-01-02", "old_heure": "09:00"}).get_json()["ok"]

    def test_confirming_twice_notifies_once(self, med):
        rid = _rdv(med, date="2032-08-09", heure="16:05")["id"]
        for _ in range(2):
            assert med.post(f"/api/rdv/{rid}/valider", json={"statut": "confirmé"}).status_code == 200
        assert len([n for n in med.get("/api/notifications").get_json() if "09/08/2032 à 16:05" in n["message"]]) == 1

    def test_operation_date_moves_open_steps_only_and_undo_keeps_done(self, med):
        url = "/api/patients/P_A001"
        steps = lambda: {s["etape"]: s for s in med.get(f"{url}/suivi").get_json()}
        try:
            med.post(f"{url}/chirurgie", json={"date_chirurgie": "2031-01-10", "type_chirurgie": "Cataracte", "add_to_agenda": True})
            s = steps()
            done = s["Jour 2"]
            med.put(f"{url}/suivi/{done['id']}", json={"statut": "fait", "date_reelle": "2031-01-12"})
            # Deleting then restoring the appointment must not reopen a finished check.
            med.delete(f"/api/rdv/{done['rdv_id']}"); med.post(f"/api/rdv/{done['rdv_id']}/restore")
            assert steps()["Jour 2"]["statut"] == "fait"
            r = med.post(f"{url}/chirurgie", json={"date_chirurgie": "2031-02-10", "type_chirurgie": "Cataracte", "add_to_agenda": False}).get_json()
            s = steps()
            assert r["suivi_moved"] == len(s) - 1 and r["suivi_created"] == 0
            assert s["Jour 2"]["date_prevue"] == "2031-01-12" and s["Jour 7"]["date_prevue"] == "2031-02-17"
            assert _get(med, s["Jour 7"]["rdv_id"])["date"] == "2031-02-17"
        finally:
            med.delete(f"{url}/chirurgie")
