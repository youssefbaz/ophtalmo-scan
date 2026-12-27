// ─── MENU DU COMPTE ───────────────────────────────────────────────────────────
function toggleUserMenu(e) {
  e.stopPropagation();
  const menu = _byId('userMenu'), open = !menu.classList.contains('open');
  menu.classList.toggle('open', open);
  _byId('accountBtn').setAttribute('aria-expanded', open);
  if (!open || !USER?.last_login_at || _byId('userMenuLastLogin')) return;
  menu.insertAdjacentHTML('afterbegin', `<div class="menu-note" id="userMenuLastLogin">Connexion précédente : ${escH(fmtWhen(USER.last_login_at).toLowerCase())}${USER.last_login_ip ? `<br>Adresse IP ${escH(USER.last_login_ip)}` : ''}</div><hr>`);
}
function closeUserMenu() {
  _byId('userMenu').classList.remove('open');
  _byId('accountBtn').setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', e => { if (!e.target.closest('.user-menu') && !e.target.closest('.topbar-user')) closeUserMenu(); });

// ─── TÉLÉCHARGEMENTS ──────────────────────────────────────────────────────────
async function _downloadFile(url, filename) {
  try {
    const r = await fetch(url, { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!r.ok) { if ([401, 403].includes(r.status) && !await checkSession()) return; const err = await r.json().catch(() => ({})); toast(err.error || "Le fichier n'a pas pu être préparé.", 'error'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch { toast("Connexion impossible. Le fichier n'a pas été téléchargé.", 'error'); }
}
function downloadPatientPDF(pid) { toast('Préparation du PDF', 'info', { duration: 2500 }); return _downloadFile(`/api/patients/${pid}/pdf`, `patient_${pid}.pdf`); }
function downloadOrdonnancePDF(pid, oid) { return _downloadFile(`/api/patients/${pid}/ordonnances/${oid}/pdf`, `ordonnance_${oid}.pdf`); }
function exportPatientsCSV() { return _downloadFile('/api/patients/export-csv', `patients_${todayISO()}.csv`); }

// ─── COMPTE-RENDU PRÉPARÉ PAR L'IA ────────────────────────────────────────────
// Un brouillon : le médecin le relit et le corrige avant de l'enregistrer, de le copier ou de l'imprimer.
async function generateConsultationSummary(pid, hid = '') {
  const loading = `<div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}L'IA prépare un brouillon</div>${skeletonHTML(5)}</div>`;
  const live = navToken('summary');
  showModal('Compte-rendu de consultation', loading, null, { size: 'lg' });
  const mine = _byId('modalDynBody').firstElementChild;
  const [res, patient] = await Promise.all([
    api(`/api/patients/${pid}/consultation-summary`, 'POST', hid ? { historique_id: hid } : {}), api(`/api/patients/${pid}`)]);
  if (!live() || !mine.isConnected || !mine.offsetParent) return;   // dialogue fermé, ou remplacé par un autre
  const body = _byId('modalDynBody');
  if (!res.ok || !res.summary) {
    const retry = !res.consent_required && res.temporary !== false;
    body.innerHTML = `<div class="empty"><h3 class="empty-title">${res.consent_required ? "Le patient n'a pas donné son accord pour l'IA" : "Le brouillon n'a pas pu être préparé"}</h3><p class="empty-text">${res.consent_required ? 'Il peut le donner depuis son espace : Paramètres, puis Consentements.' : escH(res.error || 'Réessayez dans quelques minutes.')}</p>${retry ? `<button type="button" class="btn" id="summaryRetry">${icon('refresh', 15)}Réessayer</button>` : ''}</div>`;
    if (retry) _byId('summaryRetry').onclick = () => generateConsultationSummary(pid, hid);
    return;
  }
  const visits = (patient?.historique || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const visit = hid ? visits.find(h => h.id === hid) : visits[0];
  const text = stripMarkdown(res.summary);
  showModal('Compte-rendu de consultation', `
    <div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div>
      <div class="field"><label class="field-label" for="summaryText">${escH(_ptName(patient || {}))}${visit ? `, consultation du ${fmtDate(visit.date)}` : ''}</label><textarea class="input" id="summaryText" rows="16">${escA(text)}</textarea></div>
      <label class="check"><input type="checkbox" id="summaryRead"><span>J'ai relu et corrigé ce texte</span></label></div>
    <div class="btn-group spaced"><button type="button" class="btn" id="summaryCopyBtn">${icon('copy', 15)}Copier</button><button type="button" class="btn" id="summaryPrintBtn">${icon('print', 15)}Imprimer</button></div>`,
  () => _saveSummary(pid, visit), { size: 'lg', confirmLabel: 'Ajouter aux notes', cancelLabel: 'Fermer' });
  const save = _byId('modalDynConfirmBtn'), read = _byId('summaryRead');
  save.disabled = true;
  save.title = 'Relisez le texte, puis cochez la case';
  read.onchange = () => { save.disabled = !read.checked || !visit; };
  _byId('summaryText').addEventListener('input', () => { read.checked = false; save.disabled = true; });
  _byId('summaryCopyBtn').onclick = e => copyText(_byId('summaryText').value, e.currentTarget);
  _byId('summaryPrintBtn').onclick = () => _printSummary(_byId('summaryText').value, patient || {}, visit);
}
function stripMarkdown(s) { return stripEmoji(String(s || '')).replace(/^#{1,6}\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[*•]\s+/gm, '- ').replace(/^-{3,}$/gm, '').replace(/\n{3,}/g, '\n\n').trim(); }

async function _saveSummary(pid, visit) {
  const field = _byId('summaryText');
  // L'API remplace toute la consultation : on repart de sa version à jour.
  const fresh = (await api(`/api/patients/${pid}`))?.historique?.find(h => h.id === visit?.id);
  if (!fresh) { toast("La consultation n'a pas été retrouvée. Rien n'a été enregistré.", 'error'); return; }
  const notes = [fresh.notes, `Compte-rendu du ${fmtDate(todayISO())}\n${field.value.trim()}`].filter(Boolean).join('\n\n');
  if (notes.length > 3000) { toast(`Les notes dépasseraient 3000 caractères (${notes.length}). Raccourcissez le texte.`, 'error'); return; }
  const res = await api(`/api/patients/${pid}/historique/${fresh.id}`, 'PUT', { ...fresh, notes });
  if (!res.ok) { toast(res.error || "Le compte-rendu n'a pas pu être enregistré.", 'error'); return; }
  if (field.isConnected) closeModal();
  toast('Compte-rendu ajouté aux notes de la consultation');
  if (currentView === 'patient-profile' && currentPatientId === pid) loadPatient(pid);
}

function _printSummary(text, patient, visit) {
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) { toast('Le navigateur a bloqué la fenêtre. Autorisez les fenêtres pour ce site.', 'error'); return; }
  const age = _ptAge(patient.ddn);
  w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Compte-rendu, ${escH(_ptName(patient))}</title><style>
    @font-face { font-family: Geist; src: url('/static/fonts/geist-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; }
    @page { size: A4; margin: 20mm; } body { max-width: 680px; margin: 32px auto; font: 11pt/1.55 Geist, Arial, sans-serif; color: #17191d; }
    header { display: flex; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid #17191d; } h1 { font-size: 17pt; margin: 24px 0 4px; } p { margin: 0 0 4px; }
    .t { margin-top: 20px; white-space: pre-line; } .s { margin-top: 56px; text-align: end; } footer { margin-top: 48px; padding-top: 8px; border-top: 1px solid #ccc; color: #555; font-size: 9pt; }
    @media print { body { margin: 0; } }</style></head><body>
    <header><strong>${escH(drLabel(`${USER.prenom || ''} ${USER.nom || ''}`))}</strong><span>${fmtDateLong(todayISO())}</span></header>
    <h1>Compte-rendu de consultation</h1>
    <p>${escH(_ptName(patient))}${patient.ddn ? `, ${fmtDate(patient.ddn)}` : ''}${age !== null ? ` (${age} ans)` : ''}. Dossier ${escH(patient.id)}.</p>${visit ? `<p>Consultation du ${fmtDate(visit.date)}</p>` : ''}
    <div class="t">${escH(text)}</div><p class="s">Signature du médecin</p>
    <footer>Texte préparé avec l'aide d'une IA. À relire et à signer par le médecin.</footer></body></html>`);
  w.document.close();
  w.onload = () => w.print();
}

// ─── PATIENTS SANS MÉDECIN ────────────────────────────────────────────────────
async function renderUnassignedPatients(c) {
  const rows = await api('/api/patients/unassigned');
  const head = `<header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">Patients sans médecin</h1><p class="page-meta">Ils se sont inscrits sans choisir de médecin. Prenez en charge ceux que vous suivez.</p></div></div></header>`;
  if (!Array.isArray(rows)) { c.innerHTML = `${head}<div class="empty"><h2 class="empty-title">La liste n'a pas pu être chargée</h2><p class="empty-text">Vérifiez votre connexion, puis réessayez.</p><button type="button" class="btn" onclick="showView(currentView)">${icon('refresh', 15)}Réessayer</button></div>`; return; }
  if (!rows.length) { c.innerHTML = `${head}<div class="empty"><h2 class="empty-title">Aucun patient en attente</h2><p class="empty-text">Tous les patients inscrits ont un médecin.</p><button type="button" class="btn" onclick="showView('patients')">Voir mes patients</button></div>`; return; }
  c.innerHTML = `${head}<div class="table-wrap"><table class="table table-stack adm-table"><thead><tr><th scope="col">Nom</th><th scope="col">Naissance</th><th scope="col">Téléphone</th><th scope="col">Compte</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map(p => `<tr data-pid="${escA(p.id)}"><td data-label="Nom" class="wrap"><div><strong>${escH(p.nom)}</strong> ${escH(p.prenom)}</div></td><td class="num" data-label="Naissance">${fmtDate(p.ddn) || _none}</td><td class="num" data-label="Téléphone">${escH(p.telephone) || _none}</td><td data-label="Compte">${p.has_account ? escH(p.username) : '<span class="muted">Aucun</span>'}</td><td class="cell-actions"><button type="button" class="btn btn-sm" onclick="claimPatient('${escA(p.id)}')">Prendre en charge</button></td></tr>`).join('')}</tbody></table></div>`;
}
async function claimPatient(pid) {
  const res = await api(`/api/patients/${pid}/claim`, 'POST');
  if (!res.ok) { toast(res.error || "Le patient n'a pas pu être ajouté.", 'error'); return; }
  toast('Patient ajouté à votre liste', 'success', { action: { label: 'Ouvrir', onClick: () => loadPatient(pid) } });
  if (currentView === 'unassigned-patients') showView(currentView);
}

// ─── PARAMÈTRES ───────────────────────────────────────────────────────────────
// Clé = texte français, comme dans i18n.js. Ces traductions ne servent qu'ici.
const _SET_TR = {
  en: { 'Profil': 'Profile', 'Notifications': 'Notifications', 'Apparence': 'Appearance', 'Langue': 'Language', 'Consentements': 'Consents', 'Mes données': 'My data',
    'Prénom': 'First name', 'Identifiant': 'Username', 'E-mail': 'Email', 'Code médecin': 'Doctor code', 'Enregistrer': 'Save', 'Mot de passe': 'Password',
    'Mot de passe actuel': 'Current password', 'Nouveau mot de passe': 'New password', 'Répétez le nouveau mot de passe': 'Repeat the new password', 'Changer le mot de passe': 'Change password',
    'Vérification en deux étapes': 'Two-step verification', 'Clair': 'Light', 'Sombre': 'Dark', 'Contraste élevé': 'High contrast', 'Fond blanc': 'White background', 'Fond foncé, pour une pièce peu éclairée': 'Dark background, for a dim room', 'Noir et blanc, traits marqués': 'Black and white, strong lines',
    'Pour changer ces informations, demandez au cabinet.': 'To change this information, ask the practice.', 'Exporter mes patients en CSV': 'Export my patients as CSV',
    'Le menu, les paramètres et la liste des patients sont traduits. Le reste est en français.': 'The menu, settings and patient list are translated. The rest is in French.', 'Sections des paramètres': 'Settings sections', 'Le choix est gardé sur votre compte.': 'Your choice is saved to your account.' },
  ar: { 'Profil': 'الملف الشخصي', 'Notifications': 'الإشعارات', 'Apparence': 'المظهر', 'Langue': 'اللغة', 'Consentements': 'الموافقات', 'Mes données': 'بياناتي',
    'Prénom': 'الاسم الشخصي', 'Identifiant': 'اسم المستخدم', 'E-mail': 'البريد الإلكتروني', 'Code médecin': 'كود الطبيب', 'Enregistrer': 'حفظ', 'Mot de passe': 'كلمة المرور',
    'Mot de passe actuel': 'كلمة المرور الحالية', 'Nouveau mot de passe': 'كلمة المرور الجديدة', 'Répétez le nouveau mot de passe': 'أعد كتابة كلمة المرور الجديدة', 'Changer le mot de passe': 'تغيير كلمة المرور',
    'Vérification en deux étapes': 'التحقق بخطوتين', 'Clair': 'فاتح', 'Sombre': 'داكن', 'Contraste élevé': 'تباين عال', 'Fond blanc': 'خلفية بيضاء', 'Fond foncé, pour une pièce peu éclairée': 'خلفية داكنة لغرفة خافتة الإضاءة', 'Noir et blanc, traits marqués': 'أبيض وأسود بخطوط واضحة',
    'Pour changer ces informations, demandez au cabinet.': 'لتغيير هذه المعلومات اتصل بالعيادة.', 'Exporter mes patients en CSV': 'تصدير مرضاي CSV',
    'Le menu, les paramètres et la liste des patients sont traduits. Le reste est en français.': 'القائمة والإعدادات وقائمة المرضى مترجمة. الباقي بالفرنسية.', 'Sections des paramètres': 'أقسام الإعدادات', 'Le choix est gardé sur votre compte.': 'يُحفظ اختيارك في حسابك.' },
};
const ts = k => _SET_TR[_currentLang]?.[k] || t(k);

let _setTab = 'profil', _setProfile = null;
const _SET_SECTIONS = {
  profil:        { label: 'Profil',        draw: _setProfil },
  securite:      { label: 'Sécurité',      draw: _setSecurite },
  notifications: { label: 'Notifications', draw: _setNotifications, roles: ['medecin', 'patient'] },
  apparence:     { label: 'Apparence',     draw: _setApparence },
  langue:        { label: 'Langue',        draw: _setLangue },
  consentements: { label: 'Consentements', draw: _setConsentements, roles: ['patient'] },
  donnees:       { label: 'Mes données',   draw: _setDonnees, roles: ['medecin'] },
};

async function renderSettings(c) {
  closeUserMenu();
  const head = `<header class="page-head"><h1 class="page-title">${t('Paramètres')}</h1></header>`;
  const profile = await api('/api/settings/profile');
  if (!profile?.username) { c.innerHTML = `${head}<div class="empty"><h2 class="empty-title">Les paramètres n'ont pas pu être chargés</h2><p class="empty-text">Vérifiez votre connexion, puis réessayez.</p><button type="button" class="btn" onclick="showView('settings')">${icon('refresh', 15)}Réessayer</button></div>`; return; }
  _setProfile = profile;
  const shown = Object.entries(_SET_SECTIONS).filter(([, s]) => !s.roles || s.roles.includes(USER.role));
  if (!shown.some(([k]) => k === _setTab)) _setTab = 'profil';
  c.innerHTML = `${head}<div class="set-layout">
    <nav class="set-nav" aria-label="${ts('Sections des paramètres')}">${shown.map(([k, s]) => `<button type="button" data-set="${k}"${k === _setTab ? ' aria-current="true"' : ''}>${ts(s.label)}</button>`).join('')}</nav>
    <div class="set-body" id="setBody"></div></div>`;
  c.querySelector('.set-nav').onclick = e => {
    const b = e.target.closest('[data-set]');
    if (!b) return;
    _setTab = b.dataset.set;
    c.querySelectorAll('[data-set]').forEach(x => x === b ? x.setAttribute('aria-current', 'true') : x.removeAttribute('aria-current'));
    b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    _drawSetting();
  };
  await _drawSetting();
}
async function _drawSetting() {
  const box = _byId('setBody');
  if (!box) return;
  const tab = _setTab, html = await _SET_SECTIONS[tab].draw(_setProfile);
  if (tab !== _setTab || !box.isConnected) return;
  box.innerHTML = html;
  initPasswordToggles();
}
const _setHead = (title, intro) => `<h2 class="set-title">${ts(title)}</h2>${intro ? `<p class="set-intro">${intro}</p>` : '<p class="set-intro"></p>'}`;
const _setField = (id, label, value, attrs = '') => `<div class="field"><label class="field-label" for="${id}">${ts(label)}</label><input class="input" id="${id}" value="${escA(value)}" ${attrs}></div>`;
const _setMsg = id => `<div id="${id}" class="auth-msg" role="alert" hidden></div>`;

// ── Profil ──
function _setProfil(p) {
  if (USER.role === 'patient') return `${_setHead('Profil', ts('Pour changer ces informations, demandez au cabinet.'))}
    <dl class="dl dl-row"><div><dt>${ts('Nom')}</dt><dd>${escH(p.nom) || _none}</dd></div><div><dt>${ts('Prénom')}</dt><dd>${escH(p.prenom) || _none}</dd></div><div><dt>${ts('Identifiant')}</dt><dd>${escH(p.username)}</dd></div>${p.email ? `<div><dt>${ts('E-mail')}</dt><dd>${escH(p.email)}</dd></div>` : ''}</dl>`;
  return `${_setHead('Profil', p.medecin_code ? `${ts('Code médecin')} : <strong>${escH(p.medecin_code)}</strong>` : '')}
    <form onsubmit="settingsApply();return false" novalidate>
      <div class="field-grid">${_setField('sPrenom', 'Prénom', p.prenom, 'autocomplete="given-name"')}${_setField('sNom', 'Nom', p.nom, 'autocomplete="family-name"')}
      ${_setField('sUsername', 'Identifiant', p.username, 'autocomplete="username" autocapitalize="none" spellcheck="false"')}${_setField('sEmail', 'E-mail', p.email, 'type="email" autocomplete="email"')}</div>
      ${_setMsg('settingsProfileMsg')}
      <div class="set-actions"><button type="submit" class="btn btn-primary">${ts('Enregistrer')}</button></div>
    </form>`;
}
async function settingsApply() {
  const v = id => _byId(id).value.trim();
  const body = { nom: v('sNom'), prenom: v('sPrenom'), username: v('sUsername'), email: v('sEmail') };
  if (!body.nom || !body.prenom || body.username.length < 3) { _authMsg('settingsProfileMsg', 'error', 'Entrez un nom, un prénom et un identifiant de 3 caractères au moins.'); return; }
  const res = await api('/api/settings/profile', 'PUT', body);
  if (!res.ok) { _authMsg('settingsProfileMsg', 'error', res.error || "Le profil n'a pas pu être enregistré."); return; }
  Object.assign(_setProfile, body);
  USER.nom = body.nom; USER.prenom = body.prenom;
  _byId('topbarUser').textContent = USER.role === 'medecin' ? drLabel(`${body.prenom} ${body.nom}`) : `${body.prenom} ${body.nom}`;
  _byId('settingsProfileMsg').hidden = true;
  toast(res.warning || 'Profil enregistré', res.warning ? 'warning' : 'success');
}

// ── Sécurité ──
async function _setSecurite(p) {
  const codes = p.totp_enabled ? await api('/api/totp/backup-codes') : null;
  return `${_setHead('Sécurité', '')}
  <section class="section"><h3 class="section-title">${ts('Mot de passe')}</h3>
    <form onsubmit="settingsChangePassword();return false" novalidate>
      <input type="text" autocomplete="username" value="${escA(p.username)}" hidden>
      ${_setField('changePwCurrent', 'Mot de passe actuel', '', 'type="password" autocomplete="current-password"')}
      <div class="field"><label class="field-label" for="changePwNew">${ts('Nouveau mot de passe')}</label><input class="input" type="password" id="changePwNew" autocomplete="new-password" data-pw-rules="changePwHint"><p class="field-hint" id="changePwHint"></p></div>
      ${_setField('changePwNew2', 'Répétez le nouveau mot de passe', '', 'type="password" autocomplete="new-password"')}
      ${_setMsg('changePwMsg')}
      <div class="set-actions"><button type="submit" class="btn btn-primary">${ts('Changer le mot de passe')}</button><button type="button" class="btn btn-quiet" onclick="settingsSendPwReset()">Mot de passe actuel oublié</button></div>
    </form>
  </section>
  <section class="section" id="totpSection"><h3 class="section-title">${ts('Vérification en deux étapes')}</h3>
    ${p.totp_enabled ? `
    <p><span class="status status-ok">${icon('check', 14)}Active</span></p>
    <p class="set-intro spaced">Un code de votre téléphone est demandé à chaque connexion.${codes && 'remaining' in codes ? ` Il vous reste ${codes.remaining} code${codes.remaining > 1 ? 's' : ''} de secours.` : ''}</p>
    <div class="btn-group"><button type="button" class="btn" onclick="settingsRegenBackupCodes()">Créer de nouveaux codes de secours</button><button type="button" class="btn btn-danger" onclick="settingsDisableTotp()">Désactiver</button></div>`
    : `<p class="set-intro">En plus du mot de passe, un code affiché sur votre téléphone. Même si quelqu'un trouve votre mot de passe, il ne peut pas entrer.</p>
    <div id="totpArea"><button type="button" class="btn" id="totpSetupBtn" onclick="settingsSetupTotp()">Activer</button></div>`}
  </section>`;
}
async function settingsChangePassword() {
  const cur = _byId('changePwCurrent').value, next = _byId('changePwNew').value;
  const err = !cur ? 'Entrez votre mot de passe actuel.' : _validatePasswordFrontend(next) || (next !== _byId('changePwNew2').value ? 'Les deux nouveaux mots de passe sont différents.' : null);
  if (err) { _authMsg('changePwMsg', 'error', err); return; }
  const res = await api('/api/change-password', 'POST', { current_password: cur, new_password: next });
  if (!res.ok) { _authMsg('changePwMsg', 'error', res.error || "Le mot de passe n'a pas pu être changé."); return; }
  toast('Mot de passe changé. Vos autres appareils ont été déconnectés.');
  _drawSetting();
}
async function settingsSendPwReset() {
  const email = await promptDialog({ title: 'Recevoir un lien par e-mail', label: "L'e-mail de votre compte", type: 'email', value: _setProfile.email || '', body: "Si l'adresse correspond, vous recevez un lien pour choisir un nouveau mot de passe. Il est valable 2 heures.", confirmLabel: 'Envoyer le lien' });
  if (!email) return;
  const res = await api('/api/settings/request-pw-reset', 'POST', { email: email.trim() });
  toast(res.ok ? res.message : res.error || "Le lien n'a pas pu être envoyé.", res.ok ? 'success' : 'error');
}
let _totpNewCodes = [];
async function settingsSetupTotp() {
  const btn = _byId('totpSetupBtn');
  btn.setAttribute('aria-busy', 'true');
  const res = await api('/api/totp/setup', 'POST', {});
  btn.removeAttribute('aria-busy');
  if (!res.ok) { toast(res.error || "L'activation n'a pas pu commencer.", 'error'); return; }
  _totpNewCodes = res.backup_codes || [];
  _byId('totpArea').innerHTML = `<div class="qr"><img src="${escA(res.qr)}" alt="QR code à scanner avec l'application d'authentification" width="184" height="184"><div>
      <ol><li>Installez une application d'authentification sur votre téléphone, par exemple Google Authenticator ou Authy.</li><li>Scannez ce QR code avec elle.</li><li>Recopiez ici le code à 6 chiffres.</li></ol>
      <details class="spaced"><summary class="link">Je ne peux pas scanner</summary><p class="spaced">Entrez cette clé dans l'application : <span class="secret">${escH(res.secret)}</span></p></details></div></div>
    <form class="inline-form" onsubmit="settingsVerifyTotp();return false" novalidate><div class="field"><label class="field-label" for="totpVerifyToken">Code à 6 chiffres</label><input class="input" id="totpVerifyToken" maxlength="6" inputmode="numeric" autocomplete="one-time-code"></div><button type="submit" class="btn">Vérifier et activer</button></form>${_setMsg('totpSettingsMsg')}`;
  _byId('totpVerifyToken').focus();
}
async function settingsVerifyTotp() {
  const token = _byId('totpVerifyToken').value.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) { _authMsg('totpSettingsMsg', 'error', 'Entrez les 6 chiffres du code.'); return; }
  const res = await api('/api/totp/verify', 'POST', { token });
  if (!res.ok) { _authMsg('totpSettingsMsg', 'error', res.error || 'Ce code ne fonctionne pas.'); return; }
  _setProfile.totp_enabled = USER.totp_enabled = true;
  toast('Vérification en deux étapes activée');
  _showBackupCodes(_totpNewCodes);
  _totpNewCodes = [];
  _drawSetting();
}
/** Les codes ne sont affichés qu'une fois : le serveur n'en garde qu'une empreinte. */
function _showBackupCodes(codes) {
  if (!codes?.length) return;
  showModal('Vos codes de secours', `<p>Si vous perdez votre téléphone, chaque code permet de vous connecter une fois. Gardez-les hors de cet ordinateur. <strong>Ils ne seront plus affichés.</strong></p>
    <ul class="codes">${codes.map(c => `<li>${escH(c)}</li>`).join('')}</ul>
    <div class="btn-group"><button type="button" class="btn" data-copy="${escA(codes.join('\n'))}">${icon('copy', 15)}Copier</button><button type="button" class="btn" id="codesSave">${icon('download', 15)}Télécharger</button></div>`,
  () => closeModal(), { confirmLabel: 'Je les ai notés', cancelLabel: 'Fermer' });
  _byId('codesSave').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`Codes de secours OphtalmoScan, ${_setProfile.username}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
    a.download = 'codes-de-secours-ophtalmoscan.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
function settingsDisableTotp() {
  showModal('Désactiver la vérification en deux étapes ?', `<p class="help-lead">Votre compte ne sera plus protégé que par le mot de passe. Vos codes de secours seront effacés.</p>
    ${_setField('totpDisablePw', 'Mot de passe actuel', '', 'type="password" autocomplete="current-password"')}${_setField('totpDisableToken', "Code à 6 chiffres de l'application", '', 'maxlength="6" inputmode="numeric" autocomplete="one-time-code"')}${_setMsg('totpDisableMsg')}`,
  async () => {
    const password = _byId('totpDisablePw').value, token = _byId('totpDisableToken').value.trim();
    if (!password || !token) { _authMsg('totpDisableMsg', 'error', 'Entrez le mot de passe et le code.'); return; }
    const res = await api('/api/totp/disable', 'POST', { password, token });
    if (!res.ok) { _authMsg('totpDisableMsg', 'error', res.error || "La désactivation n'a pas abouti."); return; }
    closeModal();
    _setProfile.totp_enabled = USER.totp_enabled = false;
    toast('Vérification en deux étapes désactivée');
    _drawSetting();
  }, { danger: true, confirmLabel: 'Désactiver', size: 'sm' });
}
async function settingsRegenBackupCodes() {
  const password = await promptDialog({ title: 'Créer de nouveaux codes de secours', label: ts('Mot de passe actuel'), type: 'password', body: 'Les anciens codes ne fonctionneront plus.', confirmLabel: 'Créer les codes' });
  if (!password) return;
  const res = await api('/api/totp/backup-codes/regenerate', 'POST', { password });
  if (!res.ok) { toast(res.error || "Les codes n'ont pas pu être créés.", 'error'); return; }
  _showBackupCodes(res.backup_codes);
  _drawSetting();
}

// ── Notifications ──
function _setNotifications() {
  if (USER.role === 'patient') return `${_setHead('Notifications', 'La cloche, en haut de la page, montre les réponses et les messages du cabinet.')}
    <section class="section"><h3 class="section-title">Vous pouvez aussi recevoir un e-mail</h3><ul class="prepare"><li>quand le médecin vous envoie un message</li><li>quand un rendez-vous est confirmé ou déplacé</li><li>la veille d'un rendez-vous</li></ul>
    <p class="muted spaced">Votre adresse a changé ? Prévenez le cabinet.</p></section>`;
  return `${_setHead('Notifications', 'La cloche, en haut de la page, réunit les demandes, les questions et les documents de vos patients.')}
    <section class="section"><h3 class="section-title">Rappels de rendez-vous</h3><p class="set-intro">Envoie un e-mail à chaque patient attendu demain. Un patient déjà prévenu ne reçoit rien de plus.</p><button type="button" class="btn" onclick="triggerEmailReminders()">${icon('mail', 15)}Envoyer les rappels de demain</button></section>
    <section class="section"><h3 class="section-title">Historique</h3><div class="btn-group"><button type="button" class="btn" onclick="markAllNotifsLu()">Tout marquer comme lu</button><button type="button" class="btn btn-danger" onclick="settingsClearNotifs()">Effacer les notifications</button></div></section>`;
}
async function settingsClearNotifs() {
  if (!await confirmDialog({ title: 'Effacer toutes les notifications ?', body: 'Les dossiers, les messages et les demandes ne changent pas.', confirmLabel: 'Effacer', danger: true })) return;
  const res = await api('/api/notifications', 'DELETE');
  if (!res.ok) { toast(res.error || "Les notifications n'ont pas pu être effacées.", 'error'); return; }
  loadNotifications();
  toast('Notifications effacées');
}

// ── Apparence et langue ──
function _setApparence() {
  const cur = { dark: 'dark', minuit: 'dark', contrast: 'contrast' }[localStorage.getItem('ophtalmo_theme')] || 'light';
  const opt = (id, label, desc) => `<label class="option"><input type="radio" name="theme" value="${id}"${cur === id ? ' checked' : ''} onchange="applyTheme('${id}', true)"><span class="swatch sw-${id}" aria-hidden="true"><i></i><b></b></span><span><strong>${ts(label)}</strong><small>${ts(desc)}</small></span></label>`;
  return `${_setHead('Apparence', ts('Le choix est gardé sur votre compte.'))}<div role="radiogroup" aria-label="${ts('Apparence')}">${opt('light', 'Clair', 'Fond blanc')}${opt('dark', 'Sombre', 'Fond foncé, pour une pièce peu éclairée')}${opt('contrast', 'Contraste élevé', 'Noir et blanc, traits marqués')}</div>`;
}
function _setLangue() {
  return `${_setHead('Langue', ts('Le menu, les paramètres et la liste des patients sont traduits. Le reste est en français.'))}<div role="radiogroup" aria-label="${ts('Langue')}">${[['fr', 'Français'], ['en', 'English'], ['ar', 'العربية']].map(([c, l]) => `<label class="option"><input type="radio" name="lang" value="${c}"${_currentLang === c ? ' checked' : ''} onchange="applyLang('${c}')"><span lang="${c}"><strong>${l}</strong></span></label>`).join('')}</div>`;
}

// ── Consentements (patient) ──
async function _setConsentements() {
  const res = await api(`/api/consent/status/${USER.patient_id}`);
  if (!Array.isArray(res?.consents)) return `${_setHead('Consentements', '')}<p class="muted">Vos choix n'ont pas pu être chargés. Réessayez.</p>`;
  const by = Object.fromEntries(res.consents.map(c => [c.consent_type, c]));
  return `${_setHead('Consentements', 'Vous pouvez changer d\'avis à tout moment. Votre suivi médical reste le même.')}
    <div id="consentSettings">${_CONSENT_ITEMS.map(c => { const s = by[c.key] || {}; const when = s.granted ? s.granted_at : s.revoked_at;
      return `<label class="check consent-row"><input type="checkbox" data-consent="${c.key}" ${s.granted ? 'checked' : ''} ${c.required ? 'disabled' : ''} onchange="settingsConsent(this)"><span><strong>${c.label}</strong>${c.required ? ' <span class="muted">(nécessaire)</span>' : ''}<span class="consent-desc">${c.desc}${when ? ` ${s.granted ? 'Accepté' : 'Refusé'} le ${fmtDate(when.replace(' ', 'T'))}.` : ''}</span></span></label>`; }).join('')}</div>
    <p class="muted">Pour retirer un accord nécessaire, parlez-en au cabinet.</p>`;
}
async function settingsConsent(box) {
  const res = await api(`/api/consent/${box.checked ? 'grant' : 'revoke'}`, 'POST', { patient_id: USER.patient_id, consent_type: box.dataset.consent });
  if (!res.ok) { box.checked = !box.checked; toast(res.error || "Votre choix n'a pas pu être enregistré.", 'error'); return; }
  toast(box.checked ? 'Accord enregistré' : 'Refus enregistré');
  _drawSetting();
}

// ── Données (médecin) ──
function _setDonnees() {
  return `${_setHead('Mes données', 'Un fichier avec les coordonnées, les antécédents et les allergies de vos patients. Il n\'est pas chiffré : gardez-le en lieu sûr.')}
    <button type="button" class="btn" onclick="exportPatientsCSV()">${icon('download', 15)}${ts('Exporter mes patients en CSV')}</button>
    <p class="muted spaced">Pour un seul patient, ouvrez son dossier, puis Télécharger la fiche PDF.</p>`;
}
