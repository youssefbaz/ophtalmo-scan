// ─── CONNEXION, INSCRIPTION, MOT DE PASSE, CONSENTEMENTS ──────────────────────
// Le balisage est dans templates/index.html (#loginScreen), le style dans portail.css.

const _CONSENT_ITEMS = [
  { key: 'data_processing',     label: 'Utiliser mes données pour me soigner',             desc: 'Vos données médicales servent uniquement à votre suivi.',                                  required: true  },
  { key: 'backup_storage',      label: 'Stocker et sauvegarder mes données',               desc: 'Elles sont chiffrées avant d\'être sauvegardées.',                                          required: true  },
  { key: 'ai_analysis',         label: 'Analyser mes documents avec une IA',               desc: 'L\'IA prépare un brouillon. Votre médecin le vérifie toujours. Vous pouvez refuser.',       required: false },
  { key: 'data_sharing',        label: 'Partager mon dossier avec d\'autres soignants',    desc: 'Seulement avec les médecins qui participent à vos soins.',                                  required: false },
  { key: 'research_anonymized', label: 'Aider la recherche, sans mon nom',                 desc: 'Vos données sont rendues anonymes avant d\'être utilisées.',                                required: false },
];
const _byId = id => document.getElementById(id);

function _launchApp() {
  _byId('loginScreen').style.display = 'none';
  _byId('mainApp').style.display = 'flex';
  initApp();
}

/** Suite commune à toute ouverture de session : thème, mot de passe provisoire, consentements, puis l'application. */
async function startSession(user) {
  USER = user;
  if (user.theme) applyTheme(user.theme);
  if (user.force_password_change) { showAuthPanel('force'); return; }
  await _checkConsent();
}

async function _checkConsent() {
  if (!USER || USER.role !== 'patient' || !USER.patient_id) { _launchApp(); return; }
  const status = await api(`/api/consent/status/${USER.patient_id}`);
  const granted = new Set((status?.consents || []).filter(c => c.granted).map(c => c.consent_type));
  // Un refus facultatif est respecté : on ne redemande que s'il manque un accord obligatoire.
  if (_CONSENT_ITEMS.every(c => !c.required || granted.has(c.key))) { _launchApp(); return; }
  _byId('consentList').innerHTML = _CONSENT_ITEMS.map(c => _consentRow(c, c.required || granted.has(c.key))).join('');
  showAuthPanel('consent');
}
function _consentRow(c, checked) {
  return `<label class="check consent-row"><input type="checkbox" id="consent_${c.key}" ${checked ? 'checked' : ''} ${c.required ? 'disabled' : ''}>
    <span><strong>${c.label}</strong>${c.required ? ' <span class="muted">(nécessaire)</span>' : ''}<span class="consent-desc">${c.desc}</span></span></label>`;
}

async function submitConsent() {
  await _authBusy('panelConsent', async () => {
    for (const c of _CONSENT_ITEMS) {
      const on = _byId(`consent_${c.key}`)?.checked;
      const res = await api(`/api/consent/${on ? 'grant' : 'revoke'}`, 'POST', { patient_id: USER.patient_id, consent_type: c.key });
      if (!res.ok) { _authMsg('consentMsg', 'error', res.error || "Vos choix n'ont pas pu être enregistrés. Réessayez."); return; }
    }
    _launchApp();
  });
}
function acceptAllConsents() {
  _CONSENT_ITEMS.forEach(c => { const el = _byId(`consent_${c.key}`); if (el) el.checked = true; });
  return submitConsent();
}

// ── Afficher ou masquer un mot de passe ──
function initPasswordToggles() {
  document.querySelectorAll('input[type="password"]:not([data-pw-init])').forEach(input => {
    input.dataset.pwInit = '1';
    const wrap = document.createElement('div');
    wrap.className = 'pw-wrap';
    input.replaceWith(wrap);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    const draw = () => {
      const hidden = input.type === 'password';
      btn.innerHTML = icon(hidden ? 'eye' : 'eye-off');
      btn.title = hidden ? 'Afficher le mot de passe' : 'Masquer le mot de passe';
      btn.setAttribute('aria-label', btn.title);
    };
    btn.onclick = () => { input.type = input.type === 'password' ? 'text' : 'password'; draw(); };
    draw();
    wrap.append(input, btn);
    if (input.dataset.pwRules) _drawPwHint(input);
  });
}

// ── Règles du mot de passe (les mêmes que le serveur) ──
const _PW_RULES = [
  [pw => pw.length >= 12, '12 caractères'],
  [pw => /[A-Z]/.test(pw), 'une majuscule'],
  [pw => /[a-z]/.test(pw), 'une minuscule'],
  [pw => /\d/.test(pw), 'un chiffre'],
  [pw => /[!@#$%^&*()\-_=+\[\]{};:'",.<>/?`~\\|]/.test(pw), 'un signe comme\u00a0!\u00a0ou\u00a0@'],
];
function _pwMissing(pw) { return _PW_RULES.filter(([ok]) => !ok(pw || '')).map(([, label]) => label); }
function _validatePasswordFrontend(pw) {
  const miss = _pwMissing(pw);
  return miss.length ? `Il manque dans le mot de passe : ${miss.join(', ')}.` : null;
}
/** <input data-pw-rules="idDeLAide"> : l'aide dit ce qui manque, au fil de la saisie. */
function _drawPwHint(input) {
  const hint = _byId(input.dataset.pwRules);
  if (!hint) return;
  const miss = _pwMissing(input.value);
  hint.innerHTML = !miss.length ? `<span class="status status-ok">${icon('check', 14)}Mot de passe conforme</span>`
    : `${input.value ? 'Il manque' : 'Il faut'} ${escH(miss.join(', '))}.`;
}
document.addEventListener('input', e => { if (e.target.dataset?.pwRules) _drawPwHint(e.target); });

// ── Panneaux ──
function showAuthPanel(panel) {
  document.querySelectorAll('.auth-panel').forEach(el => { el.hidden = el.id.toLowerCase() !== 'panel' + panel; });
  document.querySelectorAll('.auth-msg').forEach(el => { el.hidden = true; el.textContent = ''; });
  const screen = _byId('loginScreen');
  screen.style.display = 'flex';
  _byId('mainApp').style.display = 'none';
  screen.scrollTop = 0;
  if (panel !== 'totp') _pendingLoginCredentials = null;
  if (panel === 'register') { setRegRole('patient'); setPatientRegMethod('free'); }
  if (panel === 'totp') setTotpMode(false);
  const first = _byId('panel' + panel[0].toUpperCase() + panel.slice(1))?.querySelector('input:not([type=hidden]):not([type=radio]):not([type=checkbox])');
  if (first && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
}

function _authMsg(elId, type, text) {
  const el = _byId(elId);
  el.className = `auth-msg notice notice-${type === 'success' ? 'ok' : 'alert'}`;
  el.innerHTML = `${icon(type === 'success' ? 'check' : 'alert')}<div>${escH(text)}</div>`;
  el.hidden = false;
}
/** Bloque le bouton principal du panneau pendant l'envoi (pas de double envoi). */
async function _authBusy(panelId, fn) {
  const btn = _byId(panelId).querySelector('[data-submit]');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { btn.removeAttribute('aria-busy'); }
}

function setLoginRole(role, btn) {
  document.querySelectorAll('.role-tab').forEach(b => {
    b.classList.toggle('active', b === btn);
    b.setAttribute('aria-pressed', b === btn);
  });
}
// Adresses /medecin et /patient : le choix est déjà fait. Côté médecin, l'administrateur crée les comptes.
(function initLoginPortal() {
  const path = window.location.pathname.replace(/\/$/, '');
  if (path !== '/medecin' && path !== '/patient') return;
  setLoginRole(path.slice(1), document.querySelector(`.role-tab[data-role="${path.slice(1)}"]`));
  document.querySelector('.role-tabs').hidden = true;
  if (path === '/medecin') _byId('authRegisterLink').hidden = true;
  else _byId('regRoleSeg').hidden = true;
})();

// ── Connexion ──
let _pendingLoginCredentials = null;   // gardés en mémoire le temps du code de vérification

async function _afterLogin(res) {
  _pendingLoginCredentials = null;
  _byId('loginPass').value = '';
  const me = await api('/me');
  await startSession({ ...res, ...me, force_password_change: !!(res.force_password_change || me.force_password_change) });
}

async function doLogin() {
  const username = _byId('loginUser').value.trim(), password = _byId('loginPass').value;
  if (!username || !password) { _authMsg('loginError', 'error', 'Entrez votre identifiant et votre mot de passe.'); return; }
  const role = document.querySelector('.role-tab.active')?.dataset.role || 'medecin';
  await _authBusy('panelLogin', async () => {
    const res = await api('/login', 'POST', { username, password, role });
    if (res.ok) { await _afterLogin(res); return; }
    if (res.totp_required) {
      showAuthPanel('totp');
      _pendingLoginCredentials = { username, password, role };
      _byId('loginPass').value = '';
      return;
    }
    _authMsg('loginError', 'error', res.error || 'Identifiant ou mot de passe incorrect.');
  });
}

let _totpBackup = false;
function setTotpMode(backup) {
  _totpBackup = backup;
  const input = _byId('totpCode');
  input.value = '';
  input.maxLength = backup ? 9 : 6;
  input.inputMode = backup ? 'text' : 'numeric';
  _byId('totpLabel').textContent = backup ? 'Code de secours' : 'Code à 6 chiffres';
  _byId('totpHelp').textContent = backup
    ? 'Entrez un des codes de secours que vous avez gardés, par exemple A3F2-9E1B. Chaque code sert une seule fois.'
    : "Ouvrez votre application d'authentification et recopiez le code affiché.";
  _byId('totpModeBtn').textContent = backup ? "Utiliser l'application" : 'Utiliser un code de secours';
  _byId('totpError').hidden = true;
  if (!matchMedia('(pointer: coarse)').matches) input.focus();
}

async function doLoginTotp() {
  if (!_pendingLoginCredentials) { showAuthPanel('login'); return; }
  const input = _byId('totpCode'), token = input.value.replace(/\s/g, '');
  const ok = _totpBackup ? token.replace(/-/g, '').length === 8 : /^\d{6}$/.test(token);
  if (!ok) { _authMsg('totpError', 'error', _totpBackup ? 'Un code de secours a 8 caractères.' : 'Entrez les 6 chiffres du code.'); return; }
  await _authBusy('panelTotp', async () => {
    const res = await api('/login', 'POST', { ..._pendingLoginCredentials, totp_token: token, remember_device: _byId('totpRememberDevice').checked });
    if (res.ok) { await _afterLogin(res); return; }
    _authMsg('totpError', 'error', res.error || 'Ce code ne fonctionne pas.');
    input.value = '';
    input.focus();
  });
}

async function doForcePasswordChange() {
  const current = _byId('forcePwCurrent').value, next = _byId('forcePwNew').value;
  const err = !current ? 'Entrez le mot de passe provisoire.' : _validatePasswordFrontend(next)
    || (next !== _byId('forcePwConfirm').value ? 'Les deux nouveaux mots de passe sont différents.' : null);
  if (err) { _authMsg('forcePwMsg', 'error', err); return; }
  await _authBusy('panelForce', async () => {
    const res = await api('/api/change-password', 'POST', { current_password: current, new_password: next });
    if (!res.ok) { _authMsg('forcePwMsg', 'error', res.error || "Le mot de passe n'a pas pu être changé."); return; }
    ['forcePwCurrent', 'forcePwNew', 'forcePwConfirm'].forEach(id => { _byId(id).value = ''; });
    USER.force_password_change = false;
    await _checkConsent();
  });
}

// ── Inscription ──
let _regRole = 'patient', _patientRegMethod = 'free';

function setRegRole(role) {
  _regRole = role;
  _byId('regPatientFields').hidden = role !== 'patient';
  _byId('regMedecinFields').hidden = role !== 'medecin';
  _byId('regTabPatient').setAttribute('aria-pressed', role === 'patient');
  _byId('regTabMedecin').setAttribute('aria-pressed', role === 'medecin');
  _byId('registerSub').textContent = role === 'medecin'
    ? "Un administrateur vérifie chaque demande avant d'ouvrir le compte."
    : 'Pour voir vos rendez-vous et écrire à votre médecin.';
  _byId('registerMsg').hidden = true;
}
function setPatientRegMethod(method) {
  _patientRegMethod = method;
  _byId('regPatSubFree').checked = method === 'free';
  _byId('regPatSubInvite').checked = method === 'invite';
  _byId('regFreeFields').hidden = method !== 'free';
  _byId('regInviteFields').hidden = method !== 'invite';
  _byId('registerMsg').hidden = true;
}

let _doctorSearchDebounce = null;
function debounceSearchDoctor(val) {
  clearTimeout(_doctorSearchDebounce);
  const dd = _byId('regDoctorDropdown');
  if (!val || val.trim().length < 2) { dd.hidden = true; return; }
  _doctorSearchDebounce = setTimeout(async () => {
    const doctors = await api(`/api/doctors/search?q=${encodeURIComponent(val.trim())}`);
    dd.innerHTML = doctorOptionsHTML(doctors);
    dd.hidden = false;
  }, 300);
}
/** Résultats d'une recherche de médecin : boutons .pick-doctor avec data-id et data-name. */
function doctorOptionsHTML(list) {
  if (!Array.isArray(list)) return `<p class="pick-empty">${escH(list?.error || "La recherche n'a pas abouti.")}</p>`;
  if (!list.length) return '<p class="pick-empty">Aucun médecin à ce nom.</p>';
  return list.map(d => { const name = drLabel(`${d.prenom || ''} ${d.nom || ''}`); return `<button type="button" class="pick-doctor" data-id="${escA(d.id)}" data-name="${escA(name)}">${escH(name)}${d.medecin_code ? `<span class="muted">${escH(d.medecin_code)}</span>` : ''}</button>`; }).join('');
}
/** « Jean Dr. Martin », « Dr. Martin », « Martin » → « Dr Jean Martin », « Dr Martin ». */
function drLabel(name) {
  const n = String(name || '').replace(/\bdr\b\.?\s*/gi, '').replace(/\s+/g, ' ').trim();
  return n ? `Dr ${n}` : 'Médecin';
}
document.addEventListener('click', e => {
  const b = e.target.closest('#regDoctorDropdown .pick-doctor');
  if (b) selectDoctor(b.dataset.id, b.dataset.name);
});
function selectDoctor(id, name) {
  _byId('regDoctorId').value = id;
  _byId('regDoctorSearch').value = '';
  _byId('regDoctorSearch').hidden = true;
  _byId('regDoctorDropdown').hidden = true;
  _byId('regDoctorSelectedName').textContent = name;
  _byId('regDoctorSelected').hidden = false;
}
function clearDoctorSelection() {
  _byId('regDoctorId').value = '';
  _byId('regDoctorSelected').hidden = true;
  _byId('regDoctorSearch').hidden = false;
  _byId('regDoctorSearch').focus();
}

let _inviteDebounce = null;
function debounceCheckInvite(val) {
  clearTimeout(_inviteDebounce);
  const msg = _byId('regInviteMsg');
  if (!val.trim()) { msg.textContent = "Le lien de l'e-mail remplit ce champ tout seul."; return; }
  _inviteDebounce = setTimeout(async () => {
    const res = await api(`/api/invite/${encodeURIComponent(val.trim())}`);
    msg.innerHTML = res.ok
      ? `<span class="status status-ok">${icon('check', 14)}Invitation valide pour ${escH(res.prenom)} ${escH(res.nom)}</span>`
      : `<span class="alert-text">${escH(res.error || 'Ce code ne fonctionne pas.')}</span>`;
  }, 500);
}

async function doRegister() {
  const val = id => _byId(id).value.trim();
  const username = val('regUsername'), password = _byId('regPassword').value;
  const fail = m => _authMsg('registerMsg', 'error', m);
  const mail = v => /^\S+@\S+\.\S+$/.test(v);
  let url = '/api/patient-register', body;

  if (_regRole === 'medecin') {
    url = '/api/register-medecin';
    body = { nom: val('regNom'), prenom: val('regPrenom'), email: val('regEmail'), organisation: val('regOrganisation'), date_naissance: _byId('regDateNaissance').value };
    if (!body.nom || !body.prenom) return fail('Entrez votre nom et votre prénom.');
    if (!mail(body.email)) return fail('Entrez une adresse e-mail valide.');
  } else if (_patientRegMethod === 'invite') {
    body = { invite_token: val('regInviteToken') };
    if (!body.invite_token) return fail("Entrez votre code d'invitation.");
  } else {
    body = { nom: val('regPatNom'), prenom: val('regPatPrenom'), ddn: _byId('regPatDdn').value, email: val('regPatEmail'), medecin_id: _byId('regDoctorId').value || '' };
    if (!body.nom || !body.prenom || !body.ddn) return fail('Entrez votre nom, votre prénom et votre date de naissance.');
    if (!mail(body.email)) return fail('Entrez une adresse e-mail valide.');
  }
  if (username.length < 3) return fail("L'identifiant doit avoir au moins 3 caractères.");
  const pwErr = _validatePasswordFrontend(password);
  if (pwErr) return fail(pwErr);
  if (password !== _byId('regPassword2').value) return fail('Les deux mots de passe sont différents.');

  await _authBusy('panelRegister', async () => {
    const res = await api(url, 'POST', { ...body, username, password });
    if (!res.ok) { fail(res.error || "Le compte n'a pas pu être créé."); return; }
    _byId('panelRegister').reset();
    _byId('regDoctorId').value = '';
    showAuthPanel('login');
    setLoginRole(_regRole, document.querySelector(`.role-tab[data-role="${_regRole}"]`));
    _byId('loginUser').value = username;
    _authMsg('loginError', 'success', _regRole === 'medecin'
      ? 'Demande envoyée. Vous pourrez vous connecter quand un administrateur aura ouvert votre compte.'
      : 'Votre compte est créé. Vous pouvez vous connecter.');
  });
}

// ── Mot de passe oublié ──
async function doForgotPassword() {
  const username = _byId('forgotUsername').value.trim();
  if (!username) { _authMsg('forgotMsg', 'error', 'Entrez votre identifiant.'); return; }
  await _authBusy('panelForgot', async () => {
    const res = await api('/api/forgot-password', 'POST', { username });
    if (res.ok && res.email_available === false) _authMsg('forgotMsg', 'error', res.message);
    else if (res.ok) _authMsg('forgotMsg', 'success', 'Si ce compte existe et possède un e-mail, le lien est parti. Regardez aussi dans les courriers indésirables.');
    else _authMsg('forgotMsg', 'error', res.error || "La demande n'a pas pu être envoyée.");
  });
}
async function doResetPassword() {
  const password = _byId('resetPassword').value;
  const err = _validatePasswordFrontend(password) || (password !== _byId('resetPassword2').value ? 'Les deux mots de passe sont différents.' : null);
  if (err) { _authMsg('resetMsg', 'error', err); return; }
  await _authBusy('panelReset', async () => {
    const res = await api('/api/reset-password', 'POST', { token: _byId('resetToken').value, new_password: password });
    if (!res.ok) { _authMsg('resetMsg', 'error', res.error || "Ce lien n'est plus valable."); return; }
    _byId('panelReset').reset();
    window.history.replaceState({}, '', '/');
    showAuthPanel('login');
    _authMsg('loginError', 'success', 'Mot de passe enregistré. Vous pouvez vous connecter.');
  });
}

/** Déconnexion : la page est rechargée pour ne laisser aucune donnée de patient en mémoire. */
async function doLogout() {
  const res = await api('/logout', 'POST');
  if (!res.ok) { toast(res.error || "La déconnexion n'a pas abouti. Réessayez.", 'error'); return; }
  window.location.replace(window.location.pathname);
}
