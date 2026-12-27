// ─── NAVIGATION ───────────────────────────────────────────────────────────────
// Une seule source pour le menu latéral, la barre du téléphone et les titres.
const VIEW_TITLES = {
  'dashboard-medecin': 'Journée', 'today': "Salle d'attente", 'patients': 'Patients', 'agenda': 'Agenda',
  'questions-medecin': 'Questions', 'ai-assistant': 'Assistant', 'statistiques': 'Statistiques',
  'unassigned-patients': 'Patients sans médecin', 'patient-profile': 'Dossier patient', 'liste-patients-anon': 'Liste des patients',
  'dashboard-patient': 'Accueil', 'mes-rdv': 'Mes rendez-vous', 'mes-documents': 'Mes documents',
  'mes-questions': 'Questions au médecin', 'mes-messages': 'Messages',
  'admin-dashboard': 'Tableau de bord', 'admin-pending': 'Comptes en attente', 'admin-users': 'Utilisateurs',
  'admin-patients': 'Patients', 'admin-create-medecin': 'Créer un médecin', 'admin-create-patient': 'Créer un patient',
  'admin-trash': 'Corbeille', 'admin-security': 'Sécurité', 'settings': 'Paramètres',
};

// short : libellé de la barre du téléphone (4 entrées + Menu).
const NAV = {
  medecin: [
    { view: 'dashboard-medecin', icon: 'clock', short: 'Journée' },
    { view: 'today', icon: 'waiting' },
    { view: 'patients', icon: 'users', short: 'Patients' },
    { view: 'agenda', icon: 'calendar', short: 'Agenda' },
    { view: 'questions-medecin', icon: 'message', short: 'Questions' },
    { view: 'ai-assistant', icon: 'sparkle' },
    { view: 'statistiques', icon: 'chart' },
  ],
  admin: [
    { view: 'admin-dashboard', icon: 'activity', short: 'Accueil' },
    { view: 'admin-pending', icon: 'clock', short: 'En attente', id: 'pendingBadge' },
    { view: 'admin-users', icon: 'user', short: 'Utilisateurs' },
    { view: 'admin-patients', icon: 'users', short: 'Patients' },
    { view: 'admin-trash', icon: 'trash' },
    { view: 'admin-security', icon: 'shield' },
  ],
  patient: [
    { view: 'dashboard-patient', icon: 'home', short: 'Accueil' },
    { view: 'mes-rdv', icon: 'calendar', short: 'Rendez-vous' },
    { view: 'mes-documents', icon: 'file' },
    { view: 'mes-questions', icon: 'message', short: 'Questions' },
    { view: 'mes-messages', icon: 'mail', short: 'Messages' },
  ],
};
// Une page sans entrée propre garde son parent allumé dans le menu.
const NAV_PARENT = { 'patient-profile': 'patients', 'unassigned-patients': 'patients', 'liste-patients-anon': 'patients', 'admin-create-medecin': 'admin-users', 'admin-create-patient': 'admin-patients' };
const _navRole = () => (NAV[USER?.role] ? USER.role : 'medecin');

function goHome() {
  if (!USER) return;
  if (USER.role === 'admin') showView('admin-dashboard');
  else if (USER.role === 'patient') showView('dashboard-patient');
  else showView('dashboard-medecin');
}

// ─── DÉMARRAGE ────────────────────────────────────────────────────────────────
let _frameTimer = null, _sse = null;

function initApp() {
  if (_resumeSession()) return;
  const roleLabels = { medecin: 'Ophtalmologiste', assistant: 'Secrétariat', patient: 'Espace patient', admin: 'Administration' };
  const prefix = USER.role === 'medecin' && !/^dr\b/i.test(USER.prenom || '') ? 'Dr ' : '';
  document.getElementById('topbarUser').textContent = `${prefix}${USER.prenom || ''} ${USER.nom || ''}`.trim();
  document.getElementById('topbarRole').textContent = roleLabels[USER.role] || USER.role;
  document.getElementById('globalSearchWrap').hidden = USER.role !== 'medecin';
  document.getElementById('globalSearchKey').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  window._selPats = [];

  buildSidebar();
  loadNotifications();
  if (USER.role === 'medecin') {
    api('/api/medecins', 'GET', null, { background: true }).then(list => { MEDECINS = Array.isArray(list) ? list : []; });
    loadPatientsSidebar();
  }
  // F5 garde la page ouverte, si c'est le même compte.
  const h = history.state;
  if (h?.v && h.uid === USER.id) { if (h.pid) currentPatientId = h.pid; showView(h.v, null, { history: 'replace' }); }
  else showView(NAV[_navRole()][0].view, null, { history: 'replace' });
  refreshFrame();
  clearInterval(_frameTimer);
  _frameTimer = setInterval(refreshFrame, 60000);
  _connectNotifStream();
}

// Notifications en direct (SSE) ; à défaut, interrogation toutes les 30 s.
function _connectNotifStream() {
  if (_sse) { _sse.close(); _sse = null; }
  if (typeof EventSource === 'undefined') { setInterval(() => USER && !sessionLocked() && loadNotifications(), 30000); return; }
  const src = _sse = new EventSource('/api/stream/notifications');
  src.addEventListener('notifications', () => { if (USER && !sessionLocked()) { loadNotifications(); refreshFrame(); } });
  src.addEventListener('reconnect', () => { if (_sse === src && USER && !sessionLocked()) _connectNotifStream(); });
  src.onerror = () => {
    src.close();
    if (_sse !== src) return;
    _sse = null;
    setTimeout(() => { if (USER && !_sse && !sessionLocked()) _connectNotifStream(); }, 30000);
  };
}

// ─── CADRE ────────────────────────────────────────────────────────────────────
function buildSidebar() {
  const role = _navRole();
  document.getElementById('sidebarNav').innerHTML = `
    <nav class="nav" aria-label="${t('Navigation principale')}">
      ${NAV[role].map(n => `
        <button type="button" class="nav-btn" data-view="${n.view}" onclick="showView('${n.view}')">${icon(n.icon)}${t(VIEW_TITLES[n.view])}<span class="nav-count" data-count="${n.view}"${n.id ? ` id="${n.id}"` : ''}></span></button>`).join('')}
    </nav>
    ${role === 'medecin' ? `
    <section class="day" aria-labelledby="dayTitle">
      <h2 class="day-title" id="dayTitle"></h2>
      <ul class="day-list" id="dayList"></ul>
    </section>` : ''}`;
  buildBottomNav();
  _markActiveNav();
  _renderDayList();
  Object.entries(_navCounts).forEach(([v, n]) => setNavCount(v, n));
}

function buildBottomNav() {
  document.getElementById('bottomNav').innerHTML = NAV[_navRole()].filter(n => n.short).map(n => `
    <button type="button" class="bottom-nav-item" data-view="${n.view}" onclick="showView('${n.view}')">
      <span class="bni-icon">${icon(n.icon, 21)}<span class="bni-count" data-count="${n.view}"></span></span><span>${t(n.short)}</span>
    </button>`).join('') + `
    <button type="button" class="bottom-nav-item" onclick="toggleMobileSidebar()" aria-controls="sidebar"><span class="bni-icon">${icon('menu', 21)}</span><span>${t('Menu')}</span></button>`;
}

function _markActiveNav() {
  const active = NAV_PARENT[currentView] || currentView;
  document.querySelectorAll('.nav-btn[data-view], .bottom-nav-item[data-view]').forEach(b => {
    if (b.dataset.view === active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

/** setNavCount(view, n) : nombre d'éléments en attente, menu latéral et téléphone. 0 = rien. */
const _navCounts = {};
function setNavCount(view, n) {
  _navCounts[view] = n;
  document.querySelectorAll(`[data-count="${view}"]`).forEach(el => {
    el.textContent = n > 0 ? (n > 99 ? '99+' : n) : '';
    el.style.display = '';
  });
}

/**
 * refreshFrame() : recharge les compteurs et la liste du jour. Appelé au démarrage,
 * chaque minute, et après toute écriture (voir api()). Rien à faire dans les écrans.
 */
async function refreshFrame() {
  if (!USER || sessionLocked()) return;
  if (USER.role === 'admin') {
    const s = await api('/api/admin/stats');
    if (s && !s.error && !sessionLocked()) setNavCount('admin-pending', s.pending || 0);
    return;
  }
  if (USER.role !== 'medecin') return;
  const rdvs = await api('/api/rdv');
  if (!Array.isArray(rdvs) || sessionLocked()) return;
  window._frameRdvs = rdvs;
  const today = todayISO();
  setNavCount('today', rdvs.filter(r => r.date === today && r.statut === 'arrivé').length);
  setNavCount('agenda', rdvs.filter(r => r.date >= today && ['en_attente', 'programmé'].includes(r.statut)).length);
  _renderDayList();
}

function _renderDayList() {
  const list = document.getElementById('dayList');
  if (!list) return;
  const lang = { ar: 'ar', en: 'en-GB' }[typeof _currentLang === 'undefined' ? 'fr' : _currentLang] || 'fr-FR';
  document.getElementById('dayTitle').textContent = new Date().toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });
  if (!window._frameRdvs) { list.innerHTML = ''; return; }
  const today = todayISO();
  const rows = window._frameRdvs.filter(r => r.date === today && r.statut !== 'annulé').sort((a, b) => (a.heure || '').localeCompare(b.heure || ''));
  // « Vu » : même règle que la page Journée (terminé, ou consultation enregistrée aujourd'hui).
  const seen = new Set((window._sidebarPatients || []).filter(p => p.last_consult === today).map(p => p.id));
  const openPid = currentView === 'patient-profile' ? currentPatientId : null;
  list.innerHTML = rows.map(r => {
    const name = `${r.patient_prenom || ''} ${r.patient_nom || ''}`.trim();
    return `<li><button type="button" class="day-item${r.statut === 'terminé' || seen.has(r.patient_id) ? ' is-done' : ''}" data-pid="${escA(r.patient_id)}" title="${escA(name)}"${r.patient_id === openPid ? ' aria-current="true"' : ''}><span class="day-time">${escH(r.heure)}</span><span class="day-name">${escH(name)}</span></button></li>`;
  }).join('') || `<li class="day-empty">${t('Aucun rendez-vous')}</li>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('.day-item[data-pid]');
  if (b) loadPatient(b.dataset.pid);
});

// ─── ROUTEUR ──────────────────────────────────────────────────────────────────
// L'historique est celui du navigateur : le bouton Retour de la page et celui du navigateur font la même chose.
let _navSeq = 0;
const _navKeys = {};
/**
 * navToken(key) → live() : protège tout ce qui suit un await.
 *   const live = navToken('messages'); const res = await api(…); if (!live()) return;
 * live() devient faux dès qu'on change d'écran ou de patient, ou que la session finit. Avec une clé, il devient
 * faux aussi quand un appel plus récent a pris la même clé : la dernière demande gagne toujours.
 */
function navToken(key) {
  const n = _navSeq, k = key ? (_navKeys[key] = (_navKeys[key] || 0) + 1) : 0;
  return () => n === _navSeq && (!key || _navKeys[key] === k) && !sessionLocked();
}

function goBack() { if (history.state?.d > 0) history.back(); }
addEventListener('popstate', e => {
  const st = e.state;
  if (!USER || !currentView || !st?.v || st.uid !== USER.id) return;
  const open = _topOverlay();
  if (sessionLocked() || open) {   // Retour ferme d'abord le dialogue ouvert, avec la même question qu'Échap
    history.pushState(_navState, '');
    if (open) _dismissOverlay(open);
    return;
  }
  // Dossier supprimé depuis : on passe au précédent.
  if (st.pid && window._sidebarPatients && !window._sidebarPatients.some(p => p.id === st.pid)) { if (st.d > 0) history.back(); else goHome(); return; }
  if (st.pid) currentPatientId = st.pid;
  _navState = st;
  showView(st.v, null, { history: 'none' });
});
let _navState = null;

function _patientTitle(pid) {
  const p = window._currentPatient?.id === pid ? window._currentPatient : (window._sidebarPatients || []).find(x => x.id === pid);
  return p ? _ptName(p) : null;
}

/**
 * showView(viewId, title) → Promise<boolean> : affiche un écran (vrai s'il est dessiné et toujours ouvert).
 * Chaque écran reçoit son propre conteneur : une réponse lente d'un écran quitté ne peut pas écraser le suivant.
 * showView(currentView) recharge l'écran sans perdre la position de défilement.
 */
function showView(viewId, title, { history: mode = 'push' } = {}) {
  closeMobileSidebar();
  if (!USER || sessionLocked()) return Promise.resolve(false);
  const role = _navRole();
  const extra = { medecin: ['unassigned-patients', 'patient-profile', 'liste-patients-anon'], admin: ['admin-create-medecin', 'admin-create-patient'], patient: [] }[role];
  if ((viewId === 'patient-profile' && !currentPatientId) || (viewId !== 'settings' && !extra.includes(viewId) && !NAV[role].some(n => n.view === viewId))) {
    viewId = NAV[role][0].view;
    title = null;
  }
  const pid = viewId === 'patient-profile' ? currentPatientId : null;
  if (pid) title = title || _patientTitle(pid);
  if (window._currentPatient && window._currentPatient.id !== pid && pid) window._currentPatient = null;
  const same = _navState && _navState.v === viewId && _navState.pid === pid && _navState.uid === USER.id;
  if (mode === 'replace' || !_navState) history.replaceState(_navState = { v: viewId, pid, uid: USER.id, d: (mode === 'replace' && history.state?.d) || 0 }, '');
  else if (mode === 'push' && !same) history.pushState(_navState = { v: viewId, pid, uid: USER.id, d: _navState.d + 1 }, '');

  const content = document.getElementById('mainContent');
  let root = content.querySelector(':scope > .view-root');
  const key = viewId + (pid || '');
  if (!root || root.dataset.view !== key) {
    root = document.createElement('div');
    root.className = 'view-root';
    root.dataset.view = key;
    root.lang = 'fr';
    root.innerHTML = skeletonHTML();
    _navSeq++;
    content.replaceChildren(root);
    content.scrollTop = 0;
  }
  currentView = viewId;
  setViewTitle(title);
  document.getElementById('topbarBackBtn').disabled = !(_navState.d > 0);
  _markActiveNav();
  _renderDayList();

  const render = {
    'dashboard-medecin': renderDashboardMedecin, 'dashboard-patient': renderDashboardPatient, 'agenda': renderAgenda,
    'questions-medecin': renderQuestionsMedecin, 'ai-assistant': renderAiAssistant, 'patients': renderPatients,
    'patient-profile': c => renderPatientProfile(c, currentPatientId), 'liste-patients-anon': renderListePatientsAnon,
    'mes-rdv': renderMesRdv, 'mes-documents': renderMesDocuments, 'mes-questions': renderMesQuestions, 'mes-messages': renderMesMessages,
    'today': renderTodayView, 'admin-dashboard': renderAdminDashboard, 'admin-pending': renderAdminPending, 'admin-users': renderAdminUsers,
    'admin-create-medecin': renderAdminCreateMedecin, 'admin-create-patient': renderAdminCreatePatient, 'admin-patients': renderAdminPatients,
    'admin-trash': renderAdminTrash, 'admin-security': renderAdminSecurityEvents, 'settings': renderSettings,
    'statistiques': renderStatistiques, 'unassigned-patients': renderUnassignedPatients,
  }[viewId];
  if (['patients', 'settings'].includes(viewId)) root.lang = _currentLang;   // écrans traduits
  const live = navToken();
  return Promise.resolve().then(() => render(root)).then(() => {
    if (live() && pid) setViewTitle(_patientTitle(pid));
    return live();
  }).catch(err => {
    if (!live()) return false;
    console.error('showView', viewId, err);
    const known = /introuvable|non trouvé|refusé/i.test(err.message || '');   // le serveur a répondu : réessayer n'y changera rien
    root.innerHTML = `<header class="page-head"><h1 class="page-title">${escH(title || t(VIEW_TITLES[viewId]))}</h1></header><div class="empty">${known && pid
      ? `<h2 class="empty-title">${t("Ce dossier n'est pas accessible")}</h2><p class="empty-text">${t("Il a été supprimé, ou il est suivi par un autre médecin.")}</p><button type="button" class="btn" onclick="showView('patients')">${t('Voir les patients')}</button>`
      : `<h2 class="empty-title">${t("Cette page n'a pas pu s'afficher")}</h2><p class="empty-text">${t('Vérifiez votre connexion, puis réessayez.')}</p><button type="button" class="btn" onclick="showView(currentView)">${icon('refresh', 15)}${t('Réessayer')}</button>`}</div>`;
    return false;
  });
}

/** Titre de l'onglet du navigateur, et titre de secours si la page n'a pas de h1. */
function setViewTitle(title) {
  const txt = title || t(VIEW_TITLES[currentView] || 'OphtalmoScan');
  document.getElementById('topbarTitle').textContent = txt;
  document.title = `${txt} · OphtalmoScan`;
}
