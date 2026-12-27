from flask import Blueprint, request, jsonify
from database import get_db, current_user, medecin_can_access_patient
import re
import llm
from llm import call_llm, LLMUnavailableError, SYSTEM_OPHTHALMO
from extensions import limiter
from security_utils import decrypt_patient

bp = Blueprint('ai', __name__)

_LLM_MAX_INPUT = 2000  # max chars for any user-supplied free-text before LLM


def _sanitize_llm(text: str, max_len: int = _LLM_MAX_INPUT) -> str:
    """Strip prompt-injection markers and cap length for LLM inputs."""
    if not text:
        return ''
    cleaned = (str(text)
               .replace('```', '')
               .replace('<|', '')
               .replace('|>', '')
               .replace('[INST]', '')
               .replace('[/INST]', '')
               .replace('###', ''))
    return cleaned[:max_len]


def redact_patient(text: str, patient: dict) -> str:
    """Replace the patient's names, email and phone in a text that leaves for the AI provider."""
    names = [patient.get('email'), patient.get('telephone'), patient.get('nom'), patient.get('prenom')]
    names += [w for n in (patient.get('nom'), patient.get('prenom')) for w in re.split(r'[\s-]+', n or '') if len(w) > 3]
    for n in sorted({(n or '').strip() for n in names}, key=len, reverse=True):
        if len(n) > 1:
            text = re.sub(rf'(?<!\w){re.escape(n)}(?!\w)', '[patient]', text, flags=re.I)
    return text


def _has_ai_consent(db, patient_id: str) -> bool:
    row = db.execute(
        "SELECT granted FROM patient_consents "
        "WHERE patient_id=? AND consent_type='ai_analysis' "
        "ORDER BY created_at DESC LIMIT 1",
        (patient_id,)
    ).fetchone()
    return bool(row and row['granted'])


def _ai_configured() -> bool:
    return any((llm.GROQ_API_KEY, llm.GEMINI_API_KEY, llm.OPENROUTER_API_KEY))


@bp.route('/api/ai/status', methods=['GET'])
def ai_status():
    """Is an AI key set on this server? With ?patient_id=, also: did that patient agree?"""
    u = current_user()
    if not u:
        return jsonify({"error": "Non connecté"}), 401
    out = {"configured": _ai_configured()}
    pid = (request.args.get('patient_id') or '').strip()
    if pid and u['role'] == 'medecin':
        db = get_db()
        if not medecin_can_access_patient(db, u['id'], pid):
            return jsonify({"error": "Accès refusé"}), 403
        out["consent"] = _has_ai_consent(db, pid)
    return jsonify(out)


@bp.route('/api/ai/question', methods=['POST'])
@limiter.limit("40 per hour; 5 per minute")
def ai_question():
    u = current_user()
    if not u:
        return jsonify({}), 401
    data       = request.json or {}
    question   = _sanitize_llm(data.get('question', ''))
    context    = (data.get('context') or '').strip()
    patient_id = (data.get('patient_id') or '').strip()

    # Patients always scope the request to themselves — never let a patient
    # interrogate another patient's consent by passing a different id.
    if u['role'] == 'patient':
        patient_id = u.get('patient_id', '')

    # If any patient-scoped context is being sent to the third-party LLM,
    # require a patient_id and verify AI consent for that patient.
    if context or patient_id:
        if not patient_id:
            return jsonify({
                "error": "patient_id requis lorsqu'un contexte patient est fourni.",
                "consent_required": True,
            }), 400
        db = get_db()
        if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], patient_id):
            return jsonify({"error": "Accès refusé"}), 403
        if not _has_ai_consent(db, patient_id):
            return jsonify({
                "error": "Consentement IA requis pour ce patient avant d'envoyer des données cliniques à l'IA.",
                "consent_required": True,
            }), 403
        row = db.execute("SELECT nom, prenom, email, telephone FROM patients WHERE id=?", (patient_id,)).fetchone()
        prompt = redact_patient(f"{question}\n\nContexte patient : {_sanitize_llm(context, max_len=500)}",
                                decrypt_patient(dict(row)) if row else {})
    else:
        prompt = question

    try:
        answer = call_llm(prompt, SYSTEM_OPHTHALMO, max_tokens=800)
    except LLMUnavailableError as exc:
        if not _ai_configured():
            return jsonify({"error": "L'assistant n'est pas encore activé sur ce serveur.", "not_configured": True}), 503
        return jsonify({"error": "Le service d'IA ne répond pas. Réessayez dans quelques minutes."
                        if exc.temporary else "Le service d'IA a refusé la demande. Prévenez votre administrateur."}), 503
    return jsonify({"answer": answer})


@bp.route('/api/ai/analyze-image', methods=['POST'])
@limiter.limit("20 per hour; 3 per minute")
def ai_analyze():
    """Disabled — clinical images are not sent to the LLM. Only documents
    (PDFs, reports) can be analyzed, via /api/patients/<pid>/documents/<doc_id>/analyze."""
    return jsonify({
        "error": "L'analyse IA des images cliniques est désactivée. Seuls les documents (PDF) peuvent être analysés."
    }), 400
