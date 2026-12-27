// ─── MESSAGES : fils de discussion, texte et voix ─────────────────────────────
// Pour un champ avec micro, ailleurs aussi : composerHTML({ id, label }) puis sendWithAudio(url, champ, texte).
// Un seul enregistreur pour toute l'application ; appeler _resetRecorder() avant d'afficher un nouveau champ.

const _AUDIO_MAX_SEC = 180;
const _recorder = { media: null, chunks: [], stream: null, startedAt: 0, blob: null, url: null, timerId: null, durationSec: 0 };

function _detectIosContext() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isStandalone = window.navigator.standalone === true ||
                       window.matchMedia('(display-mode: standalone)').matches;
  const isInAppBrowser = /FBAN|FBAV|Instagram|Line|Twitter|LinkedInApp|MicroMessenger|TikTok/i.test(ua);
  const isChromeIOS = /CriOS/.test(ua);
  const isFirefoxIOS = /FxiOS/.test(ua);
  const isEdgeIOS = /EdgiOS/.test(ua);
  const isSafari = /Safari/.test(ua) && !isChromeIOS && !isFirefoxIOS && !isEdgeIOS;
  let browserName = 'Safari';
  if (isChromeIOS) browserName = 'Chrome';
  else if (isFirefoxIOS) browserName = 'Firefox';
  else if (isEdgeIOS) browserName = 'Edge';
  else if (isAndroid && /Chrome/.test(ua)) browserName = 'Chrome';
  else if (isAndroid && /Firefox/.test(ua)) browserName = 'Firefox';
  else if (isAndroid && /SamsungBrowser/.test(ua)) browserName = 'Samsung Internet';
  // Best-effort private/incognito detection on iOS WKWebView: storage quota is
  // dramatically lower in private mode. Returns a Promise<boolean>.
  const isLikelyPrivate = async () => {
    if (!isIOS || !navigator.storage || !navigator.storage.estimate) return false;
    try {
      const { quota } = await navigator.storage.estimate();
      return typeof quota === 'number' && quota < 120 * 1024 * 1024;
    } catch { return false; }
  };
  return { isIOS, isAndroid, isStandalone, isInAppBrowser, isSafari, isChromeIOS, isFirefoxIOS, isEdgeIOS, browserName, isLikelyPrivate };
}

// ── Aide du microphone ──
function _showMicHelpModal(reason) {
  const ctx = _detectIosContext(), browser = ctx.browserName;
  const [title, lead] = {
    private:     ['Navigation privée', `Le micro ne fonctionne pas en navigation privée. Ouvrez le site dans un onglet normal de ${browser}.`],
    standalone:  ["Ouvrez le site dans le navigateur", `Le micro ne fonctionne pas depuis l'écran d'accueil. Ouvrez l'adresse du site dans ${browser}.`],
    inapp:       ["Ouvrez le site dans le navigateur", `Cette application (Instagram, Facebook…) bloque le micro. Dans son menu, choisissez « Ouvrir dans ${ctx.isIOS ? 'Safari' : 'Chrome'} ».`],
    insecure:    ['Connexion non sécurisée', "Le micro demande une adresse en https. Prévenez l'administrateur du site."],
    unsupported: ['Navigateur trop ancien', "Ce navigateur ne sait pas enregistrer le son. Essayez Safari sur iPhone, ou Chrome."],
    notfound:    ['Aucun micro trouvé', "Branchez un micro, ou écrivez votre message."],
    busy:        ['Micro déjà utilisé', "Une autre application utilise le micro. Fermez-la, puis réessayez."],
  }[reason] || ['Autoriser le micro', "Le micro est bloqué pour ce site. Suivez ces étapes, puis réessayez."];
  const steps = {
    ios: ['Sur iPhone ou iPad', ["Ouvrez l'application Réglages", `Descendez et touchez ${browser}`, 'Touchez Microphone', 'Choisissez Demander ou Autoriser', 'Revenez ici et rechargez la page']],
    android: ['Sur Android', ["Touchez l'icône à gauche de l'adresse du site", 'Touchez Autorisations', 'Activez Microphone', 'Rechargez la page']],
    desktop: ['Sur un ordinateur', ["Cliquez sur l'icône à gauche de l'adresse du site", 'Autorisez le microphone', 'Rechargez la page']],
  };
  const show = ['denied', 'unknown'].includes(reason) ? [ctx.isIOS ? 'ios' : ctx.isAndroid ? 'android' : 'desktop'] : [];
  // Dialogue à part : il s'ouvre par-dessus un message en cours d'écriture, sans l'effacer.
  const el = document.createElement('div');
  el.className = 'modal-overlay confirm-overlay';
  el.id = 'micHelpModal';
  el.innerHTML = `<div class="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="micHelpT" tabindex="-1">
    <div class="modal-header"><h2 class="modal-title" id="micHelpT">${title}</h2><button type="button" class="modal-close" data-close aria-label="Fermer">${icon('x')}</button></div>
    <p>${lead}</p>
    ${show.map(k => `<h3 class="section-title spaced">${steps[k][0]}</h3><ol class="help-steps">${steps[k][1].map(s => `<li>${s}</li>`).join('')}</ol>`).join('')}
    <div class="modal-footer"><button type="button" class="btn btn-primary" data-close autofocus>J'ai compris</button></div></div>`;
  el._dismiss = () => { _closeOverlay(el); el.remove(); };
  el.addEventListener('click', e => { if (e.target.closest('[data-close]')) el._dismiss(); });
  document.body.appendChild(el);
  _openOverlay(el);
}

// ── Enregistreur ──
async function _startRecording() {
  const ctx = _detectIosContext();
  const secure = window.isSecureContext || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const block = ctx.isInAppBrowser ? 'inapp' : ctx.isIOS && ctx.isStandalone ? 'standalone' : !secure ? 'insecure'
    : !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder ? 'unsupported' : null;
  if (block) { _showMicHelpModal(block); return false; }
  try {
    _recorder.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    const name = e?.name;
    _showMicHelpModal(['NotAllowedError', 'PermissionDeniedError'].includes(name) ? (await ctx.isLikelyPrivate() ? 'private' : 'denied')
      : ['NotFoundError', 'OverconstrainedError'].includes(name) ? 'notfound' : name === 'NotReadableError' ? 'busy' : 'unknown');
    return false;
  }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported?.(m));
  _recorder.chunks = [];
  const media = _recorder.media = new MediaRecorder(_recorder.stream, mime ? { mimeType: mime } : undefined);
  media.ondataavailable = e => { if (e.data?.size) _recorder.chunks.push(e.data); };
  media.onstop = () => {
    clearInterval(_recorder.timerId); _recorder.timerId = null;
    _recorder.stream?.getTracks().forEach(t => t.stop()); _recorder.stream = null;
    if (_recorder.media !== media) return;   // abandonné entre-temps
    _recorder.blob = new Blob(_recorder.chunks, { type: media.mimeType || 'audio/webm' });
    _recorder.url = URL.createObjectURL(_recorder.blob);
    _recorder.durationSec = Math.max(1, Math.round((Date.now() - _recorder.startedAt) / 1000));
    _drawRecorder();
  };
  _recorder.startedAt = Date.now();
  media.start();
  _recorder.timerId = setInterval(() => {
    const btn = _byId('audioRecBtn');
    if (!btn?.offsetParent) { _resetRecorder(); return; }   // écran ou dialogue fermé : le micro se coupe
    _drawRecorder();
    if (Date.now() - _recorder.startedAt >= _AUDIO_MAX_SEC * 1000) _stopRecording();
  }, 250);
  _drawRecorder();
  return true;
}
const _mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function _drawRecorder() {
  const rec = _recorder.media?.state === 'recording', btn = _byId('audioRecBtn'), preview = _byId('audioPreview');
  if (btn && btn.dataset.rec !== String(rec)) {
    btn.dataset.rec = rec;
    btn.classList.toggle('is-rec', rec);
    btn.innerHTML = rec ? `${icon('stop', 15)}Arrêter` : `${icon('mic', 15)}${_recorder.blob ? 'Recommencer' : 'Enregistrer ma voix'}`;
  }
  const st = _byId('audioStatus'), tm = _byId('audioTimer');
  if (st) st.textContent = rec ? 'Enregistrement en cours' : '';
  if (tm) tm.textContent = rec ? `${_mmss(Math.floor((Date.now() - _recorder.startedAt) / 1000))} sur ${_mmss(_AUDIO_MAX_SEC)}` : '';
  if (!preview || rec) return;
  preview.hidden = !_recorder.blob;
  preview.style.display = _recorder.blob ? '' : 'none';
  if (_recorder.blob && !preview.firstChild) preview.innerHTML = `<div class="audio-preview"><audio controls src="${_recorder.url}" aria-label="Écouter mon enregistrement"></audio><button type="button" class="btn btn-sm" onclick="_discardRecording()">Effacer</button></div>`;
}
function _stopRecording() { if (_recorder.media && _recorder.media.state !== 'inactive') _recorder.media.stop(); }
function _discardRecording() {
  if (_recorder.url) URL.revokeObjectURL(_recorder.url);
  Object.assign(_recorder, { blob: null, url: null, durationSec: 0 });
  const p = _byId('audioPreview');
  if (p) p.innerHTML = '';
  const b = _byId('audioRecBtn');
  if (b) delete b.dataset.rec;
  _drawRecorder();
}
function _resetRecorder() {
  const m = _recorder.media;
  _recorder.media = null;
  try { if (m && m.state !== 'inactive') m.stop(); } catch { /* déjà arrêté */ }
  _recorder.stream?.getTracks().forEach(t => t.stop());
  clearInterval(_recorder.timerId);
  if (_recorder.url) URL.revokeObjectURL(_recorder.url);
  Object.assign(_recorder, { stream: null, chunks: [], blob: null, url: null, durationSec: 0, timerId: null });
}
async function _toggleRecord() {
  if (_recorder.media?.state === 'recording') { _stopRecording(); return; }
  _discardRecording();
  await _startRecording();
}

/** Champ de texte avec micro et réécoute. Un seul à la fois dans la page. */
function composerHTML({ id = 'msgContenu', label = 'Votre message', rows = 4, placeholder = '', value = '' } = {}) {
  return `<div class="composer"><div class="field" id="${id}Field"><label class="field-label" for="${id}">${label}</label>
      <textarea class="input" id="${id}" rows="${rows}" placeholder="${escA(placeholder)}">${escA(value)}</textarea><p class="field-error">${icon('alert', 14)}<span></span></p></div>
    <div class="composer-bar"><button type="button" class="btn btn-sm" id="audioRecBtn" onclick="_toggleRecord()">${icon('mic', 15)}Enregistrer ma voix</button><span id="audioStatus" role="status"></span><span id="audioTimer"></span></div>
    <div id="audioPreview" hidden></div></div>`;
}
function _composerError(id, msg) {
  const f = _byId(id + 'Field');
  f.classList.add('has-error');
  f.querySelector('.field-error span').textContent = msg;
  _byId(id).focus();
}
document.addEventListener('input', e => { if (e.target.closest('.composer')) e.target.closest('.field')?.classList.remove('has-error'); });

// Un texte commencé dans une page est retrouvé en y revenant. Gardé en mémoire, jamais sur l'appareil.
const _drafts = {};
function keepDraft(id, key) {
  const el = _byId(id);
  if (_drafts[key]) el.value = _drafts[key];
  el.addEventListener('input', () => { _drafts[key] = el.value; });
}
function clearDraft(key) { delete _drafts[key]; }

/** Envoie du texte, avec la voix s'il y en a une. field : « contenu », « question » ou « reponse ». */
async function sendWithAudio(url, field, text, extra = {}) {
  if (_recorder.media?.state === 'recording') {   // envoyer pendant l'enregistrement : on termine d'abord
    await new Promise(ok => { _recorder.media.addEventListener('stop', () => setTimeout(ok), { once: true }); _stopRecording(); });
  }
  if (!_recorder.blob) return api(url, 'POST', { [field]: text, ...extra });
  const type = _recorder.blob.type.toLowerCase(), fd = new FormData();
  const ext = /mp4|aac|m4a/.test(type) ? 'm4a' : type.includes('ogg') ? 'ogg' : type.includes('wav') ? 'wav' : 'webm';
  if (text) fd.append(field, text);
  fd.append('audio', _recorder.blob, `voix.${ext}`);
  fd.append('audio_duration_sec', String(_recorder.durationSec || 0));
  for (const [k, v] of Object.entries(extra)) if (v !== '') fd.append(k, String(v));
  try {
    const r = await fetch(url, { method: 'POST', body: fd, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (r.status === 429) return { error: 'Trop de tentatives. Réessayez dans une minute.' };
    if ([401, 403].includes(r.status) && !await checkSession()) return { error: 'Votre session a expiré. Reconnectez-vous.', expired: true };
    return await r.json();
  } catch { return { error: "Connexion impossible. Votre message n'est pas parti." }; }
}
/** Texte prêt à partir, ou null avec l'erreur affichée sous le champ. */
function _composerText(id = 'msgContenu') {
  const text = _byId(id).value.trim();
  if (text || _recorder.blob || _recorder.media?.state === 'recording') return text;
  _composerError(id, 'Écrivez un message, ou enregistrez votre voix.');
  return null;
}

// ── Bulles ──
function _threadBubble(m, viewerRole, otherName) {
  const mine = m.sender_role === viewerRole;
  return `<div class="bubble${mine ? ' mine' : ''}"><div class="bubble-body">${m.contenu ? `<p>${escH(m.contenu).replace(/<br>/g, '\n')}</p>` : ''}${m.has_audio ? `<audio controls preload="none" src="/api/messages/${escA(m.id)}/audio" aria-label="Message vocal"></audio>` : ''}${!m.contenu && !m.has_audio ? '<span class="muted">Message vocal effacé</span>' : ''}</div><div class="bubble-meta">${mine ? 'Vous' : escH(otherName)}, ${escH(fmtWhen(m.date).replace(/^(A|H)/, x => x.toLowerCase()))}</div></div>`;
}
const _bubbles = (msgs, role, other) => `<div class="bubbles">${msgs.map(m => _threadBubble(m, role, other)).join('') || '<p class="muted">Aucun message</p>'}</div>`;

// ── Médecin : écrire à un patient ──
// Le dialogue s'ouvre tout de suite, au nom du bon patient, puis se remplit. Une réponse en retard est ignorée :
// elle ne doit jamais remplacer le dialogue d'un autre patient.
async function openMessageModal(pid, rdvId, rdvLabel, cid, draft = '') {
  const live = navToken('messages');
  _resetRecorder();
  const known = (window._sidebarPatients || []).find(p => p.id === pid) || (window._currentPatient?.id === pid ? window._currentPatient : null);
  let name = known ? _ptName(known) : '';
  const title = () => name ? `Messages, ${name}` : 'Envoyer un message';
  showModal(title(), skeletonHTML(3));
  const wait = _byId('modalDynBody').firstElementChild;
  const gone = () => !live() || !wait.isConnected || !wait.offsetParent;

  const convs = await api(`/api/patients/${pid}/conversations`);
  if (gone()) return;
  if (!Array.isArray(convs)) { closeModal(); toast(convs?.error || "Les messages n'ont pas pu être chargés.", 'error'); return; }
  const opens = convs.filter(c => c.status === 'open' && c.medecin_id === USER.id);
  const open = opens.find(c => c.id === cid) || opens.find(c => c.unread) || opens[0];
  const data = open ? await api(`/api/conversations/${open.id}/messages`) : null;
  if (gone()) return;
  name = data?.conversation?.patient_nom || name;
  const closed = convs.filter(c => !opens.includes(c));   // terminées, ou avec un autre médecin
  showModal(title(), `
    ${opens.length > 1 ? `<div class="field"><label class="field-label" for="msgConv">${opens.length} conversations ouvertes</label><select class="input" id="msgConv">${opens.map(c => `<option value="${escA(c.id)}"${c === open ? ' selected' : ''}>${escH(fmtWhen(c.last_message_at))} : ${escH(stripEmoji(c.last_preview).slice(0, 60))}</option>`).join('')}</select></div>` : ''}
    ${open ? `<div class="thread-scroll" id="threadMsgs">${_bubbles(data?.messages || [], 'medecin', name)}</div>` : ''}
    ${rdvId ? `<p class="help-lead muted">À propos du rendez-vous : ${escH(rdvLabel || rdvId)}</p>` : ''}
    ${composerHTML({ label: open ? 'Votre réponse' : 'Votre message' })}
    ${open || closed.length ? `<div class="btn-group spaced">${open ? '<button type="button" class="btn btn-sm" id="msgCloseConv">Terminer la conversation</button>' : ''}${closed.length ? `<button type="button" class="btn btn-sm" id="msgOld">Voir les conversations passées (${closed.length})</button>` : ''}</div><div id="msgOldBox"></div>` : ''}`,
  async () => {
    const field = _byId('msgContenu'), text = _composerText();
    if (text === null) return;
    const res = await sendWithAudio(`/api/patients/${pid}/messages`, 'contenu', text, { rdv_id: rdvId || '', conversation_id: open?.id || '' });
    if (!res.ok) { toast(res.error || "Le message n'a pas pu être envoyé.", 'error'); return; }
    if (field.isConnected) { closeModal(); _resetRecorder(); }
    toast(`Message envoyé${name ? ` à ${name}` : ''}. ${res.emailing ? "Un e-mail est en cours d'envoi." : "Le message l'attend dans son espace. Aucun e-mail ne part."}`);
  }, { confirmLabel: 'Envoyer', cancelLabel: 'Fermer' });
  const field = _byId('msgContenu');
  if (draft) { field.value = draft; _byId('modalDynamic').dataset.dirty = '1'; }
  _scrollThread();
  field.focus();
  if (opens.length > 1) _byId('msgConv').onchange = e => openMessageModal(pid, rdvId, rdvLabel, e.target.value, field.value);
  if (open) {
    _readThreadNotifs(open.id);
    _byId('msgCloseConv').onclick = () => closeConversationFromModal(open.id);
  }
  if (closed.length) _byId('msgOld').onclick = async e => {
    const box = _byId('msgOldBox');   // gardé ici : un autre dialogue peut reprendre le même id
    e.currentTarget.hidden = true;
    for (const cv of closed) {
      const d = await api(`/api/conversations/${cv.id}/messages`);
      if (!box.isConnected) return;
      box.insertAdjacentHTML('beforeend', `<h3 class="section-title thread-foot">${cv.closed_at ? `Terminée le ${fmtDate(cv.closed_at.replace(' ', 'T'))}` : 'Ouverte'}, ${escH(drLabel(cv.medecin_nom))}</h3>${_bubbles(d?.messages || [], 'medecin', name)}`);
    }
  };
}
/** Lire le fil, c'est aussi lire les notifications qui l'annonçaient. */
async function _readThreadNotifs(cid) {
  // Le médecin reçoit aussi l'annonce destinée au patient : ne pas l'éteindre à sa place.
  const type = USER.role === 'patient' ? 'message_medecin' : 'message_patient';
  const mine = (window._notifs || []).filter(n => !n.lu && n.type === type && n.data?.conversation_id === cid);
  await Promise.all(mine.map(n => api(`/api/notifications/${n.id}/lu`, 'POST')));
  if (mine.length) loadNotifications();
}
function _scrollThread() { const el = _byId('threadMsgs'); if (el) el.scrollTop = el.scrollHeight; }
async function closeConversationFromModal(cid) {
  if (!await confirmDialog({ title: 'Terminer cette conversation ?', body: "Le patient pourra encore la lire, et en commencer une autre.", confirmLabel: 'Terminer' })) return;
  const field = _byId('msgContenu'), res = await api(`/api/conversations/${cid}/close`, 'POST');
  if (!res.ok) { toast(res.error || "La conversation n'a pas pu être terminée.", 'error'); return; }
  if (field?.isConnected) { closeModal(); _resetRecorder(); }
  toast('Conversation terminée');
}

// ── Patient : liste, puis un fil à la fois ──
async function renderMesMessages(c) {
  c.classList.add('portal');
  _resetRecorder();
  const convs = await api(`/api/patients/${USER.patient_id}/conversations`);
  const head = _ppHead('Messages', '', `<button type="button" class="btn btn-primary" onclick="openPatientNewMessage(true)">${icon('edit', 18)}Écrire au cabinet</button>`);
  if (!Array.isArray(convs)) { c.innerHTML = head + _ppError('Vos messages'); return; }
  c.innerHTML = `${head}
    ${convs.length ? `<ul class="list" id="convList">${convs.map(_convRow).join('')}</ul>`
      : '<div class="empty"><h2 class="empty-title">Aucun message</h2><p class="empty-text">Écrivez au cabinet pour une question pratique, un rendez-vous ou un document. Vous pouvez aussi enregistrer votre voix.</p></div>'}
    <p class="muted spaced">En cas d'urgence, n'écrivez pas ici : appelez le 15 ou le 112.</p>`;
  c.querySelector('#convList')?.addEventListener('click', e => { const id = e.target.closest('[data-cid]')?.dataset.cid; if (id) openConversationThread(id); });
}
function _convRow(cv) {
  return `<li class="list-row is-link${cv.unread ? ' is-unread' : ''}" data-cid="${escA(cv.id)}"><div class="list-main">
      <button type="button" class="row-open">${escH(drLabel(cv.medecin_nom))}</button>
      <div class="conv-last">${cv.last_sender_role === 'patient' ? 'Vous : ' : ''}${escH(stripEmoji(cv.last_preview || cv.subject) || 'Message vocal')}</div>
      <div class="list-sub">${escH(fmtWhen(cv.last_message_at || cv.created_at))}${cv.status !== 'open' ? ', terminée' : ''}</div></div>
    <span class="go">${cv.unread ? `<span class="status status-info">${cv.unread} nouveau${cv.unread > 1 ? 'x' : ''}</span>` : icon('chevron-right', 20)}</span></li>`;
}
async function openConversationThread(cid) {
  const live = navToken('thread'), c = document.querySelector('.view-root');
  const data = await api(`/api/conversations/${cid}/messages`);
  if (!live()) return;
  if (!data?.conversation) { toast(data?.error || "Cette conversation n'a pas pu être ouverte.", 'error'); return; }
  _resetRecorder();
  const conv = data.conversation, name = drLabel(conv.medecin_nom);
  c.innerHTML = `${_ppHead(escH(name), '', `<button type="button" class="btn" onclick="showView('mes-messages')">Toutes les conversations</button>`)}
    ${_bubbles(data.messages || [], 'patient', name)}
    <div class="thread-foot">${conv.status === 'open' ? `
      ${composerHTML({ label: 'Votre réponse', rows: 3 })}
      <div class="set-actions spaced"><button type="button" class="btn btn-primary" id="threadSend">${icon('send', 18)}Envoyer</button></div>`
    : `<p class="help-lead">Le médecin a terminé cette conversation${conv.closed_at ? ` le ${fmtDate(conv.closed_at.replace(' ', 'T'))}` : ''}.</p><button type="button" class="btn" onclick="openPatientNewMessage(true)">Commencer une autre conversation</button>`}</div>`;
  const send = _byId('threadSend');
  if (send) {
    keepDraft('msgContenu', 'msg-' + cid);
    send.onclick = async () => {
      const text = _composerText();
      if (text === null || send.getAttribute('aria-busy') === 'true') return;
      send.setAttribute('aria-busy', 'true');
      const res = await sendWithAudio(`/api/patients/${conv.patient_id}/messages/patient`, 'contenu', text, { conversation_id: cid });
      send.removeAttribute('aria-busy');
      if (!res.ok) { toast(res.error || "Le message n'a pas pu être envoyé.", 'error'); return; }
      clearDraft('msg-' + cid);
      if (send.isConnected) openConversationThread(res.message?.conversation_id || cid);
    };
    c.querySelector('.bubble:last-child')?.scrollIntoView({ block: 'nearest' });
  }
  _readThreadNotifs(cid);
}
/** opts : { title, intro, text } pour un message préparé (déplacer un rendez-vous…). */
function openPatientNewMessage(newConv = false, { title = 'Écrire au cabinet', intro = 'Écrivez votre message, ou enregistrez votre voix.', text = '' } = {}) {
  _resetRecorder();
  showModal(title, `<p class="help-lead">${escH(intro)}</p>${composerHTML({ rows: 5, value: text })}`, async () => {
    const field = _byId('msgContenu'), msg = _composerText();
    if (msg === null) return;
    const res = await sendWithAudio(`/api/patients/${USER.patient_id}/messages/patient`, 'contenu', msg, newConv ? { new_conversation: '1' } : {});
    if (!res.ok) { toast(res.error || "Le message n'a pas pu être envoyé.", 'error'); return; }
    if (field.isConnected) { closeModal(); _resetRecorder(); }
    toast('Message envoyé au cabinet');
    if (currentView === 'mes-messages') showView('mes-messages');
  }, { confirmLabel: 'Envoyer' });
}
