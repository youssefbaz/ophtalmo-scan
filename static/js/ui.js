// ─── UTILITAIRES ──────────────────────────────────────────────────────────────
/** parseDate(v) : 'AAAA-MM-JJ' est un jour, lu à l'heure locale. new Date() le lirait en UTC, la veille aux Antilles. */
function parseDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00`) : new Date(String(v ?? '').replace(' ', 'T')); }
function fmtDate(d) { const x = d instanceof Date ? d : parseDate(d); return !d || isNaN(x) ? '' : x.toLocaleDateString('fr-FR'); }
function fmtDateLong(d) { return (d instanceof Date ? d : parseDate(d)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); }
/** Date locale AAAA-MM-JJ (toISOString donne la veille entre minuit et 2 h). */
function todayISO(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
/** escH(v) : pour du texte HTML. Les retours à la ligne deviennent <br>. */
function escH(v) { return escA(v).replace(/\n/g, '<br>'); }
/** escA(v) : pour un attribut value="…" ou l'intérieur d'un <textarea>. */
function escA(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/** Retire les emoji de textes venus du serveur (anciennes notifications). */
function stripEmoji(s) { return String(s ?? '').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, '').replace(/^[\s:·–—-]+/, '').replace(/ {2,}/g, ' ').trim(); }
// Anciens appels qui passent du texte déjà échappé à un champ texte.
function _plain(s) { return stripEmoji(s).replace(/<br>/g, '\n').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e])); }
/** Squelette de chargement : skeletonHTML(lignes). */
function skeletonHTML(rows = 5) { return `<div class="skeleton" role="status" aria-label="Chargement">${'<span></span>'.repeat(rows + 1)}</div>`; }

// ─── API ──────────────────────────────────────────────────────────────────────
let _frameRefresh = null;
const _PASSIVE = /^\/api\/(stream\/notifications|notifications|rdv|admin\/stats)$/;   // comme app.py
/**
 * api(url, method='GET', body, { background }) → données, ou { error }. Ne lève jamais d'exception.
 * background : la page le demande d'elle-même (minuterie), la session n'est pas prolongée.
 * Session finie : la connexion s'affiche, et la réponse est { error, expired: true }, jamais une liste vide.
 */
async function api(url, method = 'GET', body = null, { background = false } = {}) {
  const opts = { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'include' };
  if (background) opts.headers['X-Background'] = '1';
  if (body) opts.body = JSON.stringify(body);
  try {
    const r = await fetch(url, opts);
    if (r.status === 429) return { error: 'Trop de tentatives. Réessayez dans une minute.' };
    // 401, mais aussi 403 : beaucoup de routes répondent « Accès refusé » quand personne n'est connecté.
    if ((r.status === 401 || r.status === 403) && USER && !/^\/(login|logout|me)$/.test(url) && !await checkSession()) {
      return { error: 'Votre session a expiré. Reconnectez-vous.', expired: true };
    }
    const data = await r.json();
    if (!background && r.ok && USER && !(method === 'GET' && _PASSIVE.test(url))) _extended();
    // Après une écriture, le menu (compteurs, patients du jour) se met à jour seul.
    if (method !== 'GET' && r.ok && USER && /\/api\/(rdv|patients|questions|admin)/.test(url)) {
      clearTimeout(_frameRefresh);
      _frameRefresh = setTimeout(() => { refreshFrame(); if (!/\/rdv/.test(url)) loadPatientsSidebar(undefined, { background: true }); }, 400);
    }
    return data;
  } catch (e) { return { error: 'Connexion impossible. Vérifiez votre réseau, puis réessayez.' }; }
}

const _once = new Set();
/**
 * once(key, fn) : exécute fn une seule fois même sur un double clic. Tant que fn tourne, et 0,8 s après,
 * un deuxième appel avec la même clé ne fait rien et renvoie undefined. fn renvoie false si rien n'est parti
 * (champ manquant, erreur) : on peut alors recommencer tout de suite.
 */
async function once(key, fn) {
  if (_once.has(key)) return undefined;
  _once.add(key);
  let res = false;
  try { return res = await fn(); } finally { if (res === false) _once.delete(key); else setTimeout(() => _once.delete(key), 800); }
}

/** loadLib('xlsx' | 'pdfjs') → Promise : charge une bibliothèque lourde au moment où elle sert. */
const _LIBS = {
  xlsx: ['/static/vendor/xlsx/xlsx.full.min.js', () => typeof XLSX !== 'undefined'],
  pdfjs: ['/static/vendor/pdfjs/pdf.min.js', () => typeof pdfjsLib !== 'undefined', () => { pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdfjs/pdf.worker.min.js'; }],
};
const _libLoads = {};
function loadLib(name) {
  const [src, ready, init] = _LIBS[name];
  if (ready()) return Promise.resolve();
  return _libLoads[name] || (_libLoads[name] = new Promise((ok, ko) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => { init?.(); ok(); };
    el.onerror = () => { delete _libLoads[name]; el.remove(); ko(new Error('Le lecteur de fichiers n\'a pas pu être chargé')); };
    document.head.appendChild(el);
  }));
}

// ─── TOASTS ───────────────────────────────────────────────────────────────────
/**
 * toast(message, type='success', { duration, action: { label, onClick } })
 * type : 'success' | 'error' | 'warning' | 'info'. Texte brut, jamais de HTML.
 * Une erreur reste 8 s, le reste 4 s. Renvoie une fonction qui ferme le toast.
 */
function toast(message, type = 'success', { duration, action } = {}) {
  const box = document.getElementById('toastContainer');
  if (!box || sessionLocked()) return () => {};   // la connexion dit déjà ce qui se passe
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  if (type === 'error') el.setAttribute('role', 'alert');
  el.innerHTML = `${icon({ success: 'check', error: 'alert', warning: 'alert' }[type] || 'info')}<span class="toast-msg"></span>
    ${action ? '<button type="button" class="toast-action"></button>' : ''}
    <button type="button" class="toast-close" aria-label="Fermer">${icon('x', 14)}</button>`;
  el.querySelector('.toast-msg').textContent = _plain(message);
  let timer = null;
  const close = () => { clearTimeout(timer); if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => el.remove(), 180); };
  const arm = () => { const ms = duration ?? (type === 'error' ? 8000 : 4000); if (ms > 0) timer = setTimeout(close, ms); };
  el.querySelector('.toast-close').onclick = close;
  if (action) {
    const b = el.querySelector('.toast-action');
    b.textContent = action.label;
    b.onclick = async () => { b.disabled = true; try { await action.onClick(); } catch (e) { console.error(e); } close(); };
  }
  el.onmouseenter = el.onfocusin = () => clearTimeout(timer);
  el.onmouseleave = arm;
  while (box.children.length >= 3) box.firstElementChild.remove();
  box.appendChild(el);
  arm();
  return close;
}
/** Ancien nom, même usage : showToast(message, type='info', duration). */
function showToast(message, type = 'info', duration) { return toast(message, type, { duration }); }
/** showUndoToast(message, onUndo) : suppression réversible, bouton « Annuler » pendant 8 s. */
function showUndoToast(message, onUndo, duration = 8000) { return toast(message, 'success', { duration, action: { label: 'Annuler', onClick: onUndo } }); }

// ─── DIALOGUES ────────────────────────────────────────────────────────────────
// Le focus entre dans le dialogue, y reste, puis revient au bouton d'origine.
// Échap et clic à côté ferment ; si l'utilisateur a saisi quelque chose, on demande avant.
const _dlgStack = [];   // [{ el, opener }]

function _openOverlay(el, focusEl) {
  if (!_dlgStack.some(d => d.el === el)) _dlgStack.push({ el, opener: document.activeElement });
  delete el.dataset.dirty;
  el.classList.add('open');
  const box = el.querySelector('.modal');
  const touch = matchMedia('(pointer: coarse)').matches;   // évite d'ouvrir le clavier du téléphone
  const first = focusEl || el.querySelector('[autofocus]') || (!touch && [...box.querySelectorAll('input,select,textarea')].find(x => !x.disabled && x.type !== 'hidden' && x.type !== 'file' && x.offsetParent)) || box;
  first.focus({ preventScroll: true });
}
function _closeOverlay(el) {
  if (!el) return;
  el.classList.remove('open');
  delete el.dataset.dirty;
  const i = _dlgStack.findIndex(d => d.el === el);
  if (i === -1) return;
  const [{ opener }] = _dlgStack.splice(i, 1);
  if (opener?.isConnected && opener.focus) opener.focus({ preventScroll: true });
}
const _topOverlay = () => sessionLocked() ? undefined : _dlgStack[_dlgStack.length - 1]?.el;

/** openModal(id) / closeModal(id) : dialogues écrits dans index.html. closeModal() seul ferme showModal. */
function openModal(id) { _openOverlay(document.getElementById(id)); }
function closeModal(id) { _closeOverlay(document.getElementById(id || 'modalDynamic')); }

/** Fermeture à la demande de l'utilisateur : confirme s'il y a une saisie en cours. */
async function requestCloseModal(id) {
  const el = document.getElementById(id || 'modalDynamic');
  if (!el) return;
  if (el.dataset.dirty && !await confirmDialog({ title: 'Fermer sans enregistrer ?', body: 'Ce que vous avez saisi sera perdu.', confirmLabel: 'Fermer sans enregistrer', cancelLabel: 'Continuer la saisie', danger: true })) return;
  _closeOverlay(el);
}

document.addEventListener('input', e => {
  if (['range', 'search', 'file'].includes(e.target.type)) return;
  const o = e.target.closest('.modal-overlay:not(.confirm-overlay)');
  if (o) o.dataset.dirty = '1';
});
document.addEventListener('mousedown', e => { window._dlgDown = e.target; });
document.addEventListener('click', e => {
  // mousedown et click sur le fond : une sélection de texte qui déborde ne ferme rien
  if (e.target.classList?.contains('modal-overlay') && window._dlgDown === e.target) _dismissOverlay(e.target);
});
function _dismissOverlay(el) { if (el._dismiss) el._dismiss(); else requestCloseModal(el.id); }

document.addEventListener('keydown', e => {
  const el = _topOverlay();
  if (!el) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _dismissOverlay(el); return; }
  if (e.key !== 'Tab') return;
  const f = [...el.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.type !== 'hidden' && x.offsetParent);
  if (!f.length) { e.preventDefault(); return; }
  const first = f[0], last = f[f.length - 1], a = document.activeElement;
  if (!el.contains(a) || (e.shiftKey && (a === first || a === el.querySelector('.modal')))) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
}, true);

/**
 * showModal(title, bodyHTML, onConfirm, options)
 * options : { confirmLabel='Enregistrer', cancelLabel='Annuler', danger=false, size='sm'|'md'|'lg', footer=true }
 * onConfirm garde le dialogue ouvert : appeler closeModal() quand c'est réussi. Pendant une promesse, le bouton est bloqué.
 * Sans onConfirm : un seul bouton « Fermer ». Ancien 4e argument true : un seul bouton « OK ».
 */
function showModal(title, bodyHTML, onConfirm, options = {}) {
  const okOnly = options === true;
  const o = { confirmLabel: okOnly ? 'OK' : 'Enregistrer', cancelLabel: 'Annuler', danger: false, size: 'md', footer: true, ...(okOnly || !options ? {} : options) };
  let el = document.getElementById('modalDynamic');
  if (!el) {
    el = document.createElement('div');
    el.className = 'modal-overlay';
    el.id = 'modalDynamic';
    el.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalDynTitle" tabindex="-1">
      <div class="modal-header"><h2 class="modal-title" id="modalDynTitle"></h2><button type="button" class="modal-close" onclick="requestCloseModal()" aria-label="Fermer">${icon('x')}</button></div>
      <div id="modalDynBody"></div>
      <div class="modal-footer" id="modalDynFooter"></div>
    </div>`;
    document.body.appendChild(el);
  }
  el.firstElementChild.className = `modal modal-${o.size}`;
  el.firstElementChild.scrollTop = 0;
  document.getElementById('modalDynTitle').textContent = _plain(title);
  document.getElementById('modalDynBody').innerHTML = bodyHTML;
  initPasswordToggles();
  const footer = document.getElementById('modalDynFooter');
  footer.innerHTML = !o.footer ? ''
    : !onConfirm ? '<button type="button" class="btn" onclick="requestCloseModal()">Fermer</button>'
    : `${okOnly ? '' : '<button type="button" class="btn" data-cancel onclick="requestCloseModal()"></button>'}<button type="button" class="btn ${o.danger ? 'btn-danger-fill' : 'btn-primary'}" id="modalDynConfirmBtn"></button>`;
  const ok = document.getElementById('modalDynConfirmBtn');
  if (ok) {
    ok.textContent = o.confirmLabel;
    if (!okOnly) footer.querySelector('[data-cancel]').textContent = o.cancelLabel;
    ok.onclick = async () => {
      if (ok.getAttribute('aria-busy') === 'true') return;
      ok.setAttribute('aria-busy', 'true');
      try { await onConfirm(); } finally { ok.removeAttribute('aria-busy'); }
    };
  }
  window._dynConfirm = onConfirm;
  _openOverlay(el);
}

/**
 * confirmDialog({ title, body, confirmLabel='Confirmer', cancelLabel='Annuler', danger=false }) → Promise<boolean>
 * body : texte brut (\n accepté). danger : bouton rouge, et le focus part sur « Annuler ».
 */
function confirmDialog({ title, body = '', confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false } = {}) {
  return _askDialog({ title, body, confirmLabel, cancelLabel, danger }).then(v => v === true);
}

/**
 * promptDialog({ title, label, value='', type='text', body, hint, confirmLabel='Enregistrer', required=true }) → Promise<string|null>
 * Remplace prompt(). null si annulé. type : text, date, time, password, textarea…
 */
function promptDialog({ title, label, value = '', type = 'text', body = '', hint = '', confirmLabel = 'Enregistrer', cancelLabel = 'Annuler', required = true } = {}) {
  return _askDialog({ title, body, confirmLabel, cancelLabel, field: { label, value, type, hint, required } });
}

function _askDialog({ title, body, confirmLabel, cancelLabel, danger, field }) {
  return new Promise(resolve => {
    const id = 'ask' + Date.now() + Math.random().toString(36).slice(2, 6);
    const el = document.createElement('div');
    el.className = 'modal-overlay confirm-overlay';
    el.innerHTML = `<form class="modal modal-sm" role="${field ? 'dialog' : 'alertdialog'}" aria-modal="true" aria-labelledby="${id}t" ${body ? `aria-describedby="${id}b"` : ''} tabindex="-1" novalidate>
      <div class="modal-header"><h2 class="modal-title" id="${id}t"></h2></div>
      ${body ? `<p class="confirm-text" id="${id}b"></p>` : ''}
      ${field ? `<div class="field"><label class="field-label" for="${id}f"></label>${field.type === 'textarea' ? `<textarea class="input" id="${id}f" rows="3"></textarea>` : `<input class="input" id="${id}f" type="${field.type}">`}${field.hint ? '<p class="field-hint"></p>' : ''}<p class="field-error">${icon('alert', 14)}Ce champ est obligatoire.</p></div>` : ''}
      <div class="modal-footer"><button type="button" class="btn" data-no></button><button type="submit" class="btn ${danger ? 'btn-danger-fill' : 'btn-primary'}"></button></div>
    </form>`;
    const form = el.firstElementChild, no = el.querySelector('[data-no]'), yes = el.querySelector('[type=submit]'), input = field && el.querySelector('.input');
    el.querySelector('.modal-title').textContent = title || '';
    if (body) el.querySelector('.confirm-text').textContent = body.trim();
    no.textContent = cancelLabel; yes.textContent = confirmLabel;
    if (field) {
      el.querySelector('.field-label').textContent = field.label || '';
      if (field.hint) el.querySelector('.field-hint').textContent = field.hint;
      input.value = field.value ?? '';
      if (body) el.querySelector('.field').style.marginTop = '14px';
    }
    const done = v => { _closeOverlay(el); el.remove(); resolve(v); };
    el._dismiss = no.onclick = () => done(field ? null : false);
    form.onsubmit = e => {
      e.preventDefault();
      if (field?.required && !input.value.trim()) { input.closest('.field').classList.add('has-error'); input.focus(); return; }
      done(field ? input.value : true);
    };
    document.body.appendChild(el);
    if (field) initPasswordToggles();
    _openOverlay(el, input || (danger ? no : yes));
  });
}

// ─── MENUS (details.menu) ─────────────────────────────────────────────────────
// Un seul ouvert à la fois. Placé en fixe, donc jamais coupé par un tableau ou un dialogue.
document.addEventListener('toggle', e => {
  const m = e.target;
  if (!m.matches?.('details.menu') || !m.open) return;
  document.querySelectorAll('details.menu[open]').forEach(x => { if (x !== m) x.open = false; });
  const list = m.querySelector('.menu-list'), r = m.querySelector('summary').getBoundingClientRect();
  Object.assign(list.style, { position: 'fixed', inset: 'auto', top: '0', left: '0' });
  const w = list.offsetWidth, h = list.offsetHeight, start = m.classList.contains('menu-start') !== (document.documentElement.dir === 'rtl');
  const below = r.bottom + 5 + h <= innerHeight - 8 || r.top < h + 13;
  list.style.top = `${Math.max(8, below ? r.bottom + 5 : r.top - 5 - h)}px`;
  list.style.left = `${Math.min(Math.max(8, start ? r.left : r.right - w), innerWidth - w - 8)}px`;
}, true);
const _closeMenus = () => document.querySelectorAll('details.menu[open]').forEach(m => { m.open = false; });
document.addEventListener('click', e => { const m = e.target.closest('details.menu'); if (!m || e.target.closest('.menu-item')) _closeMenus(); });
document.addEventListener('scroll', e => { if (!e.target.closest?.('.menu-list')) _closeMenus(); }, true);
addEventListener('resize', _closeMenus);
document.addEventListener('keydown', e => {
  const m = document.querySelector('details.menu[open]');
  if (!m) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); m.open = false; m.querySelector('summary').focus(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...m.querySelectorAll('.menu-item:not([disabled])')], i = items.indexOf(document.activeElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + items.length) % items.length]?.focus();
}, true);

// ─── RENDEZ-VOUS (actions communes) ───────────────────────────────────────────
// Un seul vocabulaire : le cabinet a posé la date et attend l'accord du patient (« À confirmer »), ou le patient demande (« Demandé »).
const RDV_STATUTS = { 'programmé': 'À confirmer', 'confirmé': 'Confirmé', 'en_attente': 'Demandé', 'arrivé': 'Arrivé', 'en_cours': 'En consultation', 'terminé': 'Terminé', 'annulé': 'Annulé' };
/** statusHTML(statut) : statut de rendez-vous, point et mot. */
function statusHTML(statut) {
  const cls = { 'confirmé': 'ok', 'terminé': 'off', 'en_attente': 'warn', 'programmé': 'warn', 'arrivé': 'info', 'en_cours': 'info', 'annulé': 'off' }[statut] || 'off';
  if (USER?.role === 'patient' && statut === 'programmé') return '<span class="status status-off">Prévu</span>';
  return `<span class="status status-${cls}">${escH(RDV_STATUTS[statut] || statut)}</span>`;
}

/** Ouvre le formulaire de rendez-vous (rdv.js) avec les valeurs à jour du serveur. */
async function openEditRdvModal(rdvId) {
  const rdvs = await api('/api/rdv');
  const rdv = Array.isArray(rdvs) && rdvs.find(x => x.id === rdvId);
  if (!rdv) { toast('Rendez-vous introuvable', 'error'); return; }
  openRdvForm({ rdv });
}

function _showRdvChangedDialog(rdvId, res) {
  const f = (d, h) => parseDate(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (h ? ` à ${h}` : '');
  showModal('Prévenir le patient ?', `
    <dl class="dl dl-row">
      ${res.old_date ? `<div><dt>Ancienne date</dt><dd>${escH(f(res.old_date, res.old_heure))}</dd></div>` : ''}
      <div><dt>Nouvelle date</dt><dd><strong>${escH(f(res.new_date, res.new_heure))}</strong></dd></div>
    </dl>
    <p class="field-hint">Le rendez-vous est déjà déplacé. Vous pouvez envoyer la nouvelle date au patient par e-mail.</p>`, async () => {
    const r = await api(`/api/rdv/${rdvId}/notify-change`, 'POST', { old_date: res.old_date, old_heure: res.old_heure });
    closeModal();
    toast(r.ok ? (r.message || 'E-mail envoyé au patient') : (r.error || "L'e-mail n'a pas pu être envoyé"), r.ok ? 'success' : 'error');
  }, { confirmLabel: "Envoyer l'e-mail", cancelLabel: 'Ne pas prévenir' });
}

function validerRdv(rdvId, statut) {
  return once(`rdv-${rdvId}`, async () => {
    const res = await api(`/api/rdv/${rdvId}/valider`, 'POST', { statut });
    if (!res || res.error) toast(res?.error || "Le rendez-vous n'a pas pu être modifié", 'error');
    else toast(statut === 'annulé' ? 'Rendez-vous annulé' : 'Rendez-vous confirmé');
    showView(currentView);
    loadNotifications();
  });
}

async function deleteRdv(rdvId) {
  if (!await confirmDialog({ title: 'Supprimer ce rendez-vous ?', body: 'Vous pourrez annuler juste après.', confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/rdv/${rdvId}`, 'DELETE');
  if (res && res.error) { toast(res.error, 'error'); return; }
  showView(currentView);
  loadNotifications();
  showUndoToast('Rendez-vous supprimé', async () => {
    await api(`/api/rdv/${rdvId}/restore`, 'POST');
    showView(currentView);
    loadNotifications();
  });
}

// ─── MODIFIER UN PATIENT ──────────────────────────────────────────────────────
async function openEditPatient(pid) {
  let p = window._currentPatient;
  if (p?.id !== pid) {   // jamais la fiche d'un autre
    const live = navToken('edit-patient');
    p = await api(`/api/patients/${encodeURIComponent(pid)}`);
    if (!live()) return;
    if (!p?.id) { toast(p?.error || 'Patient introuvable', 'error'); return; }
  }
  const f = (id, label, value, attrs = '', err = '') => `<div class="field"><label class="field-label" for="${id}">${label}</label><input class="input" id="${id}" value="${escA(value)}" ${attrs}>${err ? `<p class="field-error">${icon('alert', 14)}${err}</p>` : ''}</div>`;
  document.getElementById('modalEditPatientContent').innerHTML = `
    <div class="field-grid">
      ${f('epNom', 'Nom', p.nom, '', 'Entrez le nom.')}${f('epPrenom', 'Prénom', p.prenom, '', 'Entrez le prénom.')}
      ${f('epDdn', 'Date de naissance', p.ddn, 'type="date"')}
      <div class="field"><label class="field-label" for="epSexe">Sexe</label><select class="input" id="epSexe"><option value="">Non renseigné</option><option value="M"${p.sexe === 'M' ? ' selected' : ''}>Masculin</option><option value="F"${p.sexe === 'F' ? ' selected' : ''}>Féminin</option></select></div>
      ${f('epTel', 'Téléphone', p.telephone, 'type="tel"')}${f('epEmail', 'E-mail', p.email, 'type="email"')}
      <div class="field field-wide"><label class="field-label" for="epAntecedents">Antécédents <span class="muted">(un par ligne)</span></label><textarea class="input" id="epAntecedents" rows="3">${escA((p.antecedents || []).join('\n'))}</textarea></div>
      <div class="field field-wide"><label class="field-label" for="epAllergies">Allergies <span class="muted">(une par ligne)</span></label><textarea class="input" id="epAllergies" rows="2">${escA((p.allergies || []).join('\n'))}</textarea></div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn" onclick="requestCloseModal('modalEditPatient')">Annuler</button>
      <button type="button" class="btn btn-primary" onclick="submitEditPatient('${escA(pid)}')">Enregistrer</button>
    </div>`;
  openModal('modalEditPatient');
}

function submitEditPatient(pid) { return once('edit-patient', () => _submitEditPatient(pid)); }
async function _submitEditPatient(pid) {
  const val = id => document.getElementById(id).value.trim();
  const empty = ['epNom', 'epPrenom'].filter(id => { const bad = !val(id); document.getElementById(id).closest('.field').classList.toggle('has-error', bad); return bad; });
  if (empty.length) { document.getElementById(empty[0]).focus(); return false; }
  const lines = id => val(id).split('\n').map(s => s.trim()).filter(Boolean);
  const res = await api(`/api/patients/${pid}`, 'PUT', {
    nom: val('epNom'), prenom: val('epPrenom'), ddn: val('epDdn'), sexe: val('epSexe'), telephone: val('epTel'), email: val('epEmail'),
    antecedents: lines('epAntecedents'), allergies: lines('epAllergies'),
  });
  if (!res.ok) { toast(res.error || "Les modifications n'ont pas pu être enregistrées", 'error'); return false; }
  closeModal('modalEditPatient');
  toast('Patient modifié');
  if (currentPatientId === pid && currentView === 'patient-profile') loadPatient(pid); else loadPatientsSidebar();
}

// ─── NOTIFICATIONS ────────────────────────────────────────────────────────────
async function loadNotifications() {
  const res = await api('/api/notifications');
  if (!Array.isArray(res)) return;   // réseau coupé ou session finie : garder ce qui est affiché
  const notifs = window._notifs = res;
  const unread = notifs.filter(n => !n.lu);
  const cnt = document.getElementById('notifCount');
  cnt.hidden = !unread.length;
  cnt.textContent = unread.length > 99 ? '99+' : unread.length;
  document.getElementById('notifBtn').setAttribute('aria-label', unread.length ? `Notifications, ${unread.length} non lue${unread.length > 1 ? 's' : ''}` : 'Notifications');
  document.getElementById('notifReadAll').style.display = unread.length ? '' : 'none';
  if (USER?.role === 'patient') setNavCount('mes-messages', unread.filter(n => n.type === 'message_medecin').length);
  else if (USER?.role === 'medecin' && !(window._sidebarPatients || []).some(p => 'nb_questions' in p)) setNavCount('questions-medecin', unread.filter(n => n.type === 'question').length);
  document.getElementById('notifList').innerHTML = notifs.map(notifItemHTML).join('')
    || '<div class="empty" style="padding:18px 16px"><p class="empty-title">Aucune notification</p><p class="empty-text">Les demandes et les messages arrivent ici.</p></div>';
}
/** Une notification, cliquable. Sert aussi à « Activité récente ». */
function notifItemHTML(n) {
  return `<button type="button" class="notif-item ${n.lu ? '' : 'unread'}" data-nid="${escA(n.id)}" data-type="${escA(n.type)}" data-pid="${escA(n.patient_id)}"><span class="notif-msg">${escH(stripEmoji(n.message))}</span><span class="notif-time">${escH(fmtWhen(n.date))}</span></button>`;
}
/** fmtWhen('2026-12-26 09:10') → « Aujourd'hui à 09:10 », « Hier », sinon la date. */
function fmtWhen(s) {
  const d = parseDate(s);
  if (isNaN(d)) return s || '';
  const days = Math.round((new Date(todayISO()) - new Date(todayISO(d))) / 86400000);
  const h = /\d{2}:\d{2}/.test(s) ? ` à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : '';
  return (days === 0 ? "Aujourd'hui" : days === 1 ? 'Hier' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })) + h;
}

function _setNotifOpen(open) {
  notifOpen = open;
  document.getElementById('notifPanel').classList.toggle('open', open);
  document.getElementById('notifBtn').setAttribute('aria-expanded', open);
}
function toggleNotifs() { _setNotifOpen(!notifOpen); }
document.addEventListener('click', e => {
  const item = e.target.closest('.notif-item[data-nid]');
  if (item) { handleNotifClick(item.dataset.nid, item.dataset.type, item.dataset.pid); return; }
  if (notifOpen && !e.target.closest('.notif-panel') && !e.target.closest('.notif-btn')) _setNotifOpen(false);
});

async function handleNotifClick(nid, type, pid) {
  _setNotifOpen(false);
  api(`/api/notifications/${nid}/lu`, 'POST').then(loadNotifications);   // ne pas attendre pour naviguer
  if (USER.role === 'medecin') {
    if (type === 'import') return;
    if (type === 'message_patient' && pid) { openMessageModal(pid, '', ''); return; }
    if (!pid) { if (type === 'rdv_urgent' || type === 'rdv_demande') showView('agenda'); return; }
    window._pendingTab = { document_uploaded: 'media', question: 'qst', chirurgie: 'suivi', rdv_urgent: 'rdvp', rdv_demande: 'rdvp', 'rdv_validé': 'rdvp' }[type] || null;
    await loadPatient(pid);
  } else {
    const v = { reponse: 'mes-questions', question: 'mes-questions', message_medecin: 'mes-messages', 'rdv_validé': 'mes-rdv', document_uploaded: 'mes-documents' }[type];
    if (v) showView(v);
  }
}
async function markAllNotifsLu() {
  await Promise.all((window._notifs || []).filter(n => !n.lu).map(n => api(`/api/notifications/${n.id}/lu`, 'POST')));
  loadNotifications();
}
async function clearActivite() {
  if (!await confirmDialog({ title: "Effacer tout l'historique d'activité ?", body: 'Les notifications seront supprimées. Les dossiers ne changent pas.', confirmLabel: 'Effacer', danger: true })) return;
  await api('/api/notifications', 'DELETE');
  loadNotifications();
  showView('dashboard-medecin');
}

// ─── NOTES RAPIDES (gardées dans ce navigateur) ───────────────────────────────
// Une liste par compte. Les notes d'avant, sans propriétaire, vont au premier médecin qui se connecte ici.
const _notesKey = () => `ophtalmo_notes_${USER?.id}`;
function getNotes() {
  const old = localStorage.getItem('ophtalmo_notes');
  if (old && USER) { if (!localStorage.getItem(_notesKey())) localStorage.setItem(_notesKey(), old); localStorage.removeItem('ophtalmo_notes'); }
  try { return JSON.parse(localStorage.getItem(_notesKey()) || '[]'); } catch { return []; }
}
function saveNotes(notes) { localStorage.setItem(_notesKey(), JSON.stringify(notes)); }
function renderNotesList() {
  const notes = getNotes();
  if (!notes.length) return '<p class="muted">Aucune note.</p>';
  return `<ul class="list">${notes.map((n, i) => `
    <li class="list-row"><div class="list-main"><div>${escH(n.text)}</div><div class="list-sub">${escH(n.date)}</div></div>
      <div class="list-end"><button type="button" class="btn btn-quiet btn-icon btn-sm" aria-label="Supprimer la note" title="Supprimer la note" onclick="deleteNote(${i})">${icon('x', 14)}</button></div></li>`).join('')}</ul>`;
}
function addNote() {
  const input = document.getElementById('noteInput'), text = input.value.trim();
  if (!text) return;
  saveNotes([{ text, date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) }, ...getNotes()]);
  input.value = '';
  document.getElementById('notesList').innerHTML = renderNotesList();
}
function deleteNote(i) {
  const before = getNotes();
  saveNotes(before.filter((_, k) => k !== i));
  const draw = () => { const el = document.getElementById('notesList'); if (el) el.innerHTML = renderNotesList(); };
  draw();
  showUndoToast('Note supprimée', () => { saveNotes(before); draw(); });
}

// ─── RECHERCHE GLOBALE ────────────────────────────────────────────────────────
// Patients : filtrés sur place (accents, ordre des mots). Consultations : /api/search.
let _searchTimer = null, _searchSeq = 0;
function globalSearchDebounce() { _drawSearch(); clearTimeout(_searchTimer); _searchTimer = setTimeout(runGlobalSearch, 220); }

function _drawSearch(consults) {
  const q = document.getElementById('globalSearchInput').value.trim(), dd = document.getElementById('globalSearchDropdown');
  if (q.length < 2) { _toggleSearch(false); return; }
  const all = matchPatients(window._sidebarPatients || [], q), pats = all.slice(0, 6);
  const row = (pid, ic, label, sub) => `<button type="button" class="gsd-item" role="option" tabindex="-1" data-pid="${escA(pid)}">${icon(ic)}<span class="gsd-label">${escH(label)}</span><span class="gsd-sub">${escH(sub)}</span></button>`;
  dd.innerHTML = `
    ${pats.length ? `<div class="gsd-group">Patients</div>${pats.map(p => row(p.id, 'user', _ptName(p), fmtDate(p.ddn))).join('')}` : ''}
    ${all.length > 6 ? `<button type="button" class="gsd-item" role="option" tabindex="-1" data-all="1">${icon('users')}<span class="gsd-label">Voir les ${all.length} patients</span></button>` : ''}
    ${consults?.length ? `<div class="gsd-group">Consultations</div>${consults.map(r => row(r.pid, 'file', stripEmoji(r.label), stripEmoji(r.sub))).join('')}` : ''}
    ${!consults ? '<div class="gsd-note">Recherche dans les consultations…</div>' : !pats.length && !consults.length ? `<div class="gsd-note">Aucun résultat pour « ${escH(q)} »</div>` : ''}`;
  dd.querySelector('.gsd-item')?.setAttribute('aria-selected', 'true');
  _toggleSearch(true);
}
async function runGlobalSearch() {
  const q = document.getElementById('globalSearchInput').value.trim(), seq = ++_searchSeq;
  if (q.length < 2) return;
  const res = await api(`/api/search?q=${encodeURIComponent(q.toLowerCase())}`);
  if (seq !== _searchSeq || document.getElementById('globalSearchInput').value.trim() !== q) return;
  _drawSearch(Array.isArray(res) ? res.filter(r => r.type !== 'patient').slice(0, 6) : []);
}
function _toggleSearch(open) {
  document.getElementById('globalSearchDropdown').classList.toggle('open', open);
  document.getElementById('globalSearchInput').setAttribute('aria-expanded', open);
}
function globalSearchKey(e) {
  const dd = document.getElementById('globalSearchDropdown'), items = [...dd.querySelectorAll('.gsd-item')];
  if (e.key === 'Escape') { e.preventDefault(); if (e.target.value) closeGlobalSearch(); else e.target.blur(); return; }
  if (!items.length || !dd.classList.contains('open')) return;
  const i = items.findIndex(x => x.getAttribute('aria-selected') === 'true');
  if (e.key === 'Enter') { e.preventDefault(); items[Math.max(i, 0)].click(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((x, k) => x.setAttribute('aria-selected', k === n));
    items[n].scrollIntoView({ block: 'nearest' });
  }
}
function globalSearchSelect(pid) { closeGlobalSearch(); document.getElementById('globalSearchInput').blur(); loadPatient(pid); }
function closeGlobalSearch() { _searchSeq++; document.getElementById('globalSearchInput').value = ''; _toggleSearch(false); }
document.addEventListener('click', e => {
  const it = e.target.closest('.gsd-item');
  if (it) {
    if (it.dataset.all) { const q = document.getElementById('globalSearchInput').value.trim(); closeGlobalSearch(); _pt.q = q; _showAllPatients = true; showView('patients'); return; }
    globalSearchSelect(it.dataset.pid);
  } else if (!e.target.closest('.global-search-wrap')) _toggleSearch(false);
});
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k' || document.getElementById('globalSearchWrap').hidden || !USER || _topOverlay()) return;
  e.preventDefault();
  const i = document.getElementById('globalSearchInput');
  i.focus(); i.select();
});

// ─── MENU SUR TÉLÉPHONE ET TABLETTE ───────────────────────────────────────────
let _drawerOpener = null;
function toggleMobileSidebar() {
  const open = !document.getElementById('sidebar').classList.contains('mobile-open');
  if (!open) { closeMobileSidebar(); return; }
  _drawerOpener = document.activeElement;
  document.getElementById('sidebar').classList.add('mobile-open');
  document.getElementById('sidebarOverlay').classList.add('open');
  setTimeout(() => document.querySelector('#sidebar .nav-btn[aria-current], #sidebar .nav-btn')?.focus({ preventScroll: true }), 30);
}
function closeMobileSidebar() {
  const s = document.getElementById('sidebar');
  if (!s.classList.contains('mobile-open')) return;
  s.classList.remove('mobile-open');
  document.getElementById('sidebarOverlay').classList.remove('open');
  _drawerOpener?.focus?.({ preventScroll: true });
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || _topOverlay()) return;
  if (typeof closeUserMenu === 'function') closeUserMenu();
  if (notifOpen) { _setNotifOpen(false); document.getElementById('notifBtn').focus(); }
  closeMobileSidebar();
});
