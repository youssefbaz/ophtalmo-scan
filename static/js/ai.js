// ─── ASSISTANT ────────────────────────────────────────────────────────────────
// La conversation reste le temps de la session, pour un seul compte. Le dossier d'un
// patient n'est joint que s'il est affiché en haut, et sans son nom.
const _ai = { user: null, msgs: [], status: null, busy: false };
const AI_EXEMPLES = {
  general: ['Quels sont les critères de retraitement anti-VEGF dans la DMLA exsudative ?', 'Comment interpréter un rapport C/D à 0,7 ?', 'Kératocône de stade II : quand proposer un cross-linking ?', 'Quels sont les stades de la rétinopathie diabétique et leur traitement ?', 'Explique la cataracte avec des mots simples, pour un patient.'],
  patient: ['Résume ce dossier en quelques lignes.', 'Quels points vérifier au prochain contrôle ?', 'Quelles interactions surveiller avec le traitement en cours ?', 'Explique ce diagnostic avec des mots simples, pour le patient.'],
};

/** Rien ne peut partir : pas de clé sur le serveur, ou patient joint sans accord. */
const _aiOff = () => _ai.status?.configured === false || (!!aiContextPid && _ai.status?.consent === false);

async function renderAiAssistant(c) {
  if (_ai.user !== USER.id) Object.assign(_ai, { user: USER.id, msgs: [], status: null, busy: false });
  _ai.status = await api(`/api/ai/status${aiContextPid ? `?patient_id=${encodeURIComponent(aiContextPid)}` : ''}`);
  const off = _aiOff(), draft = document.getElementById('aiInput')?.value || '';
  c.innerHTML = `
    <header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">Assistant</h1><p class="page-meta">Répond à vos questions d'ophtalmologie. Ses réponses peuvent être fausses : vérifiez-les avant de décider.</p></div>
      <div class="page-actions"><button type="button" class="btn" id="aiClear" onclick="clearAi()">Nouvelle conversation</button></div></div></header>
    <div class="ai-page">
      ${_ai.status?.configured === false ? `<div class="notice notice-warn">${icon('alert')}<div><strong>L'assistant n'est pas encore activé.</strong> Demandez à la personne qui gère l'application.</div></div>` : `
      <section class="ai-ctx" id="aiCtx" aria-label="Dossier joint"></section>
      <div class="ai-thread" id="aiMessages" role="log" aria-label="Conversation"></div>
      <form class="ai-form" onsubmit="event.preventDefault();sendAiMsg()">
        <label class="field-label" for="aiInput">Votre question</label>
        <textarea class="input" id="aiInput" rows="2" maxlength="2000" aria-describedby="aiHint"${off ? ' disabled' : ''}>${escA(draft)}</textarea>
        <div class="ai-send"><p class="muted" id="aiHint">N'écrivez pas le nom du patient. Entrée pour envoyer, Maj + Entrée pour aller à la ligne.</p><button type="submit" class="btn btn-primary" id="sendAiBtn"${off ? ' disabled' : ''}>${icon('send', 15)}Envoyer</button></div>
      </form>`}
    </div>`;
  document.getElementById('aiClear').hidden = !_ai.msgs.length;
  const input = document.getElementById('aiInput');
  if (!input) return;
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendAiMsg(); } };
  document.getElementById('aiMessages').onclick = e => {
    const b = e.target.closest('button');
    if (b?.dataset.ask) sendQuickQ(b.dataset.ask);
    if (b?.dataset.msg) navigator.clipboard.writeText(_ai.msgs[+b.dataset.msg].text).then(() => toast('Réponse copiée'), () => toast("La réponse n'a pas pu être copiée", 'error'));
    if (b?.dataset.retry) _aiRetry();
  };
  _drawAiCtx();
  _drawAi();
}

function _drawAiCtx() {
  const box = document.getElementById('aiCtx');
  if (!box) return;
  const p = aiContextPid && ((window._sidebarPatients || []).find(x => x.id === aiContextPid) || (window._currentPatient?.id === aiContextPid ? window._currentPatient : null));
  if (!aiContextPid) {
    box.innerHTML = `<div class="ai-ctx-row"><span class="muted">Aucun dossier joint, la question reste générale.</span><button type="button" class="btn btn-sm" onclick="pickAiPatient()">${icon('user', 14)}Joindre un dossier</button></div>`;
    return;
  }
  const denied = _ai.status?.consent === false;
  box.innerHTML = `<div class="ai-ctx-row"><span>Dossier joint : <strong>${escH(p ? _ptName(p) : aiContextPid)}</strong></span>
      <span class="btn-group"><button type="button" class="btn btn-sm" onclick="pickAiPatient()">Changer</button><button type="button" class="btn btn-sm" onclick="clearAiContext()">${icon('x', 14)}Retirer</button></span></div>
    <details class="ai-sent"><summary>Ce qui est envoyé avec la question</summary><p>${escH(aiContext)}</p></details>
    ${denied ? `<div class="notice notice-warn">${icon('alert')}<div><strong>Ce patient n'a pas donné son accord pour l'IA.</strong> Son dossier ne peut pas être envoyé. Il peut donner son accord depuis son espace patient. Retirez le dossier pour poser une question générale.</div></div>` : ''}`;
}

/** Résumé clinique joint à la question. Ni nom, ni date de naissance. 500 caractères au plus côté serveur. */
function _aiContextText(p) {
  const h = [...(p.historique || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0], age = _ptAge(p.ddn);
  const pair = (od, og, unit = '') => od || og ? `OD ${od || '?'}${unit}, OG ${og || '?'}${unit}` : '';
  return [`${p.sexe === 'F' ? 'Patiente' : 'Patient'}${age !== null ? ` de ${age} ans` : ''}.`,
    `Antécédents : ${(p.antecedents || []).join(', ') || 'aucun renseigné'}.`, `Allergies : ${(p.allergies || []).join(', ') || 'aucune renseignée'}.`,
    h ? `Dernière consultation le ${fmtDate(h.date)} : ${h.diagnostic || h.motif || 'sans diagnostic noté'}. Traitement : ${h.traitement || 'non renseigné'}.` : 'Aucune consultation enregistrée.',
    h && pair(h.acuite_od, h.acuite_og) ? `Acuité ${pair(h.acuite_od, h.acuite_og)}.` : '', h && pair(h.tension_od, h.tension_og) ? `Tonus ${pair(h.tension_od, h.tension_og, ' mmHg')}.` : ''].filter(Boolean).join(' ').slice(0, 500);
}
/** Ouvre l'assistant avec le dossier d'un patient joint. */
async function startAiContext(pid) {
  const live = navToken('assistant'), p = await api(`/api/patients/${encodeURIComponent(pid)}`);
  if (!live()) return;
  if (!p || p.error) { toast(p?.error || "Le dossier n'a pas pu être joint", 'error'); return; }
  if (aiContextPid !== pid) _ai.msgs = [];   // une conversation ne mélange pas deux patients
  aiContext = _aiContextText(p);
  aiContextPid = pid;
  showView('ai-assistant');
}
function clearAiContext() { aiContext = ''; aiContextPid = ''; _ai.msgs = []; showView('ai-assistant'); }
function clearAi() { _ai.msgs = []; _drawAi(); document.getElementById('aiInput').focus(); }
function pickAiPatient() {
  showModal('Joindre un dossier', `<div class="field" id="aiPatField"><label class="field-label" for="aiPat">Patient</label><div class="combo"><input class="input" id="aiPat" role="combobox" aria-expanded="false" aria-controls="aiPatList" aria-autocomplete="list" autocomplete="off" placeholder="Nom ou numéro de dossier"><div class="combo-list" id="aiPatList" role="listbox" aria-label="Patients" hidden></div></div><p class="field-error">${icon('alert', 14)}Choisissez un patient dans la liste.</p><p class="field-hint">L'âge, les antécédents et la dernière consultation sont envoyés avec vos questions. Jamais le nom.</p></div>`,
    async () => { if (!pid) { document.getElementById('aiPatField').classList.add('has-error'); return; } closeModal(); await startAiContext(pid); }, { confirmLabel: 'Joindre' });
  let pid = '';
  _combo('aiPat', 'aiPatList', q => matchPatients(window._sidebarPatients || [], q).slice(0, 8).map(x => ({ id: x.id, label: _ptName(x), sub: x.ddn ? fmtDate(x.ddn) : x.id })), it => { pid = it ? it.id : ''; });
}

function sendQuickQ(q) { document.getElementById('aiInput').value = q; sendAiMsg(); }

async function sendAiMsg() {
  const inp = document.getElementById('aiInput'), q = inp.value.trim();
  if (!q || _ai.busy || _aiOff()) return;
  inp.value = '';
  addMsg('user', q);
  await _aiAsk(q);
  if (currentView === 'ai-assistant') document.getElementById('aiInput')?.focus();
}
async function _aiAsk(q) {
  const msgs = _ai.msgs;
  _ai.busy = true;
  _drawAi();
  const res = await api('/api/ai/question', 'POST', { question: q, context: aiContext, patient_id: aiContextPid });
  _ai.busy = false;
  if (msgs !== _ai.msgs) { _drawAi(); return; }   // conversation effacée ou patient changé entre-temps
  if (res.answer) addMsg('ai', res.answer); else addMsg('error', res.error || "L'assistant n'a pas répondu.");
}
function _aiRetry() {
  if (_ai.busy) return;
  _ai.msgs.pop();
  const last = _ai.msgs[_ai.msgs.length - 1];
  if (last?.role === 'user') _aiAsk(last.text); else _drawAi();
}

/** Ajoute un message : 'user', 'ai' ou 'error'. */
function addMsg(role, text) { _ai.msgs.push({ role, text }); _drawAi(); }
function _drawAi() {
  const box = document.getElementById('aiMessages');
  if (!box) return;
  const off = _aiOff(), send = document.getElementById('sendAiBtn');
  document.getElementById('aiClear').hidden = !_ai.msgs.length;
  if (_ai.busy) send.setAttribute('aria-busy', 'true'); else send.removeAttribute('aria-busy');
  box.innerHTML = !_ai.msgs.length ? `<h2 class="section-title">Exemples de questions</h2><ul class="list ai-ex">${AI_EXEMPLES[aiContextPid ? 'patient' : 'general'].map(x => `<li><button type="button" data-ask="${escA(x)}"${off ? ' disabled' : ''}>${escH(_nb(x))}</button></li>`).join('')}</ul>`
    : _ai.msgs.map((m, i) => m.role === 'user' ? `<div class="ai-me"><span class="sr-only">Vous : </span>${escH(m.text)}</div>`
      : m.role === 'error' ? `<div class="notice notice-alert">${icon('alert')}<div>${escH(m.text)}</div>${i === _ai.msgs.length - 1 ? '<button type="button" class="btn btn-sm" data-retry="1">Réessayer</button>' : ''}</div>`
      : `<div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div><div class="ai-txt">${escH(m.text)}</div><button type="button" class="btn btn-sm" data-msg="${i}">${icon('copy', 14)}Copier</button></div>`).join('')
      + (_ai.busy ? '<p class="muted" role="status">L\'assistant prépare une réponse…</p>' : '');
  if (_ai.msgs.length) scrollAi();
}
function scrollAi() { document.getElementById('aiMessages')?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }

