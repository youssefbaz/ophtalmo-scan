"""The assistant: live models, room for the answer, conversation memory, no patient name sent."""
import pytest
import llm


class _Resp:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


@pytest.fixture
def med(app_and_db):
    c = app_and_db[0].test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "XMLHttpRequest"
    assert c.post("/login", json={"username": "medecin_a", "password": "SecurePass@2025!"}).status_code == 200
    return c


@pytest.fixture
def groq(monkeypatch):
    sent, reply = [], {"content": "Oui.", "finish": "stop"}
    for k in ("GEMINI_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.setattr(llm, k, "")
    monkeypatch.setattr(llm, "GROQ_API_KEY", "test")

    def post(url, **kw):
        sent.append(kw["json"])
        return _Resp({"choices": [{"message": {"content": reply["content"]}, "finish_reason": reply["finish"]}]})
    monkeypatch.setattr(llm.http_requests, "post", post)
    return sent, reply


def test_no_retired_model():
    used = [llm.GROQ_MODEL, *llm.GEMINI_FALLBACK_MODELS]
    assert not [m for m in used if m.startswith(("llama-3.3", "gemini-1.5", "gemini-2.0"))]


def test_follow_up_carries_the_conversation(med, groq):
    sent, _ = groq
    r = med.post("/api/ai/question", json={"question": "Et chez l'enfant ?", "history": [
        {"role": "assistant", "content": "orpheline"}, {"role": "system", "content": "pirate"},
        {"role": "user", "content": "Seuil du tonus ?"}, {"role": "assistant", "content": "21 mmHg."}]})
    assert r.get_json()["answer"] == "Oui."
    msgs = sent[0]["messages"]
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "user"]
    assert msgs[1]["content"] == "Seuil du tonus ?" and msgs[-1]["content"] == "Et chez l'enfant ?"
    assert sent[0]["max_completion_tokens"] >= 1500 + llm.REASONING_ROOM


def test_malformed_history_is_ignored(med, groq):
    for h in ("x", 3, [None, 4, {"role": "user"}, {"role": "user", "content": 5}], {"a": 1}):
        assert med.post("/api/ai/question", json={"question": "Bonjour", "history": h}).status_code == 200


def test_cut_answer_says_so_and_empty_one_is_an_error(med, groq):
    _, reply = groq
    reply.update(content="Début", finish="length")
    assert "coupée" in med.post("/api/ai/question", json={"question": "a"}).get_json()["answer"]
    reply.update(content="", finish="length")
    assert med.post("/api/ai/question", json={"question": "a"}).status_code == 503


def test_patient_name_is_removed_from_history_too(med, groq, app_and_db, monkeypatch):
    import routes.ai as ai
    from security_utils import decrypt_patient
    import sqlite3
    con = sqlite3.connect(app_and_db[1]); con.row_factory = sqlite3.Row
    row = dict(con.execute("SELECT * FROM patients WHERE id='P_A001'").fetchone()); con.close()
    with app_and_db[0].app_context():
        nom = decrypt_patient(row)["nom"]
    monkeypatch.setattr(ai, "_has_ai_consent", lambda *a: True)
    r = med.post("/api/ai/question", json={"question": f"{nom} va bien ?", "context": f"Mme {nom}, 60 ans", "patient_id": "P_A001",
                                           "history": [{"role": "user", "content": f"Résume {nom}"}]})
    assert r.status_code == 200
    assert nom.lower() not in str(groq[0][0]["messages"][1:]).lower()


def test_gemini_gets_history_and_skips_thoughts(monkeypatch):
    sent = []
    monkeypatch.setattr(llm.http_requests, "post", lambda url, **kw: sent.append(kw["json"]) or _Resp({"candidates": [
        {"content": {"parts": [{"text": "je pense", "thought": True}, {"text": "Réponse"}]}, "finishReason": "STOP"}]}))
    out = llm._call_gemini_model("gemini-3.8-flash", "q2", "sys", 100, None,
                                 [{"role": "user", "content": "q1"}, {"role": "assistant", "content": "r1"}])
    assert out == "Réponse" and [c["role"] for c in sent[0]["contents"]] == ["user", "model", "user"]
