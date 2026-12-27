import uuid, datetime, json, logging, threading, base64, io, os
from flask import Blueprint, Response, request, jsonify, current_app
from database import get_db, current_user, add_notif, require_role, audit_read, log_audit, medecin_can_access_patient
from llm import call_llm, LLMUnavailableError, SYSTEM_OPHTHALMO, SYSTEM_IMAGE_ANALYSIS
from security_utils import decrypt_patient, encrypt_field, decrypt_field, decrypt_clinical, sanitize
from routes.patients_helpers import DOC_COLS, HIST_ORDER, _doc_dict, doc_for
from extensions import limiter

logger = logging.getLogger(__name__)

bp = Blueprint('documents', __name__)

_EYES = ('', 'OD', 'OG', 'ODG')


def _check_eye(value):
    """Return (oeil, error)."""
    eye = str(value or '').strip().upper()
    return (eye, None) if eye in _EYES else (None, "Œil invalide (OD, OG, ODG ou vide).")


def _check_exam_date(value):
    """Return (date, error). A real calendar date, not in the future; one day of slack for time zones."""
    try:
        d = datetime.datetime.strptime(str(value).strip(), "%Y-%m-%d").date()
    except ValueError:
        return None, "Date d'examen invalide (AAAA-MM-JJ attendu)."
    if d.year < 1900 or d > datetime.date.today() + datetime.timedelta(days=1):
        return None, "La date d'examen ne peut pas être dans le futur."
    return d.isoformat(), None


def _upload_limit():
    """One exam is often four pictures or more: a doctor needs more room than a patient."""
    u = current_user()
    return "300 per hour; 40 per minute" if u and u['role'] == 'medecin' else "30 per hour; 5 per minute"

# Directory for encrypted image files — keeps images out of SQLite
_DOCS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'uploads', 'documents')


def _save_image_file(doc_id: str, image_b64: str) -> str:
    """Fernet-encrypt image_b64 and save to disk. Returns the absolute file path."""
    os.makedirs(_DOCS_DIR, exist_ok=True)
    path = os.path.join(_DOCS_DIR, f"{doc_id}.enc")
    encrypted = encrypt_field(image_b64)
    with open(path, 'w', encoding='ascii') as f:
        f.write(encrypted)
    return path


def _load_image_b64(doc: dict) -> str:
    """Return the image as a base64 string, reading from file when available.

    Backward-compatible: falls back to the legacy image_b64 DB column so
    documents uploaded before this change continue to work.
    """
    image_path = (doc.get('image_path') or '').strip()
    if image_path and os.path.exists(image_path):
        try:
            with open(image_path, 'r', encoding='ascii') as f:
                return decrypt_field(f.read().strip())
        except Exception as e:
            logger.warning("Failed to load image from %s: %s", image_path, e)
    return doc.get('image_b64') or ''


# (magic_bytes, mime, offset). DICOM has a 128-byte preamble before its "DICM" tag.
_ALLOWED_UPLOAD_MAGIC: list[tuple[bytes, str, int]] = [
    (b'\xff\xd8\xff',      'image/jpeg',       0),
    (b'\x89PNG\r\n\x1a\n', 'image/png',        0),
    (b'GIF87a',            'image/gif',        0),
    (b'GIF89a',            'image/gif',        0),
    (b'%PDF-',             'application/pdf',  0),
    (b'RIFF',              'image/webp',       0),   # WebP starts with RIFF....WEBP
    (b'DICM',              'application/dicom', 128),
]


def _detect_mime_bytes(raw: bytes) -> str | None:
    """Return the detected MIME type from the leading bytes of a file."""
    for magic, mime, off in _ALLOWED_UPLOAD_MAGIC:
        if raw[off:off + len(magic)] == magic:
            if mime == 'image/webp' and raw[8:12] != b'WEBP':
                continue
            return mime
    return None


def _detect_upload_mime(image_b64: str) -> str | None:
    """Return the detected MIME type, or None if the payload isn't an allowed type."""
    if not image_b64:
        return None
    try:
        # 256 base64 chars ≈ 192 raw bytes — enough for the DICOM preamble + tag.
        raw = base64.b64decode(image_b64[:256])
        return _detect_mime_bytes(raw)
    except Exception:
        return None


def _validate_image_mime(image_b64: str) -> bool:
    """Backward-compat wrapper — True when the payload is an accepted upload."""
    if not image_b64:
        return True
    return _detect_upload_mime(image_b64) is not None


def _compress_image(image_b64: str, max_dim: int = 1600, quality: int = 78) -> str:
    """Resize and JPEG-compress a base64 image to reduce database storage.

    Falls back to the original if compression fails or produces a larger result.
    """
    if not image_b64:
        return image_b64
    try:
        from PIL import Image
        raw = base64.b64decode(image_b64)
        img = Image.open(io.BytesIO(raw))
        # Flatten transparency to white background for JPEG
        if img.mode in ('RGBA', 'P', 'LA'):
            bg = Image.new('RGB', img.size, (255, 255, 255))
            src = img.convert('RGBA') if img.mode == 'P' else img
            mask = src.split()[3] if src.mode in ('RGBA', 'LA') else None
            bg.paste(src.convert('RGB'), mask=mask)
            img = bg
        elif img.mode != 'RGB':
            img = img.convert('RGB')
        # Resize only when necessary (maintain aspect ratio)
        if img.width > max_dim or img.height > max_dim:
            img.thumbnail((max_dim, max_dim), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format='JPEG', quality=quality, optimize=True)
        compressed = base64.b64encode(buf.getvalue()).decode('ascii')
        # Only keep the compressed version when it's actually smaller
        return compressed if len(compressed) < len(image_b64) else image_b64
    except Exception as e:
        logger.warning(f"Image compression failed: {e}")
        return image_b64


# Retry config for background LLM analysis — exponential backoff for transient errors.
# Total worst case: 0 + 2 + 6 = 8s of sleep before giving up on a temporary failure.
_ANALYSIS_MAX_ATTEMPTS = 3
_ANALYSIS_BACKOFF_BASE = 2.0


def _analyze_in_background(app, doc_id: str, prompt: str, image_b64):
    """Run the LLM analysis in a background thread and persist the result.

    Retries up to _ANALYSIS_MAX_ATTEMPTS on temporary errors with exponential
    backoff. Permanent errors (invalid API key, etc.) fail fast. This replaces
    the previous 'doctor has to click retry by hand' flow for transient glitches.
    """
    import time as _time
    with app.app_context():
        from database import get_db as _get_db
        db = _get_db()

        last_err: Exception | None = None
        for attempt in range(1, _ANALYSIS_MAX_ATTEMPTS + 1):
            try:
                analysis = call_llm(prompt, SYSTEM_IMAGE_ANALYSIS if image_b64 else SYSTEM_OPHTHALMO,
                                    image_b64=image_b64, max_tokens=1200)
                db.execute(
                    "UPDATE documents SET analyse_ia=?, analysis_status='done' WHERE id=?",
                    (analysis, doc_id)
                )
                db.commit()
                logger.info("Background analysis done for document %s (attempt %d)", doc_id, attempt)
                return
            except LLMUnavailableError as e:
                last_err = e
                if not e.temporary:
                    # Permanent failure — no point retrying.
                    logger.error("Background LLM analysis permanent failure for doc %s: %s", doc_id, e)
                    db.execute(
                        "UPDATE documents SET analysis_status=?, analyse_ia=? WHERE id=?",
                        ('failed_perm',
                         "Analyse échouée (vérifiez vos clés API).",
                         doc_id)
                    )
                    db.commit()
                    return
                logger.warning(
                    "Background LLM analysis temporary failure for doc %s (attempt %d/%d): %s",
                    doc_id, attempt, _ANALYSIS_MAX_ATTEMPTS, e
                )
                if attempt < _ANALYSIS_MAX_ATTEMPTS:
                    _time.sleep(_ANALYSIS_BACKOFF_BASE * (3 ** (attempt - 1)))
                    continue
            except Exception as e:
                last_err = e
                logger.warning(
                    "Background LLM analysis error for doc %s (attempt %d/%d): %s",
                    doc_id, attempt, _ANALYSIS_MAX_ATTEMPTS, e
                )
                if attempt < _ANALYSIS_MAX_ATTEMPTS:
                    _time.sleep(_ANALYSIS_BACKOFF_BASE * (3 ** (attempt - 1)))
                    continue

        # All attempts exhausted — persist a final failure state.
        logger.error("Background LLM analysis exhausted retries for doc %s: %s", doc_id, last_err)
        if isinstance(last_err, LLMUnavailableError):
            db.execute(
                "UPDATE documents SET analysis_status='failed_temp', analyse_ia=? WHERE id=?",
                ("Analyse échouée après plusieurs tentatives. Réessayez plus tard.", doc_id)
            )
        else:
            db.execute(
                "UPDATE documents SET analysis_status='failed' WHERE id=?", (doc_id,)
            )
        db.commit()


@bp.route('/api/patients/<pid>/upload', methods=['POST'])
@limiter.limit(_upload_limit)
def upload_document(pid):
    u = current_user()
    if not u:
        return jsonify({}), 401
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    _p = db.execute("SELECT * FROM patients WHERE id=?", (pid,)).fetchone()
    if not _p:
        return jsonify({"error": "Patient non trouvé"}), 404
    p = decrypt_patient(dict(_p))

    # Two upload paths: multipart (binary, no base64 inflation — used for big
    # OCT/DICOM scans) and legacy JSON+base64. Pick whichever the client sent.
    multipart = (request.content_type or '').startswith('multipart/')
    if multipart:
        data = request.form
        upload_file = request.files.get('file')
    else:
        data = request.json or {}
        upload_file = None

    doc_id     = "DOC" + str(uuid.uuid4())[:6].upper()
    doc_type   = sanitize(data.get('type') or 'Document', max_len=120)
    eye, err   = _check_eye(data.get('oeil'))
    if err:
        return jsonify({"error": err}), 400
    exam_date  = datetime.date.today().isoformat()
    if data.get('date'):
        exam_date, err = _check_exam_date(data.get('date'))
        if err:
            return jsonify({"error": err}), 400
    source     = 'imagerie' if u['role'] != 'patient' else 'document'
    target_mid = data.get('medecin_id', '') or ''  # doctor this upload is directed to

    # For doctor uploads, always set medecin_id to themselves
    if u['role'] == 'medecin':
        target_mid = u['id']

    # Validate before storing. For multipart we sniff raw bytes; for JSON we
    # decode base64 and sniff. Either way, only whitelisted formats pass.
    raw_image = ''  # base64 string we will hand to _save_image_file below
    raw_bytes: bytes | None = None
    mime: str | None = None
    if multipart and upload_file and upload_file.filename:
        head = upload_file.stream.read(256)
        mime = _detect_mime_bytes(head)
        if mime is None:
            return jsonify({"error": "Type de fichier non autorisé. Formats acceptés : JPEG, PNG, GIF, WebP, PDF, DICOM."}), 400
        rest = upload_file.stream.read()
        raw_bytes = head + rest
    elif not multipart:
        raw_image = data.get('image', '') or ''
        mime = _detect_upload_mime(raw_image) if raw_image else None
        if raw_image and mime is None:
            return jsonify({"error": "Type de fichier non autorisé. Formats acceptés : JPEG, PNG, GIF, WebP, PDF, DICOM."}), 400

    # Patients can always send a document, but only to a doctor actually linked
    # to them. If the supplied medecin_id is missing or doesn't belong to one of
    # the patient's doctors, silently fall back to the primary medecin or the
    # first linked doctor. This keeps the upload working while preventing a
    # crafted request from delivering a notification to an unrelated doctor.
    if u['role'] == 'patient':
        if not target_mid or not medecin_can_access_patient(db, target_mid, pid):
            fallback = db.execute(
                "SELECT medecin_id FROM patients WHERE id=?", (pid,)
            ).fetchone()
            target_mid = (fallback['medecin_id'] if fallback else '') or ''
            if not target_mid:
                linked = db.execute(
                    "SELECT medecin_id FROM patient_doctors WHERE patient_id=? LIMIT 1", (pid,)
                ).fetchone()
                target_mid = linked['medecin_id'] if linked else ''
        if not target_mid:
            return jsonify({
                "error": "Aucun médecin associé à votre compte. Prenez d'abord un rendez-vous pour pouvoir envoyer un document."
            }), 400

    # Save file to encrypted storage on disk. Storage format is base64 (legacy
    # — _load_image_b64 expects it) so multipart payloads get re-encoded here.
    # Compression only runs for raster images; PDFs and DICOMs are stored as-is.
    stored_image_path = ''
    stored_mime = ''
    if raw_bytes is not None:
        raw_image = base64.b64encode(raw_bytes).decode('ascii')
    if raw_image:
        compressible = mime in ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
        payload = _compress_image(raw_image) if compressible else raw_image
        try:
            stored_image_path = _save_image_file(doc_id, payload)
            stored_mime = _detect_upload_mime(payload) or ''  # compression may turn a PNG into a JPEG
        except Exception as _ie:
            logger.error("Upload file save failed for %s: %s", doc_id, _ie)
            return jsonify({"error": "Erreur lors de l'enregistrement du fichier"}), 500

    try:
        db.execute(
            "INSERT INTO documents (id,patient_id,type,date,description,uploaded_by,valide,image_b64,image_path,source,medecin_id,oeil,mime) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (doc_id, pid, doc_type,
             exam_date,
             data.get('description',''), u['role'],
             1 if u['role'] == 'medecin' else 0,
             '', stored_image_path, source, target_mid, eye, stored_mime)
        )
        db.commit()
    except Exception as _db_err:
        logger.exception("Document INSERT failed for patient=%s doc=%s: %s", pid, doc_id, _db_err)
        # Roll back the on-disk file so we don't leave orphans
        if stored_image_path and os.path.exists(stored_image_path):
            try: os.remove(stored_image_path)
            except Exception: pass
        return jsonify({"error": "Erreur base de données lors de l'enregistrement du document."}), 500

    if u['role'] == 'patient':
        add_notif(db, "document_uploaded",
                  f"{p['prenom']} {p['nom']} a uploadé : {doc_type}",
                  "patient", pid, {"doc_id": doc_id},
                  medecin_id=target_mid or None)

    return jsonify({"ok": True, "id": doc_id})


@bp.route('/api/patients/<pid>/documents', methods=['GET'])
def get_documents(pid):
    u = current_user()
    if not u:
        return jsonify([]), 401
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403

    where, params = "patient_id=? AND source='document' AND deleted=0", [pid]
    if u['role'] == 'medecin':
        # Documents explicitly directed to this doctor, plus legacy docs with no medecin_id
        where += " AND (medecin_id=? OR medecin_id='' OR medecin_id IS NULL)"
        params.append(u['id'])
    rows = db.execute(f"SELECT {DOC_COLS} FROM documents WHERE {where} ORDER BY date DESC", params).fetchall()
    return jsonify([doc_for(u, _doc_dict(r)) for r in rows])


@bp.route('/api/patients/<pid>/documents/deleted', methods=['GET'])
def get_deleted_documents(pid):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify([]), 403
    db = get_db()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify([]), 403
    rows = db.execute(
        f"SELECT {DOC_COLS} FROM documents WHERE patient_id=? AND deleted=1 ORDER BY deleted_at DESC", (pid,)
    ).fetchall()
    return jsonify([_doc_dict(r) for r in rows])


def _readable_document(pid, doc_id):
    """Access check shared by the JSON and the binary endpoints. Return (row, error_response)."""
    u = current_user()
    if not u:
        return None, (jsonify({}), 401)
    if u['role'] == 'patient' and u.get('patient_id') != pid:
        return None, (jsonify({"error": "Accès refusé"}), 403)
    db = get_db()
    if u['role'] == 'medecin' and not medecin_can_access_patient(db, u['id'], pid):
        return None, (jsonify({"error": "Accès refusé"}), 403)
    row = db.execute("SELECT * FROM documents WHERE id=? AND patient_id=?", (doc_id, pid)).fetchone()
    return (dict(row), None) if row else (None, (jsonify({}), 404))


@bp.route('/api/patients/<pid>/documents/<doc_id>', methods=['GET'])
def get_document(pid, doc_id):
    result, err = _readable_document(pid, doc_id)
    if err:
        return err
    # Load image from encrypted file when available (backward-compatible with legacy image_b64)
    result['image_b64'] = _load_image_b64(result)
    result['has_image'] = bool(result['image_b64'])
    result.pop('image_path', None)
    doc_for(current_user(), result)
    audit_read(get_db(), 'documents', doc_id, pid)
    get_db().commit()
    return jsonify(result)


@bp.route('/api/patients/<pid>/documents/<doc_id>/image', methods=['GET'])
@limiter.limit("600 per minute")
def get_document_image(pid, doc_id):
    """The file itself, for <img src>. A browser may keep its own copy but must ask
    again before every use (no-cache + ETag), so nothing is readable after logout and
    no shared cache stores it. Files never change once stored, so the id is the tag."""
    doc, err = _readable_document(pid, doc_id)
    if err:
        err[0].headers['Cache-Control'] = 'no-store'
        return err
    headers = {'Cache-Control': 'private, no-cache', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff'}
    if request.if_none_match.contains(doc_id):
        resp = Response(status=304, headers=headers)
        resp.set_etag(doc_id)
        return resp
    try:
        raw = base64.b64decode(_load_image_b64(doc))
    except Exception:
        raw = b''
    mime = _detect_mime_bytes(raw[:256])
    if not mime:
        return jsonify({"error": "Aucun fichier pour ce document"}), 404
    audit_read(get_db(), 'documents', doc_id, pid)
    get_db().commit()
    ext = {'image/jpeg': 'jpg', 'application/dicom': 'dcm'}.get(mime, mime.split('/')[1])
    disposition = 'attachment' if mime == 'application/dicom' or request.args.get('download') else 'inline'
    headers['Content-Disposition'] = f'{disposition}; filename="{doc_id}.{ext}"'
    resp = Response(raw, mimetype=mime, headers=headers)
    resp.set_etag(doc_id)
    return resp


@bp.route('/api/patients/<pid>/documents/<doc_id>', methods=['PUT'])
@require_role('medecin')
def update_document(pid, doc_id):
    """Correct the eye, exam date, type or description of a document (doctor only)."""
    doc, err = _readable_document(pid, doc_id)
    if err:
        return err
    data = request.json or {}
    eye, err = _check_eye(data.get('oeil', doc.get('oeil')))
    if err:
        return jsonify({"error": err}), 400
    exam_date = doc['date']
    if 'date' in data:
        exam_date, err = _check_exam_date(data['date'])
        if err:
            return jsonify({"error": err}), 400
    doc_type = sanitize(data.get('type') or doc['type'], max_len=120)
    description = sanitize(data.get('description', doc['description'] or ''), max_len=500)
    db = get_db()
    db.execute("UPDATE documents SET oeil=?, date=?, type=?, description=? WHERE id=? AND patient_id=?",
               (eye, exam_date, doc_type, description, doc_id, pid))
    log_audit(db, 'UPDATE', 'documents', doc_id, current_user()['id'], pid, f"oeil={eye} date={exam_date}")
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/patients/<pid>/documents/<doc_id>/analyze', methods=['POST'])
@limiter.limit("20 per hour")
def analyze_document(pid, doc_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    p_row = db.execute("SELECT * FROM patients WHERE id=?", (pid,)).fetchone()
    doc   = db.execute("SELECT * FROM documents WHERE id=? AND patient_id=?", (doc_id, pid)).fetchone()
    if not p_row or not doc:
        return jsonify({}), 404
    p = decrypt_patient(dict(p_row))

    # Check ai_analysis consent before proceeding
    consent_row = db.execute(
        "SELECT granted FROM patient_consents "
        "WHERE patient_id=? AND consent_type='ai_analysis' "
        "ORDER BY created_at DESC LIMIT 1",
        (pid,)
    ).fetchone()
    if not consent_row or not consent_row['granted']:
        return jsonify({
            "error": "Consentement IA requis. Veuillez enregistrer le consentement du patient pour l'analyse IA avant de continuer.",
            "consent_required": True
        }), 403

    # If already processing, return current status
    current_status = doc['analysis_status'] if 'analysis_status' in doc.keys() else ''
    if current_status == 'pending':
        return jsonify({"ok": True, "status": "pending", "message": "Analyse déjà en cours…"})

    def _safe_llm(val, max_len=200):
        """Strip prompt-injection markers from free-text fields before inserting into LLM prompt."""
        if val is None:
            return ''
        return (str(val)
                .replace('```', '')
                .replace('<|', '')
                .replace('|>', '')
                .replace('[INST]', '')
                .replace('[/INST]', '')
                .replace('###', ''))[:max_len]

    antecedents = json.loads(p.get('antecedents') or '[]')
    age = datetime.datetime.now().year - int(p['ddn'][:4]) if (p.get('ddn') and p['ddn'][:4].isdigit()) else 0
    safe_antecedents = ', '.join(_safe_llm(a, 80) for a in antecedents) or 'aucun renseigné'
    context = (f"Patient de {age} ans. "
               f"Antécédents : {safe_antecedents}")
    uploader = "le patient" if doc['uploaded_by'] == 'patient' else "le médecin"

    safe_type = _safe_llm(doc['type'])

    # Only documents (PDFs and non-image attachments) are analyzed. Clinical
    # images (fundus, OCT, DICOM, etc.) are intentionally excluded — the doctor
    # interprets those directly. Vision LLMs also can't read PDF bytes, so the
    # analysis is always contextual/text-only.
    raw_b64 = _load_image_b64(dict(doc)) or ''
    if raw_b64 and _detect_upload_mime(raw_b64) != 'application/pdf':
        return jsonify({
            "error": "L'analyse IA est réservée aux documents. Les images cliniques doivent être interprétées par le médecin."
        }), 400

    system_prompt = SYSTEM_OPHTHALMO
    image_b64 = None  # never feed images to the LLM
    doc_description = _safe_llm(doc.get('description') if hasattr(doc, 'get') else '', max_len=300) \
        or _safe_llm(dict(doc).get('description', ''), max_len=300)
    prompt = (
        f"{uploader.capitalize()} a uploadé un document de type '{safe_type}'.\n"
        f"Description : {doc_description or 'aucune'}\n\n"
        f"[CONTEXTE PATIENT]\n{context}\n\n"
        f"Donne au médecin : (1) les points de vigilance clinique pour ce type de document, "
        f"(2) les questions à poser au patient, (3) les examens complémentaires à prévoir, "
        f"(4) les signes d'alerte nécessitant une prise en charge urgente."
    )

    # Mark as pending and fire background thread — return immediately
    db.execute("UPDATE documents SET analysis_status='pending' WHERE id=?", (doc_id,))
    db.commit()

    app_ref = current_app._get_current_object()
    threading.Thread(
        target=_analyze_in_background,
        args=(app_ref, doc_id, prompt, image_b64),
        daemon=True
    ).start()

    return jsonify({"ok": True, "status": "pending",
                    "message": "Analyse IA lancée — vérifiez le résultat dans quelques secondes."})


@bp.route('/api/patients/<pid>/documents/<doc_id>/validate', methods=['POST'])
def validate_document(pid, doc_id):
    """Mark a patient-uploaded document as reviewed/validated by the doctor."""
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    if not db.execute("SELECT id FROM documents WHERE id=? AND patient_id=?", (doc_id, pid)).fetchone():
        return jsonify({"error": "Non trouvé"}), 404
    db.execute("UPDATE documents SET valide=1 WHERE id=?", (doc_id,))
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/patients/<pid>/documents/<doc_id>', methods=['DELETE'])
def delete_document(pid, doc_id):
    """Soft-delete: marks as deleted, keeps image_b64 in storage."""
    u = current_user()
    if not u:
        return jsonify({"error": "Non connecté"}), 401
    db = get_db()
    row = db.execute("SELECT * FROM documents WHERE id=? AND patient_id=?", (doc_id, pid)).fetchone()
    if not row:
        return jsonify({"error": "Non trouvé"}), 404
    # Patients can only delete documents they uploaded themselves
    if u['role'] == 'patient':
        if u.get('patient_id') != pid or row['uploaded_by'] != 'patient':
            return jsonify({"error": "Accès refusé"}), 403
    elif u['role'] == 'medecin':
        if not medecin_can_access_patient(db, u['id'], pid):
            return jsonify({"error": "Accès refusé"}), 403
    else:
        return jsonify({"error": "Accès refusé"}), 403
    db.execute(
        "UPDATE documents SET deleted=1, deleted_at=? WHERE id=?",
        (datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), doc_id)
    )
    db.commit()
    return jsonify({"ok": True})


@bp.route('/api/patients/<pid>/documents/<doc_id>/restore', methods=['POST'])
def restore_document(pid, doc_id):
    u = current_user()
    if not u or u['role'] != 'medecin':
        return jsonify({"error": "Accès refusé"}), 403
    db = get_db()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    db.execute(
        "UPDATE documents SET deleted=0, deleted_at='' WHERE id=? AND patient_id=?",
        (doc_id, pid)
    )
    db.commit()
    return jsonify({"ok": True})


# ─── AI CONSULTATION SUMMARY ──────────────────────────────────────────────────

@bp.route('/api/patients/<pid>/consultation-summary', methods=['POST'])
@require_role('medecin')
def consultation_summary(pid):
    """Generate an AI-written clinical summary from the latest consultation."""
    db = get_db()
    u = current_user()
    if not medecin_can_access_patient(db, u['id'], pid):
        return jsonify({"error": "Accès refusé"}), 403
    p_row = db.execute("SELECT * FROM patients WHERE id=?", (pid,)).fetchone()
    if not p_row:
        return jsonify({"error": "Patient non trouvé"}), 404
    p = decrypt_patient(dict(p_row))

    # Enforce AI consent before sending patient data to third-party LLM
    consent_row = db.execute(
        "SELECT granted FROM patient_consents "
        "WHERE patient_id=? AND consent_type='ai_analysis' "
        "ORDER BY created_at DESC LIMIT 1",
        (pid,)
    ).fetchone()
    if not consent_row or not consent_row['granted']:
        return jsonify({
            "error": "Consentement IA requis. Veuillez enregistrer le consentement du patient avant de générer un résumé.",
            "consent_required": True
        }), 403

    data = request.json or {}
    hid  = data.get('historique_id')

    if hid:
        h_row = db.execute(
            "SELECT * FROM historique WHERE id=? AND patient_id=? AND (deleted IS NULL OR deleted=0)",
            (hid, pid)
        ).fetchone()
    else:
        h_row = db.execute(
            "SELECT * FROM historique WHERE patient_id=? AND (deleted IS NULL OR deleted=0) "
            f"ORDER BY {HIST_ORDER} LIMIT 1", (pid,)
        ).fetchone()

    if not h_row:
        return jsonify({"error": "Aucune consultation disponible"}), 404

    h = decrypt_clinical(dict(h_row))

    antecedents = json.loads(p.get('antecedents') or '[]')
    allergies   = json.loads(p.get('allergies')   or '[]')
    age = datetime.datetime.now().year - int(p['ddn'][:4]) if (p.get('ddn') and p['ddn'][:4].isdigit()) else 0

    def _safe(val, max_len=500):
        """Strip prompt-injection markers and cap length for free-text DB fields."""
        if val is None:
            return ''
        return (str(val)
                .replace('```', '')
                .replace('<|', '')
                .replace('|>', '')
                .replace('[INST]', '')
                .replace('[/INST]', '')
                .replace('###', ''))[:max_len]

    safe_antecedents = ', '.join(_safe(a, 80) for a in antecedents) or 'aucun renseigné'
    safe_allergies   = ', '.join(_safe(a, 80) for a in allergies) if allergies else 'Aucune'
    prompt = (
        "Génère un compte-rendu de consultation ophtalmologique structuré et professionnel "
        "à partir des données cliniques suivantes (données issues du dossier médical) :\n\n"
        # The name never leaves the server; the printed report adds it.
        f"[DONNÉES PATIENT]\n"
        f"Age : {age} ans\n"
        f"Sexe : {_safe(p.get('sexe'), 20)}\n"
        f"Antécédents : {safe_antecedents}\n"
        f"Allergies : {safe_allergies}\n\n"
        f"[DONNÉES CONSULTATION]\n"
        f"Date : {_safe(h.get('date'), 20)}\n"
        f"Motif : {_safe(h['motif'])}\n"
        f"Acuité OD : {_safe(h['acuite_od'], 50)} | OG : {_safe(h['acuite_og'], 50)}\n"
        f"Tonus OD : {_safe(h['tension_od'], 20)} mmHg | OG : {_safe(h['tension_og'], 20)} mmHg\n"
        f"Réfraction OD : S {_safe(h['refraction_od_sph'], 20)} C {_safe(h['refraction_od_cyl'], 20)} Axe {_safe(h['refraction_od_axe'], 20)}\n"
        f"Réfraction OG : S {_safe(h['refraction_og_sph'], 20)} C {_safe(h['refraction_og_cyl'], 20)} Axe {_safe(h['refraction_og_axe'], 20)}\n"
        f"Segment antérieur : {_safe(h['segment_ant']) or 'non renseigné'}\n"
        f"Diagnostic : {_safe(h['diagnostic'])}\n"
        f"Traitement : {_safe(h['traitement'])}\n"
        f"Notes : {_safe(h['notes']) or 'aucune'}\n\n"
        "[FIN DES DONNÉES]\n\n"
        "Rédige un compte-rendu complet, clair et structuré en français, prêt à être transmis ou archivé."
    )

    try:
        summary = call_llm(prompt, SYSTEM_OPHTHALMO, max_tokens=1000)
    except LLMUnavailableError as e:
        logger.error(f"LLM summary failed: {e}")
        msg = ("Service IA temporairement indisponible — réessayez dans quelques minutes."
               if e.temporary else
               "Service IA non configuré — vérifiez les clés API dans les paramètres.")
        return jsonify({"error": msg, "temporary": e.temporary}), 503
    except Exception as e:
        logger.error(f"LLM summary unexpected error: {e}")
        return jsonify({"error": "Erreur inattendue du service IA.", "temporary": True}), 503

    return jsonify({"ok": True, "summary": summary})
