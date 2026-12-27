// ─── SESSION : EXPIRATION, RECONNEXION, ACTIVITÉ ──────────────────────────────
// Le serveur décide. La page n'envoie un signe de vie que si l'utilisateur agit vraiment ;
// ce qu'elle demande toute seule part avec l'en-tête X-Background et ne prolonge rien.
let _lock = null;            // { id, dirty, title } quand la connexion est affichée par-dessus l'application
let _leaving = false;        // rechargement voulu : pas d'avertissement du navigateur
let _probe = null;
const sessionLocked = () => !!_lock;

/** Y a-t-il une saisie pas encore enregistrée ? (dialogue modifié, ou texte tapé dans la page) */
function hasUnsaved() {
  return !!document.querySelector('.modal-overlay.open[data-dirty]')
    || [...document.querySelectorAll('#mainContent textarea')].some(t => t.value.trim() && t.value !== t.defaultValue);
}

/**
 * checkSession() → Promise<boolean> : demande au serveur si la session est encore ouverte, et affiche
 * la connexion sinon. api() le fait seul ; à appeler après un fetch ou un XHR qui répond 401 ou 403.
 */
function checkSession() {
  if (!USER || _lock) return Promise.resolve(!_lock);
  return _probe || (_probe = (async () => {
    try {
      const r = await fetch('/me', { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Background': '1' } });
      if (r.status === 401) lockSession();
      else if (r.ok) {
        const me = await r.json();
        USER.session_idle_timeout = me.session_idle_timeout;
        // Un autre compte s'est connecté dans un autre onglet : ne rien garder du précédent.
        if (me.id !== USER.id) _reloadClean();
      }
    } catch { /* réseau coupé : on ne sait pas, on ne change rien */ }
    _probe = null;
    return !_lock;
  })());
}
function _reloadClean() { _leaving = true; document.body.classList.add('session-locked'); history.replaceState(null, ''); location.reload(); }

/** Session finie : la connexion couvre tout, l'application est retirée de l'écran. */
function lockSession() {
  if (_lock || !USER) return;
  const dirty = !!currentView && hasUnsaved();
  _lock = { id: USER.id, dirty, title: document.title };
  _dismissWarn();
  if (_sse) { _sse.close(); _sse = null; }
  document.body.classList.add('session-locked');   // ui.css : rien d'autre que #loginScreen n'est affiché
  document.title = 'OphtalmoScan';
  document.getElementById('toastContainer').replaceChildren();
  if (!dirty) {
    // Rien à sauver : on vide aussi le contenu, pas seulement l'affichage.
    document.querySelectorAll('.modal-overlay.open').forEach(_closeOverlay);
    ['mainContent', 'dayList', 'notifList', 'globalSearchDropdown'].forEach(id => document.getElementById(id)?.replaceChildren());
    window._sidebarPatients = window._frameRdvs = window._notifs = window._currentPatient = null;
  }
  showAuthPanel('login');
  document.getElementById('loginPass').value = '';
  setLoginRole(USER.role === 'patient' ? 'patient' : 'medecin', document.querySelector(`.role-tab[data-role="${USER.role === 'patient' ? 'patient' : 'medecin'}"]`));
  const sub = document.getElementById('loginSubtitle');
  sub.dataset.text = sub.textContent;
  sub.textContent = `Votre session a expiré. Reconnectez-vous pour continuer.${dirty ? ' Ce que vous avez saisi est gardé.' : ''}`;
}

/** Appelé par initApp() après une connexion. Vrai si l'on reprend là où l'on en était. */
function _resumeSession() {
  if (!_lock) return false;
  if (USER.id !== _lock.id || !currentView) { _reloadClean(); return true; }
  const { dirty, title } = _lock, sub = document.getElementById('loginSubtitle');
  _lock = null;
  sub.textContent = sub.dataset.text;
  document.body.classList.remove('session-locked');
  _extended();
  loadNotifications();
  refreshFrame();
  loadPatientsSidebar();
  _connectNotifStream();
  if (dirty) {
    document.title = title;
    _topOverlay()?.querySelector('.modal').focus({ preventScroll: true });
    toast('Vous êtes reconnecté. Votre saisie est toujours là, pensez à l\'enregistrer.', 'info');
  } else showView(currentView);
  return true;
}

// ── Activité ──
// L'heure du dernier signe de vie est partagée entre les onglets : l'un actif garde les autres ouverts.
const _SEEN = 'ophtalmo_seen', _started = Date.now();
let _lastAct = 0, _warnEl = null, _pinging = false;
function _extended() { try { localStorage.setItem(_SEEN, `${USER?.id}|${Date.now()}`); } catch { /* stockage bloqué */ } }
function _lastSeen() {
  const [id, at] = (localStorage.getItem(_SEEN) || '').split('|');
  return id === String(USER?.id) ? Number(at) : _started;
}
async function _keepAlive() {
  if (_pinging) return;
  _pinging = true;
  const me = await api('/me');
  if (me?.authenticated === false) await checkSession();
  else if (me?.session_idle_timeout && USER) USER.session_idle_timeout = me.session_idle_timeout;
  _pinging = false;
}
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => document.addEventListener(ev, () => {
  _lastAct = Date.now();
  if (_warnEl) { _dismissWarn(); _keepAlive(); }
}, { passive: true, capture: true }));

function _dismissWarn() { _warnEl?.remove(); _warnEl = null; }
function _showWarn(ms) {
  const txt = ms > 60000 ? `${Math.ceil(ms / 60000)} minutes` : ms > 30000 ? 'une minute' : 'quelques secondes';
  if (!_warnEl) {
    _warnEl = document.createElement('div');
    _warnEl.className = 'session-warning';
    _warnEl.setAttribute('role', 'alert');
    _warnEl.innerHTML = '<span></span><button type="button" class="btn btn-sm">Rester connecté</button>';   // tout clic prolonge
    document.body.appendChild(_warnEl);
  }
  _warnEl.firstElementChild.textContent = `Sans action de votre part, la session se ferme dans ${txt}.`;
}
function _sessionTick() {
  if (!USER || _lock || !currentView) return;
  const limit = Number(USER.session_idle_timeout) * 60000;
  if (!limit) { checkSession(); return; }
  const seen = _lastSeen(), since = Date.now() - seen, left = limit - since;
  if (left <= 0) { _dismissWarn(); checkSession(); return; }
  if (_lastAct > seen && since > Math.min(240000, limit / 3)) { _dismissWarn(); _keepAlive(); return; }
  if (left <= Math.min(120000, limit / 2)) _showWarn(left); else _dismissWarn();
}
setInterval(_sessionTick, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession(); });

addEventListener('beforeunload', e => { if (!_leaving && !_lock && USER && hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });
