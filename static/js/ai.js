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

/** Résumé clinique joint à la question : antécédents, allergies et 3 dernières consultations. Ni nom, ni date de naissance. 2 500 caractères au plus, comme côté serveur. */
function _aiContextText(p) {
  const age = _ptAge(p.ddn), pair = (od, og, unit = '') => od || og ? `OD ${od || '?'}${unit}, OG ${og || '?'}${unit}` : '';
  const last = [...(p.historique || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 3);
  const visit = h => [`Consultation du ${fmtDate(h.date)} : ${h.diagnostic || h.motif || 'sans diagnostic noté'}.`,
    h.motif && h.diagnostic ? `Motif : ${h.motif}.` : '', pair(h.acuite_od, h.acuite_og) ? `Acuité ${pair(h.acuite_od, h.acuite_og)}.` : '', pair(h.tension_od, h.tension_og) ? `Tonus ${pair(h.tension_od, h.tension_og, ' mmHg')}.` : '',
    h.segment_ant ? `Segment antérieur : ${h.segment_ant}.` : '', `Traitement : ${h.traitement || 'non renseigné'}.`, h.notes ? `Notes : ${String(h.notes).slice(0, 300)}` : ''].filter(Boolean).join(' ');
  return [`${p.sexe === 'F' ? 'Patiente' : 'Patient'}${age !== null ? ` de ${age} ans` : ''}.`,
    `Antécédents : ${(p.antecedents || []).join(', ') || 'aucun renseigné'}.`, `Allergies : ${(p.allergies || []).join(', ') || 'aucune renseignée'}.`,
    ...(last.length ? last.map(visit) : ['Aucune consultation enregistrée.'])].join('\n').slice(0, 2500);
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
  showModal('Joindre un dossier', `<div class="field" id="aiPatField"><label class="field-label" for="aiPat">Patient</label><div class="combo"><input class="input" id="aiPat" role="combobox" aria-expanded="false" aria-controls="aiPatList" aria-autocomplete="list" autocomplete="off" placeholder="Nom ou numéro de dossier"><div class="combo-list" id="aiPatList" role="listbox" aria-label="Patients" hidden></div></div><p class="field-error">${icon('alert', 14)}Choisissez un patient dans la liste.</p><p class="field-hint">L'âge, les antécédents, les allergies et les 3 dernières consultations sont envoyés avec vos questions. Jamais le nom.</p></div>`,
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
  // Les échanges précédents partent avec la question, sinon « et chez l'enfant ? » n'a pas de sens.
  const history = msgs.slice(0, -1).filter(m => m.role !== 'error').slice(-6).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  _ai.busy = true;
  _drawAi();
  const res = await api('/api/ai/question', 'POST', { question: q, context: aiContext, patient_id: aiContextPid, history });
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
      : `<div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div><div class="ai-txt" dir="auto">${mdHtml(m.text)}</div><button type="button" class="btn btn-sm" data-msg="${i}">${icon('copy', 14)}Copier</button></div>`).join('')
      + (_ai.busy ? '<p class="muted" role="status">L\'assistant prépare une réponse…</p>' : '');
  if (_ai.msgs.length) scrollAi();
}
function scrollAi() { document.getElementById('aiMessages')?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }

/** Markdown simple d'une réponse IA en HTML sûr : le texte est échappé avant toute mise en forme, les liens restent du texte. */
function mdHtml(src) {
  const inline = t => escH(t).replace(/`([^`]+)`/g, '$1').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*(?!\s)([^*]+?)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
  const lines = String(src || '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\r/g, '').replace(/<br\s*\/?>/gi, ' ').split('\n'), out = [], stack = [];
  let para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.join('<br>')}</p>`); para = []; };
  const close = (n = 0) => { while (stack.length > n) out.push(`</li></${stack.pop().tag}>`); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], item = l.match(/^(\s*)([-*•]|(\d+)[.)])\s+(.*)$/), head = l.match(/^\s*#{1,6}\s+(.*?)\s*#*$/);
    if (item) {
      flush();
      const pad = item[1].length, tag = item[3] ? 'ol' : 'ul';
      while (stack.length && pad < stack[stack.length - 1].pad) close(stack.length - 1);
      const top = stack[stack.length - 1];
      if (top && pad <= top.pad + 1 && top.tag === tag) out.push('</li><li>');
      else { if (top && pad <= top.pad + 1) close(stack.length - 1); stack.push({ tag, pad }); out.push(tag === 'ol' ? `<ol start="${+item[3]}"><li>` : '<ul><li>'); }
      out.push(inline(item[4]));
    } else if (!l.trim()) {
      flush();
      const next = lines.slice(i + 1).find(x => x.trim());   // une ligne vide entre deux points ne coupe pas la liste
      if (stack.length && !/^\s*([-*•]|\d+[.)])\s|^\s{2,}\S/.test(next || '')) close();
    } else if (head) { flush(); close(); out.push(`<h3>${inline(head[1].replace(/\*\*/g, ''))}</h3>`); }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); close(); }
    else if (l.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1] || '')) {
      flush(); close();
      let t = `<div class="table-wrap"><table class="table table-plain"><thead><tr>${cells(l).map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>`;
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) t += `<tr>${cells(lines[i]).map(c => `<td>${c}</td>`).join('')}</tr>`;
      i--; out.push(t + '</tbody></table></div>');
    } else if (stack.length && /^\s{2,}/.test(l)) out.push(` ${inline(l.trim())}`);
    else { close(); para.push(inline(l.trim())); }
  }
  flush(); close();
  return out.join('');
}
