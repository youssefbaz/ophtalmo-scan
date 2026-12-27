// ─── ADMINISTRATION ───────────────────────────────────────────────────────────
// Listes denses, comme la page Patients. Les actions passent par un seul écouteur (data-act),
// l'identifiant est sur la ligne (data-uid ou data-pid) : jamais de nom dans un onclick.

const _ADM_ROLE = { medecin: 'Médecin', patient: 'Patient', admin: 'Administrateur' };
const _adm = { users: [], pats: [], medecins: [], role: 'tous', q: '', pq: '', pOnly: false, sort: 'created_at', dir: -1, limit: 100, sel: new Set(), sec: '' };

const _admName = u => `${u.prenom || ''} ${u.nom || ''}`.trim() || u.username || u.id;
const _admNameHTML = u => u.nom || u.prenom ? `<strong>${escH(u.nom)}</strong> ${escH(u.prenom)}` : escH(u.username || u.id);
function _admHead(title, meta = '', actions = '') {
  return `<header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">${title}</h1>${meta ? `<p class="page-meta">${meta}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div></header>`;
}
function _admError() {
  return `<div class="empty"><h2 class="empty-title">La liste n'a pas pu être chargée</h2><p class="empty-text">Vérifiez votre connexion, puis réessayez.</p><button type="button" class="btn" onclick="showView(currentView)">${icon('refresh', 15)}Réessayer</button></div>`;
}
/** Verrouillé après trop d'échecs : le serveur écrit une heure locale « AAAA-MM-JJ HH:MM:SS ». */
function _admLocked(u) {
  const n = new Date();
  return !!u.locked_until && u.locked_until > `${todayISO(n)} ${n.toTimeString().slice(0, 8)}`;
}
function _admStatus(u) {
  if (_admLocked(u)) return `<span class="status status-alert">Verrouillé jusqu'à ${escH(u.locked_until.slice(11, 16))}</span>`;
  const [cls, label] = { active: ['ok', 'Actif'], pending: ['warn', 'En attente'], inactive: ['off', 'Désactivé'], rejected: ['off', 'Refusé'] }[u.status || 'active'] || ['off', u.status];
  return `<span class="status status-${cls}">${escH(label)}</span>`;
}

// ── Accueil ──
async function renderAdminDashboard(c) {
  const [stats, smtp, pending, events, users] = await Promise.all([api('/api/admin/stats'), api('/api/admin/smtp-status'), api('/api/admin/users/pending'), api('/api/admin/security-events?limit=40'), api('/api/admin/users')]);
  if (!stats || stats.error) { c.innerHTML = _admHead('Administration') + _admError(); return; }
  const wait = Array.isArray(pending) ? pending : [], ev = Array.isArray(events) ? events : [];
  const s = n => n > 1 ? 's' : '';
  c.classList.add('adm-home');
  const recent = (Array.isArray(users) ? users : []).filter(u => u.status !== 'pending').slice(0, 5);   // déjà du plus récent au plus ancien
  c.innerHTML = `
    ${_admHead('Administration', `${stats.medecins} médecin${s(stats.medecins)} actif${s(stats.medecins)}, ${stats.patients} compte${s(stats.patients)} patient, ${stats.inactive} compte${s(stats.inactive)} désactivé${s(stats.inactive)}.`)}
    <div class="split"><div class="split-main">
      <section class="section"><div class="section-head"><h2 class="section-title">Comptes à valider</h2>${wait.length ? `<button type="button" class="btn btn-sm" onclick="showView('admin-pending')">Voir tout</button>` : ''}</div>
        ${wait.length ? _admPendingTable(wait.slice(0, 5)) : '<p class="muted">Aucune demande en attente.</p>'}</section>
      ${recent.length ? `<section class="section"><div class="section-head"><h2 class="section-title">Derniers comptes créés</h2><button type="button" class="btn btn-sm" onclick="showView('admin-users')">Voir tout</button></div>
        <ul class="list">${recent.map(u => `<li class="list-row"><div class="list-main"><div>${_admNameHTML(u)}</div><div class="list-sub">${escH(_ADM_ROLE[u.role] || u.role)}, ${escH(u.username)}</div></div><div class="list-end muted">${fmtDate(u.created_at)}</div></li>`).join('')}</ul></section>` : ''}
      <section class="section"><div class="section-head"><h2 class="section-title">Derniers événements de sécurité</h2>${ev.length ? `<button type="button" class="btn btn-sm" onclick="showView('admin-security')">Voir tout</button>` : ''}</div>
        ${ev.length ? _admEventsTable(ev, true, 6) : '<p class="muted">Rien à signaler.</p>'}</section>
    </div>
    <aside class="split-side">
      <section class="section"><h2 class="section-title">E-mail (SMTP)</h2>
        ${smtp?.configured ? `
        <p><span class="status status-ok">Configuré</span></p>
        <dl class="dl spaced"><div><dt>Serveur</dt><dd>${escH(smtp.host)}, port ${escH(smtp.port)}</dd></div><div><dt>Compte</dt><dd>${escH(smtp.user)}</dd></div><div><dt>Expéditeur</dt><dd>${escH(smtp.from)}</dd></div></dl>
        <form class="spaced" onsubmit="adminTestSmtp();return false" novalidate><div class="field" id="smtpField"><label class="field-label" for="smtpTestTo">Envoyer un e-mail de test à</label><input class="input" type="email" id="smtpTestTo" value="${escA(USER.email || '')}"><p class="field-error">${icon('alert', 14)}Entrez une adresse e-mail valide.</p></div><button type="submit" class="btn" id="smtpBtn">Envoyer le test</button></form><div id="smtpTestMsg" class="auth-msg spaced" role="status" hidden></div>`
        : `<p><span class="status status-warn">Non configuré</span></p><p class="muted spaced">Aucun e-mail ne part : ni rappels, ni invitations, ni mots de passe oubliés. Définissez SMTP_HOST, SMTP_USER et SMTP_PASSWORD dans le fichier .env du serveur.</p>`}
      </section>
      <section class="section"><h2 class="section-title">Créer un compte</h2><div class="btn-group"><button type="button" class="btn" onclick="showView('admin-create-medecin')">Médecin</button><button type="button" class="btn" onclick="showView('admin-create-patient')">Patient</button></div></section>
    </aside></div>`;
}
async function adminTestSmtp() {
  const to = _byId('smtpTestTo').value.trim(), bad = !/^\S+@\S+\.\S+$/.test(to), btn = _byId('smtpBtn');
  _byId('smtpField').classList.toggle('has-error', bad);
  if (bad || btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const res = await api('/api/admin/test-email', 'POST', { to });
  btn.removeAttribute('aria-busy');
  _authMsg('smtpTestMsg', res.ok ? 'success' : 'error', res.ok ? `E-mail envoyé à ${to}` : `L'envoi a échoué. ${res.error || ''}`);
}

// ── Comptes en attente ──
function _admPendingTable(rows) {
  return `<div class="table-wrap"><table class="table table-stack table-plain adm-table"><thead><tr><th scope="col">Nom</th><th scope="col">E-mail</th><th scope="col" class="col-wide">Établissement</th><th scope="col">Demande du</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map(u => `<tr data-uid="${escA(u.id)}"><td data-label="Nom" class="wrap adm-name"><div>${_admNameHTML(u)}</div><div class="cell-sub">${escH(_ADM_ROLE[u.role] || u.role)}, ${escH(u.username)}</div></td><td data-label="E-mail">${u.email ? `<span class="adm-mail" title="${escA(u.email)}">${escH(u.email)}</span>` : _none}</td><td data-label="Établissement" class="wrap col-wide">${escH(u.organisation) || _none}</td><td class="num" data-label="Demande du">${fmtDate(u.created_at) || _none}</td>
      <td class="cell-actions"><div class="btn-group"><button type="button" class="btn btn-sm" data-act="validate">Valider</button><button type="button" class="btn btn-sm btn-danger" data-act="deactivate">Refuser</button><button type="button" class="btn btn-sm btn-quiet" data-act="edit">Modifier</button></div></td></tr>`).join('')}</tbody></table></div>`;
}
async function renderAdminPending(c) {
  const users = await api('/api/admin/users/pending');
  const head = _admHead('Comptes en attente', "Vérifiez l'identité du médecin avant de valider : il aura accès à des dossiers.");
  if (!Array.isArray(users)) { c.innerHTML = head + _admError(); return; }
  _adm.users = users;
  c.innerHTML = head + (users.length ? _admPendingTable(users) : '<div class="empty"><h2 class="empty-title">Aucun compte en attente</h2><p class="empty-text">Les nouvelles demandes de médecins arrivent ici.</p></div>');
}

// ── Utilisateurs ──
async function renderAdminUsers(c) {
  const users = await api('/api/admin/users');
  const head = _admHead('Utilisateurs', '', `<button type="button" class="btn" onclick="showView('admin-create-patient')">Créer un patient</button><button type="button" class="btn btn-primary" onclick="showView('admin-create-medecin')">${icon('plus', 15)}Créer un médecin</button>`);
  if (!Array.isArray(users)) { c.innerHTML = head + _admError(); return; }
  _adm.users = users;
  const ids = new Set(users.map(u => u.id));
  _adm.sel = new Set([..._adm.sel].filter(id => ids.has(id)));
  const n = r => users.filter(u => r === 'tous' || u.role === r).length;
  c.innerHTML = `${head}
    <div class="toolbar">
      <label class="search">${icon('search', 15)}<span class="sr-only">Rechercher un utilisateur</span><input class="input" type="search" id="adminUserSearch" placeholder="Nom, identifiant ou e-mail" autocomplete="off" value="${escA(_adm.q)}" oninput="_adm.q=this.value;_adm.limit=100;_drawAdminUsers()"></label>
      <div class="seg" role="group" aria-label="Filtrer par rôle">${[['tous', 'Tous'], ['medecin', 'Médecins'], ['patient', 'Patients']].map(([r, l]) => `<button type="button" data-role-filter="${r}" onclick="filterAdminUsers('${r}')">${l} ${n(r)}</button>`).join('')}</div>
    </div>
    <div class="bulk-bar" id="adminUserActionBar" hidden><strong id="adminSelLabel" aria-live="polite"></strong><button type="button" class="btn btn-sm" id="adminSelEdit" onclick="adminOpenEditUser([..._adm.sel][0])">Modifier</button><button type="button" class="btn btn-sm btn-danger" onclick="adminDeleteSelected()">Supprimer</button><button type="button" class="btn btn-sm btn-quiet" onclick="_adm.sel.clear();_admSel()">Annuler la sélection</button></div>
    <div id="adminUserList"></div>`;
  _drawAdminUsers();
}
function filterAdminUsers(role) { _adm.role = role; _adm.limit = 100; _drawAdminUsers(); }
function _admVisible() {
  const words = _norm(_adm.q).split(' ').filter(Boolean);
  const key = { nom: u => _norm(`${u.nom} ${u.prenom}`), role: u => u.role, status: u => _admLocked(u) ? '0' : { pending: '1', active: '2' }[u.status] || '3', created_at: u => u.created_at || '' }[_adm.sort];
  return _adm.users.filter(u => (_adm.role === 'tous' || u.role === _adm.role) && words.every(w => _norm(`${u.nom} ${u.prenom} ${u.username} ${u.email || ''} ${u.organisation || ''} ${u.medecin_code || ''}`).includes(w)))
    .sort((a, b) => key(a).localeCompare(key(b)) * _adm.dir);
}
function _admSort(col) {
  if (_adm.sort === col) _adm.dir *= -1; else { _adm.sort = col; _adm.dir = col === 'created_at' ? -1 : 1; }
  _drawAdminUsers();
  document.querySelector(`#adminUserList [data-sort="${col}"]`)?.focus();
}
function _drawAdminUsers() {
  document.querySelectorAll('[data-role-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.roleFilter === _adm.role));
  const box = _byId('adminUserList'), list = _admVisible();
  if (!list.length) { box.innerHTML = `<div class="empty"><h2 class="empty-title">Aucun utilisateur trouvé</h2><p class="empty-text">Essayez un autre nom, ou un autre filtre.</p></div>`; _admSel(); return; }
  const th = (col, label, cls = '') => `<th scope="col" class="${cls}"${_adm.sort === col ? ` aria-sort="${_adm.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="th-sort" data-sort="${col}" onclick="_admSort('${col}')">${label}${icon('chevron-down', 13)}</button></th>`;
  box.innerHTML = `<div class="table-wrap"><table class="table table-stack adm-table adm-rows"><thead><tr><th scope="col" class="adm-check"><label><span class="sr-only">Tout sélectionner</span><input type="checkbox" id="admAll"></label></th>${th('nom', 'Nom')}<th scope="col">Identifiant</th>${th('role', 'Rôle')}<th scope="col" class="col-wide">E-mail</th>${th('created_at', 'Créé le', 'col-wide')}${th('status', 'Statut')}<th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${list.slice(0, _adm.limit).map(_admUserRow).join('')}</tbody></table></div>
    ${list.length > _adm.limit ? `<div class="toolbar pt-more"><button type="button" class="btn" onclick="_adm.limit+=200;_drawAdminUsers()">Afficher plus</button><span class="muted">${_adm.limit} sur ${list.length}</span></div>` : ''}`;
  _admSel();
}
function _admUserRow(u) {
  const locked = _admLocked(u), off = u.status !== 'active' && u.status !== 'pending';
  return `<tr data-uid="${escA(u.id)}"><td class="adm-check"><label><span class="sr-only">Sélectionner ${escH(_admName(u))}</span><input type="checkbox" class="adm-sel"></label></td>
    <td data-label="Nom" class="wrap adm-name"><div><button type="button" class="row-open" data-act="edit">${_admNameHTML(u)}</button>${u.organisation ? `<div class="cell-sub">${escH(u.organisation)}</div>` : ''}</div></td>
    <td data-label="Identifiant" class="wrap adm-sub">${escH(u.username)}<span class="adm-m">, ${escH(_ADM_ROLE[u.role] || u.role)}</span></td>
    <td data-label="Rôle" class="adm-x"><span>${escH(_ADM_ROLE[u.role] || u.role)}${u.medecin_code ? ` <span class="muted">${escH(u.medecin_code)}</span>` : ''}</span></td>
    <td data-label="E-mail" class="col-wide">${u.email ? `<span class="adm-mail" title="${escA(u.email)}">${escH(u.email)}</span>` : _none}</td><td class="num col-wide" data-label="Créé le">${fmtDate(u.created_at) || _none}</td><td data-label="Statut" class="adm-state">${_admStatus(u)}</td>
    <td class="cell-actions"><div class="btn-group">${locked ? '<button type="button" class="btn btn-sm" data-act="unlock">Déverrouiller</button>' : u.status === 'pending' ? '<button type="button" class="btn btn-sm" data-act="validate">Valider</button>' : off ? '<button type="button" class="btn btn-sm" data-act="activate">Réactiver</button>' : ''}
      <details class="menu"><summary class="btn btn-sm btn-icon" aria-label="Autres actions pour ${escA(_admName(u))}">${icon('dots', 14)}</summary><div class="menu-list"><button type="button" class="menu-item" data-act="edit">${icon('edit')}Modifier</button>${u.status === 'active' ? `<button type="button" class="menu-item" data-act="deactivate">${icon('lock')}Désactiver</button>` : ''}<hr><button type="button" class="menu-item danger" data-act="delete">${icon('trash')}Supprimer</button></div></details></div></td></tr>`;
}
function _admSel() {
  const bar = _byId('adminUserActionBar');
  if (!bar) return;
  document.querySelectorAll('#adminUserList tr[data-uid]').forEach(tr => { const on = _adm.sel.has(tr.dataset.uid); tr.setAttribute('aria-selected', on); tr.querySelector('.adm-sel').checked = on; });
  const n = _adm.sel.size, one = n === 1 && _adm.users.find(u => _adm.sel.has(u.id));
  bar.hidden = !n;
  _byId('adminSelLabel').textContent = one ? _admName(one) : `${n} comptes sélectionnés`;
  _byId('adminSelEdit').hidden = n !== 1;
  const all = _byId('admAll'), vis = _admVisible(), k = vis.filter(u => _adm.sel.has(u.id)).length;
  if (all) { all.checked = k > 0 && k === vis.length; all.indeterminate = k > 0 && k < vis.length; }
}
document.addEventListener('change', e => {
  if (e.target.classList.contains('adm-sel')) { const id = e.target.closest('tr').dataset.uid; if (e.target.checked) _adm.sel.add(id); else _adm.sel.delete(id); _admSel(); }
  if (e.target.id === 'admAll') { _admVisible().forEach(u => e.target.checked ? _adm.sel.add(u.id) : _adm.sel.delete(u.id)); _admSel(); }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('.adm-table [data-act]');
  if (!b) return;
  const { uid, pid } = b.closest('tr').dataset;
  const fn = uid ? { validate: adminValidate, deactivate: adminDeactivate, activate: adminActivate, unlock: adminUnlock, edit: adminOpenEditUser, delete: adminDeleteUser }
    : { 'edit-patient': adminEditPatient, 'delete-patient': adminDeletePatientRecord, 'restore-patient': adminRestorePatient };
  if (b.getAttribute('aria-busy') === 'true') return;
  b.setAttribute('aria-busy', 'true');
  try { await fn[b.dataset.act](uid || pid); } finally { b.removeAttribute('aria-busy'); }
});

async function _admUserName(uid) {
  const u = _adm.users.find(x => x.id === uid) || await api(`/api/admin/users/${uid}`);
  return _admName(u);
}
async function _admAct(uid, action, done) {
  const res = await api(`/api/admin/users/${uid}/${action}`, 'POST');
  if (!res.ok) { toast(res.error || "L'action n'a pas abouti.", 'error'); return; }
  toast(done);
  showView(currentView);
}
async function adminValidate(uid) { await _admAct(uid, 'validate', `${await _admUserName(uid)} peut maintenant se connecter`); }
async function adminActivate(uid) { await _admAct(uid, 'activate', `Compte de ${await _admUserName(uid)} réactivé`); }
async function adminDeactivate(uid) {
  const name = await _admUserName(uid);
  if (!await confirmDialog({ title: 'Désactiver ce compte ?', body: `${name} ne pourra plus se connecter. Vous pourrez réactiver le compte plus tard.`, confirmLabel: 'Désactiver', danger: true })) return;
  await _admAct(uid, 'deactivate', `Compte de ${name} désactivé`);
}
async function adminUnlock(uid) {
  const name = await _admUserName(uid);
  if (!await confirmDialog({ title: 'Déverrouiller ce compte ?', body: `Le compte de ${name} est bloqué après plusieurs mots de passe faux. Vérifiez que c'est bien cette personne qui vous le demande.`, confirmLabel: 'Déverrouiller' })) return;
  await _admAct(uid, 'unlock', `Compte de ${name} déverrouillé`);
}

async function adminOpenEditUser(uid) {
  const live = navToken('adm-dialog'), u = await api(`/api/admin/users/${uid}`);
  if (!live()) return;
  if (!u?.id) { toast(u?.error || 'Compte introuvable', 'error'); return; }
  const f = (id, label, v, attrs = '') => `<div class="field"><label class="field-label" for="${id}">${label}</label><input class="input" id="${id}" value="${escA(v)}" ${attrs}></div>`;
  _byId('modalAdminEditUserContent').innerHTML = `
    <p class="help-lead muted">${escH(_ADM_ROLE[u.role] || u.role)}, identifiant ${escH(u.username)}${u.medecin_code ? `, code ${escH(u.medecin_code)}` : ''}</p>
    <input type="hidden" id="adminEditUid" value="${escA(u.id)}">
    <div class="field-grid">${f('adminEditPrenom', 'Prénom', u.prenom)}${f('adminEditNom', 'Nom', u.nom)}</div>
    ${f('adminEditEmail', 'E-mail', u.email, 'type="email"')}
    ${u.role === 'medecin' ? f('adminEditOrg', 'Établissement', u.organisation) : f('adminEditDdn', 'Date de naissance', u.date_naissance, 'type="date"')}
    <div class="field"><label class="field-label" for="adminEditStatus">Statut</label><select class="input" id="adminEditStatus">${[['active', 'Actif'], ['inactive', 'Désactivé'], ['pending', 'En attente']].map(([v, l]) => `<option value="${v}"${u.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    ${_setMsg('adminEditMsg')}
    <div class="danger-zone"><h3 class="section-title">Mot de passe</h3>
      <div class="inline-form"><div class="field"><label class="field-label" for="adminEditNewPw">Nouveau mot de passe</label><input class="input" id="adminEditNewPw" type="password" autocomplete="new-password" data-pw-rules="adminPwHint"></div><button type="button" class="btn" onclick="adminResetUserPassword()">Remplacer</button></div><p class="field-hint" id="adminPwHint"></p>${_setMsg('adminEditPwMsg')}</div>
    <div class="danger-zone"><button type="button" class="btn btn-danger" onclick="adminDeleteUser('${escA(u.id)}')">Supprimer ce compte</button></div>
    <div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('modalAdminEditUser')">Annuler</button><button type="button" class="btn btn-primary" onclick="adminSaveEditUser()">Enregistrer</button></div>`;
  initPasswordToggles();
  openModal('modalAdminEditUser');
}
async function adminSaveEditUser() {
  const v = id => _byId(id)?.value.trim() || '';
  if (!v('adminEditNom') || !v('adminEditPrenom')) { _authMsg('adminEditMsg', 'error', 'Entrez un nom et un prénom.'); return; }
  const body = { nom: v('adminEditNom'), prenom: v('adminEditPrenom'), email: v('adminEditEmail'), status: v('adminEditStatus') };
  if (_byId('adminEditOrg')) body.organisation = v('adminEditOrg'); else body.date_naissance = v('adminEditDdn');
  const res = await api(`/api/admin/users/${v('adminEditUid')}`, 'PUT', body);
  if (!res.ok) { _authMsg('adminEditMsg', 'error', res.error || "Les modifications n'ont pas pu être enregistrées."); return; }
  closeModal('modalAdminEditUser');
  toast('Compte modifié');
  showView(currentView);
}
async function adminResetUserPassword() {
  const pw = _byId('adminEditNewPw').value, err = _validatePasswordFrontend(pw);
  if (err) { _authMsg('adminEditPwMsg', 'error', err); return; }
  const res = await api(`/api/admin/users/${_byId('adminEditUid').value}/reset-password`, 'POST', { new_password: pw });
  if (!res.ok) { _authMsg('adminEditPwMsg', 'error', res.error || "Le mot de passe n'a pas pu être remplacé."); return; }
  _byId('adminEditNewPw').value = '';
  _drawPwHint(_byId('adminEditNewPw'));
  _authMsg('adminEditPwMsg', 'success', 'Mot de passe remplacé, et la personne est déconnectée partout. Transmettez-lui le nouveau.');
}
const _ADM_DEL = 'La suppression est définitive. Pour un patient, son dossier part aussi dans la corbeille et ses prochains rendez-vous sont annulés.';
async function adminDeleteUser(uid) {
  const name = await _admUserName(uid);
  if (!await confirmDialog({ title: `Supprimer le compte de ${name} ?`, body: _ADM_DEL, confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/admin/users/${uid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le compte n'a pas pu être supprimé.", 'error'); return; }
  closeModal('modalAdminEditUser');
  toast(`Compte de ${name} supprimé`);
  showView(currentView);
}
async function adminDeleteSelected() {
  const sel = _adm.users.filter(u => _adm.sel.has(u.id));
  if (!sel.length) return;
  if (sel.length === 1) return adminDeleteUser(sel[0].id);
  if (!await confirmDialog({ title: `Supprimer ${sel.length} comptes ?`, body: `${sel.slice(0, 8).map(_admName).join('\n')}${sel.length > 8 ? `\net ${sel.length - 8} autres` : ''}\n\n${_ADM_DEL}`, confirmLabel: `Supprimer ${sel.length} comptes`, danger: true })) return;
  let failed = 0;
  for (const u of sel) { const r = await api(`/api/admin/users/${u.id}`, 'DELETE'); if (r.ok) _adm.sel.delete(u.id); else failed++; }
  toast(failed ? `${failed} compte${failed > 1 ? 's' : ''} non supprimé${failed > 1 ? 's' : ''}. Réessayez.` : `${sel.length} comptes supprimés`, failed ? 'error' : 'success');
  showView(currentView);
}

// ── Créer un médecin ──
function renderAdminCreateMedecin(c) {
  c.innerHTML = `${_admHead('Créer un médecin', 'Le compte est ouvert tout de suite.')}
    <form class="page-narrow" id="cmForm" novalidate onsubmit="adminSubmitCreateMedecin();return false">
      <div class="field-grid">${_setField('cmPrenom', 'Prénom', '')}${_setField('cmNom', 'Nom', '')}
      ${_setField('cmEmail', 'E-mail', '', 'type="email"')}<div class="field"><label class="field-label" for="cmOrganisation">Établissement <span class="muted">(facultatif)</span></label><input class="input" id="cmOrganisation"></div>
      <div class="field"><label class="field-label" for="cmDateNaissance">Date de naissance <span class="muted">(facultatif)</span></label><input class="input" type="date" id="cmDateNaissance"></div>${_setField('cmUsername', 'Identifiant', '', 'placeholder="dr.dupont" autocomplete="off" autocapitalize="none" spellcheck="false"')}
      <div class="field field-wide"><label class="field-label" for="cmPassword">Mot de passe</label><input class="input" id="cmPassword" value="${escA(generatePassword())}" autocomplete="off" data-pw-rules="cmPwHint"><p class="field-hint" id="cmPwHint"></p></div></div>
      ${_setMsg('cmMsg')}
      <div class="btn-group"><button type="submit" class="btn btn-primary">Créer le compte</button><button type="button" class="btn" onclick="showView('admin-users')">Annuler</button></div>
    </form>`;
  _drawPwHint(_byId('cmPassword'));
}
async function adminSubmitCreateMedecin() {
  const v = id => _byId(id).value.trim(), password = _byId('cmPassword').value;
  const body = { nom: v('cmNom'), prenom: v('cmPrenom'), username: v('cmUsername'), password, email: v('cmEmail'), organisation: v('cmOrganisation'), date_naissance: v('cmDateNaissance') };
  const err = !body.nom || !body.prenom || body.username.length < 3 ? 'Entrez un nom, un prénom et un identifiant de 3 caractères au moins.' : _validatePasswordFrontend(password);
  if (err) { _authMsg('cmMsg', 'error', err); return; }
  const btn = _byId('cmForm').querySelector('[type=submit]');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const res = await api('/api/admin/medecins', 'POST', body);
  btn.removeAttribute('aria-busy');
  if (!res.ok) { _authMsg('cmMsg', 'error', res.error || "Le compte n'a pas pu être créé."); return; }
  _admCreated(`${drLabel(`${body.prenom} ${body.nom}`)} peut se connecter. Son code médecin est ${res.medecin_code}.`, { username: res.username || body.username, password }, false, 'admin-create-medecin');
}
function _admCreated(text, creds, sent, again) {
  showModal('Compte créé', `<p>${escH(text)}</p>${creds ? credentialsHTML(creds.username, creds.password) : ''}
    <div class="notice ${sent ? 'notice-ok' : 'notice-warn'}">${icon(sent ? 'mail' : 'alert')}<div>${sent ? 'Les identifiants sont partis par e-mail.' : "Aucun e-mail n'est parti. Transmettez ces identifiants : le mot de passe ne sera plus affiché."}</div></div>`,
  () => { closeModal(); showView(again === 'admin-create-medecin' ? 'admin-users' : 'admin-patients'); }, { confirmLabel: 'Terminer', cancelLabel: 'En créer un autre' });
  showView(again);
}

// ── Créer un patient ──
async function renderAdminCreatePatient(c) {
  const medecins = await api('/api/admin/users?role=medecin&status=active');
  const list = Array.isArray(medecins) ? medecins.sort((a, b) => _norm(a.nom).localeCompare(_norm(b.nom))) : [];
  c.innerHTML = `${_admHead('Créer un patient', 'Le dossier et le compte du patient sont créés ensemble.')}
    <form class="page-narrow" id="apForm" novalidate onsubmit="adminSubmitCreatePatient();return false">
      <div class="field-grid">${_setField('apPrenom', 'Prénom', '')}${_setField('apNom', 'Nom', '')}${_setField('apDdn', 'Date de naissance', '', 'type="date"')}
      <div class="field"><label class="field-label" for="apSexe">Sexe</label><select class="input" id="apSexe"><option value="">Choisir</option><option value="F">Féminin</option><option value="M">Masculin</option></select></div>
      ${_setField('apEmail', 'E-mail', '', 'type="email"')}${_setField('apTel', 'Téléphone', '', 'type="tel"')}
      <div class="field field-wide"><label class="field-label" for="apMedecinId">Médecin</label><select class="input" id="apMedecinId"><option value="">Choisir un médecin</option>${list.map(m => `<option value="${escA(m.id)}">${escH(m.nom)} ${escH(m.prenom)}${m.medecin_code ? ` (${escH(m.medecin_code)})` : ''}</option>`).join('')}</select>${list.length ? '' : '<p class="field-hint">Aucun médecin actif. Créez-en un d\'abord.</p>'}</div>
      <div class="field"><label class="field-label" for="apAnt">Antécédents <span class="muted">(séparés par une virgule)</span></label><input class="input" id="apAnt"></div><div class="field"><label class="field-label" for="apAllerg">Allergies <span class="muted">(séparées par une virgule)</span></label><input class="input" id="apAllerg"></div></div>
      <label class="check"><input type="checkbox" id="apSendEmail" checked><span>Envoyer ses identifiants au patient par e-mail</span></label>
      ${_setMsg('apMsg')}
      <div class="btn-group"><button type="submit" class="btn btn-primary">Créer le patient</button><button type="button" class="btn" onclick="showView('admin-patients')">Annuler</button></div>
    </form>`;
}
async function adminSubmitCreatePatient() {
  const v = id => _byId(id).value.trim(), split = id => v(id).split(',').map(s => s.trim()).filter(Boolean);
  const body = { nom: v('apNom'), prenom: v('apPrenom'), ddn: v('apDdn'), sexe: v('apSexe'), telephone: v('apTel'), email: v('apEmail'), medecin_id: v('apMedecinId'), send_email: _byId('apSendEmail').checked, antecedents: split('apAnt'), allergies: split('apAllerg') };
  const err = !body.nom || !body.prenom ? 'Entrez un nom et un prénom.' : !/^\S+@\S+\.\S+$/.test(body.email) ? 'Entrez une adresse e-mail valide.' : !body.medecin_id ? 'Choisissez un médecin.' : null;
  if (err) { _authMsg('apMsg', 'error', err); return; }
  const btn = _byId('apForm').querySelector('[type=submit]');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const res = await api('/api/admin/patients', 'POST', body);
  btn.removeAttribute('aria-busy');
  if (!res.ok) { _authMsg('apMsg', 'error', res.error || "Le patient n'a pas pu être créé."); return; }
  _admCreated(`Dossier ${res.id} créé pour ${body.prenom} ${body.nom}.`, res.credentials, !!res.credentials?.email_sent, 'admin-create-patient');
}

// ── Patients et médecins ──
async function renderAdminPatients(c) {
  const [patients, meds] = await Promise.all([api('/api/admin/patients'), api('/api/admin/users?role=medecin&status=active')]);
  const head = _admHead('Patients', '', `<button type="button" class="btn btn-primary" onclick="showView('admin-create-patient')">${icon('plus', 15)}Créer un patient</button>`);
  if (!Array.isArray(patients)) { c.innerHTML = head + _admError(); return; }
  _adm.pats = patients;
  _adm.medecins = Array.isArray(meds) ? meds : [];
  const none = patients.filter(p => !p.medecin_id).length;
  if (!none) _adm.pOnly = false;
  c.innerHTML = `${head}
    <div class="toolbar"><label class="search">${icon('search', 15)}<span class="sr-only">Rechercher un patient</span><input class="input" type="search" id="adminPatSearch" placeholder="Nom ou numéro de dossier" autocomplete="off" value="${escA(_adm.pq)}" oninput="_adm.pq=this.value;_adm.limit=100;filterAdminPatients()"></label>
      ${none ? `<div class="seg" role="group" aria-label="Filtrer"><button type="button" data-ponly="0" onclick="_adm.pOnly=false;filterAdminPatients()">Tous ${patients.length}</button><button type="button" data-ponly="1" onclick="_adm.pOnly=true;filterAdminPatients()">Sans médecin ${none}</button></div>` : ''}</div>
    <div id="adminPatList"></div>`;
  filterAdminPatients();
}
function filterAdminPatients() {
  document.querySelectorAll('[data-ponly]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.ponly === '1') === _adm.pOnly));
  const list = matchPatients(_adm.pats, _adm.pq).filter(p => !_adm.pOnly || !p.medecin_id);
  _byId('adminPatList').innerHTML = !list.length ? `<div class="empty"><h2 class="empty-title">Aucun patient trouvé</h2><p class="empty-text">${_adm.pq ? 'Essayez un autre nom.' : 'Créez le premier patient.'}</p></div>`
    : `<div class="table-wrap"><table class="table table-stack adm-table adm-rows"><thead><tr><th scope="col">Nom</th><th scope="col">Dossier</th><th scope="col">Médecin</th><th scope="col">Compte</th><th scope="col" class="col-wide">Créé le</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${list.slice(0, _adm.limit).map(p => `<tr data-pid="${escA(p.id)}"><td data-label="Nom" class="wrap adm-name"><div>${_admNameHTML(p)}</div></td><td class="num adm-sub" data-label="Dossier">${escH(p.id)}${p.medecin_label ? `<span class="adm-m">, ${escH(drLabel(p.medecin_label))}</span>` : ''}</td><td data-label="Médecin" class="wrap adm-state${p.medecin_label ? ' adm-x' : ''}">${p.medecin_label ? escH(drLabel(p.medecin_label)) : '<span class="status status-warn">Aucun médecin</span>'}</td><td data-label="Compte" class="wrap adm-x">${escH(p.patient_username) || _none}</td><td class="num col-wide" data-label="Créé le">${fmtDate(p.created_at) || _none}</td>
        <td class="cell-actions"><div class="btn-group"><button type="button" class="btn btn-sm adm-wide" data-act="edit-patient">${p.medecin_id ? 'Changer de médecin' : 'Choisir un médecin'}</button>
        <details class="menu"><summary class="btn btn-sm btn-icon" aria-label="Autres actions pour ${escA(_admName(p))}">${icon('dots', 14)}</summary><div class="menu-list"><button type="button" class="menu-item" data-act="edit-patient">${icon('user')}${p.medecin_id ? 'Changer de médecin' : 'Choisir un médecin'}</button><hr><button type="button" class="menu-item danger" data-act="delete-patient">${icon('trash')}Supprimer le dossier</button></div></details></div></td></tr>`).join('')}</tbody></table></div>
      ${list.length > _adm.limit ? `<div class="toolbar pt-more"><button type="button" class="btn" onclick="_adm.limit+=200;filterAdminPatients()">Afficher plus</button><span class="muted">${_adm.limit} sur ${list.length}</span></div>` : ''}`;
}
async function adminEditPatient(pid) {
  const live = navToken('adm-dialog'), p = await api(`/api/admin/patients/${pid}`);
  if (!live()) return;
  if (!p?.id) { toast(p?.error || 'Patient introuvable', 'error'); return; }
  const cur = p.medecin_label ? drLabel(p.medecin_label) : '';
  showModal(`Médecin de ${_admName(p)}`, `<p class="help-lead">${cur ? `Médecin actuel : ${escH(cur)}.` : "Ce patient n'a pas de médecin."}</p>
    <div class="field" id="admMedField"><label class="field-label" for="adminPatMedSel">${cur ? 'Nouveau médecin' : 'Médecin'}</label><select class="input" id="adminPatMedSel"><option value="">Choisir</option>${_adm.medecins.filter(m => m.id !== p.medecin_id).map(m => `<option value="${escA(m.id)}">${escH(m.nom)} ${escH(m.prenom)}${m.medecin_code ? ` (${escH(m.medecin_code)})` : ''}</option>`).join('')}</select><p class="field-error">${icon('alert', 14)}Choisissez un médecin.</p></div>
    ${cur ? '<button type="button" class="btn btn-danger" id="admDetach">Retirer le médecin actuel</button>' : ''}`,
  () => adminAssignMedecin(pid), { confirmLabel: cur ? 'Changer de médecin' : 'Affecter', size: 'sm' });
  if (cur) _byId('admDetach').onclick = () => adminDetachMedecin(pid, cur);
}
async function adminAssignMedecin(pid) {
  const sel = _byId('adminPatMedSel');
  _byId('admMedField').classList.toggle('has-error', !sel.value);
  if (!sel.value) return;
  const label = sel.selectedOptions[0].textContent;
  const res = await api(`/api/admin/patients/${pid}/medecin`, 'PUT', { medecin_id: sel.value });
  if (!res.ok) { toast(res.error || "Le médecin n'a pas pu être affecté.", 'error'); return; }
  closeModal();
  toast(`Patient confié à ${label}`);
  showView(currentView);
}
async function adminDetachMedecin(pid, label) {
  if (!await confirmDialog({ title: 'Retirer ce médecin ?', body: `Le patient n'apparaîtra plus dans la liste de ${label}. Il restera sans médecin jusqu'à une nouvelle affectation.`, confirmLabel: 'Retirer', danger: true })) return;
  const res = await api(`/api/admin/patients/${pid}/medecin`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le médecin n'a pas pu être retiré.", 'error'); return; }
  closeModal();
  toast('Médecin retiré');
  showView(currentView);
}
async function adminDeletePatientRecord(pid) {
  const name = _admName(_adm.pats.find(p => p.id === pid) || { id: pid });
  if (!await confirmDialog({ title: `Supprimer le dossier de ${name} ?`, body: 'Le dossier part dans la corbeille et peut être restauré. Son compte de connexion est supprimé pour de bon et ses prochains rendez-vous sont annulés.', confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/admin/patients/${pid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le dossier n'a pas pu être supprimé.", 'error'); return; }
  showView(currentView);
  showUndoToast('Dossier supprimé', () => adminRestorePatient(pid));
}

// ── Corbeille ──
async function renderAdminTrash(c) {
  const rows = await api('/api/admin/patients/deleted');
  const head = _admHead('Corbeille', 'Dossiers de patients supprimés. Restaurer un dossier remet aussi ses rendez-vous à venir, mais pas son compte de connexion.');
  if (!Array.isArray(rows)) { c.innerHTML = head + _admError(); return; }
  _adm.pats = rows;
  c.innerHTML = head + (!rows.length ? '<div class="empty"><h2 class="empty-title">La corbeille est vide</h2><p class="empty-text">Les dossiers supprimés arrivent ici.</p></div>'
    : `<div class="table-wrap"><table class="table table-stack table-plain adm-table"><thead><tr><th scope="col">Nom</th><th scope="col">Dossier</th><th scope="col">Supprimé le</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows.map(p => `<tr data-pid="${escA(p.id)}"><td data-label="Nom" class="wrap adm-name"><div>${_admNameHTML(p)}</div></td><td class="num" data-label="Dossier">${escH(p.id)}</td><td class="num" data-label="Supprimé le">${escH(fmtWhen(p.deleted_at)) || _none}</td><td class="cell-actions"><button type="button" class="btn btn-sm" data-act="restore-patient">${icon('undo', 14)}Restaurer</button></td></tr>`).join('')}</tbody></table></div>`);
}
async function adminRestorePatient(pid) {
  const res = await api(`/api/admin/patients/${pid}/restore`, 'POST');
  if (!res.ok) { toast(res.error || "Le dossier n'a pas pu être restauré.", 'error'); return; }
  toast('Dossier restauré');
  showView(currentView);
}

// ── Sécurité ──
const _SEC_LABELS = {   // [libellé, gravité]
  login_failed: ['Mot de passe refusé', 'warn'], login_totp_failed: ['Code de vérification refusé', 'warn'], login_backup_code_used: ['Code de secours utilisé', 'info'],
  login_trusted_device: ['Connexion depuis un appareil reconnu', 'off'], totp_regen_failed: ['Création de codes de secours refusée', 'warn'], totp_backup_codes_regenerated: ['Codes de secours renouvelés', 'info'],
  admin_password_reset: ['Mot de passe remplacé par un administrateur', 'info'], admin_user_deleted: ['Compte supprimé', 'info'], admin_account_deactivated: ['Compte désactivé', 'info'],
  patient_deleted_gdpr: ['Patient supprimé (RGPD)', 'info'], GDPR_PURGE: ['Données effacées définitivement (RGPD)', 'info'], compte_verrouille: ['Compte verrouillé', 'alert'],
};
const _admDetail = e => String(e.detail || '').replace(/\bip=\S+\s*/g, '').trim();   // l'adresse a sa colonne
function _admEventsTable(list, short, max = Infinity) {
  // Les essais répétés d'un même compte tiennent sur une ligne.
  const events = [];
  for (const e of list) {
    const last = events[events.length - 1];
    if (last && last.action === e.action && last.actor === e.actor && last.ip_address === e.ip_address && last.created_at.slice(0, 10) === e.created_at.slice(0, 10) && _admDetail(last) === _admDetail(e)) last.n++;
    else events.push({ ...e, n: 1 });
  }
  return `<div class="table-wrap"><table class="table table-stack table-plain adm-table"><thead><tr><th scope="col">Date</th><th scope="col">Événement</th><th scope="col">Compte</th>${short ? '' : '<th scope="col">Adresse IP</th><th scope="col" class="col-wide">Détail</th>'}</tr></thead><tbody>${events.slice(0, max).map(e => {
    const [label, cls] = _SEC_LABELS[e.action] || [e.action, 'off'];
    return `<tr><td class="num" data-label="Date">${escH(fmtWhen(e.created_at))}</td><td data-label="Événement"><span class="status status-${cls}">${escH(label)}${e.n > 1 ? `, ${e.n} fois` : ''}</span></td><td data-label="Compte" class="wrap">${e.actor && e.actor !== '—' ? escH(e.actor) : _none}</td>${short ? '' : `<td class="num" data-label="Adresse IP">${escH(e.ip_address) || _none}</td><td data-label="Détail" class="wrap col-wide">${escH(_admDetail(e)) || _none}</td>`}</tr>`;
  }).join('')}</tbody></table></div>`;
}
async function renderAdminSecurityEvents(c) {
  const events = await api('/api/admin/security-events?limit=500');
  const head = _admHead('Sécurité', 'Connexions refusées, comptes verrouillés, suppressions. 500 événements au plus, du plus récent au plus ancien.');
  if (!Array.isArray(events)) { c.innerHTML = head + _admError(); return; }
  const count = {};
  events.forEach(e => { count[e.action] = (count[e.action] || 0) + 1; });
  if (!count[_adm.sec]) _adm.sec = '';
  c.innerHTML = head + (!events.length ? '<div class="empty"><h2 class="empty-title">Rien à signaler</h2><p class="empty-text">Les connexions refusées et les suppressions apparaîtront ici.</p></div>'
    : `<div class="toolbar"><label class="sr-only" for="secFilter">Type d'événement</label><select class="input sec-filter" id="secFilter"><option value="">Tous les événements (${events.length})</option>${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<option value="${escA(a)}"${a === _adm.sec ? ' selected' : ''}>${escH((_SEC_LABELS[a] || [a])[0])} (${n})</option>`).join('')}</select></div><div id="secList"></div>`);
  if (!events.length) return;
  const draw = () => { _byId('secList').innerHTML = _admEventsTable(events.filter(e => !_adm.sec || e.action === _adm.sec)); };
  _byId('secFilter').onchange = e => { _adm.sec = e.target.value; draw(); };
  draw();
}
