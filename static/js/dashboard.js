// ─── OUTILS COMMUNS AUX ÉCRANS DU JOUR ────────────────────────────────────────
const _toMin = h => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); return m ? +m[1] * 60 + +m[2] : null; };
const _toHM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const _nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const _isoPlus = (iso, days) => { const [y, m, d] = iso.split('-').map(Number); return todayISO(new Date(y, m - 1, d + days)); };
const _isoDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const _dayName = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => _isoDate(iso).toLocaleDateString('fr-FR', opts);
const _cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const _pl = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const _since = m => m < 1 ? "à l'instant" : m < 60 ? `depuis ${m} min` : `depuis ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
/** fmtWhen au milieu d'une phrase : « aujourd'hui à 09:10 », « le 3 mai ». */
const _whenLow = d => { const s = fmtWhen(d); return /^\d/.test(s) ? `le ${s}` : s.charAt(0).toLowerCase() + s.slice(1); };
const _rdvName = r => `${r.patient_prenom || ''} ${r.patient_nom || ''}`.trim() || r.patient_id;
const _byHour = (a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || ''));
/** Un échec de chargement affiche la page d'erreur commune (showView) avec « Réessayer ». */
function _mustList(res) { if (!Array.isArray(res)) throw new Error(res?.error || 'Chargement impossible'); return res; }

/** Vu : marqué terminé, ou consultation de ce jour déjà dans le dossier. Même règle dans la Journée, la salle d'attente et le menu. */
const _isSeen = r => r.statut === 'terminé' || (!['arrivé', 'en_cours', 'annulé'].includes(r.statut) && (window._sidebarPatients || []).find(p => p.id === r.patient_id)?.last_consult === r.date);
/** Espace insécable avant ? ! : ; pour qu'une ligne ne commence jamais par ce signe. */
const _nb = s => s.replace(/ ([?!:;»])/g, '\u00a0$1');

let _dayRdvs = [];
let _closeUndo = null;
/** Un seul « Annuler » à la fois : un ancien ne doit pas défaire une étape plus récente. */
function _undoToast(msg, onUndo) { _closeUndo?.(); _closeUndo = showUndoToast(msg, onUndo); }
/** Retrouve un rendez-vous déjà chargé, quel que soit l'écran. */
function findRdv(id) {
  for (const list of [_dayRdvs, typeof _allRdvs === 'undefined' ? [] : _allRdvs, window._frameRdvs || []]) {
    const r = list.find(x => x.id === id);
    if (r) return r;
  }
  return null;
}

/**
 * Actions d'un rendez-vous. Dans n'importe quel écran du médecin :
 * <… data-rid="RDV1"> … <button data-act="arrive"> … </…>
 */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'), row = b?.closest('[data-rid]');
  if (row) rdvAction(b.dataset.act, row.dataset.rid);
});
function rdvAction(act, rid) {
  const r = findRdv(rid);
  if (!r) return;
  if (document.getElementById('modalDynamic')?.classList.contains('open')) closeModal();   // action lancée depuis le détail de l'agenda
  const statut = { arrive: 'arrivé', start: 'en_cours', finish: 'terminé', reopen: 'en_cours', absent: 'annulé' }[act];
  if (statut) return setCheckin(rid, statut);
  if (act === 'open') return loadPatient(r.patient_id);
  if (act === 'edit') return openRdvForm({ rdv: r });
  if (act === 'message') return openMessageModal(r.patient_id, rid, `${_normRdvType(r.type)}, ${fmtDate(r.date)} ${r.heure}`);
  if (act === 'confirm') return decideRdv(rid, 'confirmé');
  if (act === 'refuse') return decideRdv(rid, 'annulé');
  if (act === 'delete') return deleteRdv(rid);
}

/** Entrées du menu « Autres actions » d'un rendez-vous, selon son statut. */
function rdvMenuHTML(r, { open = true } = {}) {
  const item = (act, ic, label, cls = '') => `<button type="button" class="menu-item ${cls}" data-act="${act}">${icon(ic)}${label}</button>`;
  const s = r.statut, today = r.date === todayISO(), over = ['terminé', 'annulé'].includes(s);
  const steps = [
    s === 'en_attente' ? item('confirm', 'check', 'Confirmer') + item('refuse', 'x', 'Refuser') : '',
    s === 'programmé' ? item('confirm', 'check', 'Marquer comme confirmé') : '',
    today && !over && !['arrivé', 'en_cours'].includes(s) ? item('arrive', 'waiting', 'Le patient est arrivé') : '',
    today && !over && s !== 'en_cours' ? item('start', 'play', 'Faire entrer') : '',
    today && !over ? item('finish', 'check', 'Marquer comme terminé') : '',
    today && s === 'terminé' ? item('reopen', 'undo', 'Remettre en consultation') : '',
  ].join('');
  return `<details class="menu"><summary class="btn btn-icon btn-sm btn-quiet" aria-label="Autres actions, ${escA(_rdvName(r))}">${icon('dots', 15)}</summary>
    <div class="menu-list">${open ? item('open', 'user', 'Ouvrir le dossier') : ''}${steps}${open || steps ? '<hr>' : ''}
      ${item('edit', 'edit', 'Modifier ou déplacer')}${item('message', 'mail', 'Envoyer un message')}
      <hr>${over ? '' : item('absent', 'x', "Annuler le rendez-vous")}${item('delete', 'trash', 'Supprimer', 'danger')}</div></details>`;
}

/** Suite d'un message de réussite : dit ce qu'il en est de l'e-mail, sans promettre. */
const _mailNote = s => ({ en_cours: ", e-mail en cours d'envoi", non_configure: ". Aucun e-mail n'est parti : l'envoi n'est pas activé", sans_adresse: ". Pas d'e-mail : ce patient n'a pas d'adresse" }[s] || '');

/** Confirmer ou refuser une demande. Le patient est prévenu par e-mail quand c'est confirmé. */
function decideRdv(rid, statut) { return once(`rdv-${rid}`, () => _decideRdv(rid, statut)); }
async function _decideRdv(rid, statut) {
  const r = findRdv(rid), before = r?.statut || 'en_attente';
  const res = await api(`/api/rdv/${rid}/valider`, 'POST', { statut });
  if (!res.ok) { toast(res.error || "Le rendez-vous n'a pas pu être modifié", 'error'); return false; }
  showView(currentView);
  loadNotifications();
  const who = r ? _rdvName(r) : 'Rendez-vous';
  if (statut === 'confirmé') toast(`Rendez-vous de ${who} confirmé${_mailNote(res.email)}`);
  else _undoToast(`Rendez-vous de ${who} annulé`, async () => { await api(`/api/rdv/${rid}`, 'PUT', { statut: before }); showView(currentView); });
}

/** Étape en salle d'attente : arrivé, en_cours, terminé. L'heure est notée par le serveur. */
function setCheckin(rdvId, statut) { return once(`rdv-${rdvId}`, () => _setCheckin(rdvId, statut)); }
async function _setCheckin(rdvId, statut) {
  const r = findRdv(rdvId), res = await api(`/api/rdv/${rdvId}`, 'PUT', { statut });
  if (!res.ok) { toast(res.error || "Le statut n'a pas pu être changé", 'error'); return false; }
  showView(currentView);
  const who = r ? _rdvName(r) : 'Le patient';
  const msg = { 'arrivé': `${who} : arrivée notée à ${res.arrive_at}`, 'en_cours': `${who} : consultation commencée`, 'terminé': `${who} : consultation terminée`, 'annulé': `Rendez-vous de ${who} annulé` }[statut];
  _undoToast(msg || 'Statut modifié', async () => { await api(`/api/rdv/${rdvId}`, 'PUT', { statut: res.old_statut }); showView(currentView); });
}

// Les écrans du jour suivent l'horloge : redessin chaque minute, sans gêner une action en cours.
setInterval(() => {
  if (!USER || document.hidden || _topOverlay() || document.querySelector('details.menu[open]')) return;
  if (currentView === 'dashboard-medecin') _jrRefresh();
  if (currentView === 'today' && window._frameRdvs) { _dayRdvs = window._frameRdvs || _dayRdvs; _wrDraw(); }
}, 60000);

// ─── JOURNÉE ──────────────────────────────────────────────────────────────────
const _jr = { patients: {}, notifs: [], gaps: [], questions: [], docs: [], showPast: false, allTodo: false };

async function renderDashboardMedecin(c) {
  const [patients, rdvs, notifs, gaps, questions, docs] = await Promise.all([
    api('/api/patients'), api('/api/rdv'), api('/api/notifications'), api('/api/postop-gaps'), api('/api/questions'), api('/api/agenda/documents-a-valider'),
  ]);
  _dayRdvs = _mustList(rdvs);
  if (Array.isArray(patients)) window._sidebarPatients = patients;
  const ok = x => Array.isArray(x) ? x : [];
  Object.assign(_jr, { patients: Object.fromEntries(ok(patients).map(p => [p.id, p])), notifs: ok(notifs), gaps: ok(gaps), questions: ok(questions), docs: ok(docs) });
  // Une liste qui n'a pas chargé ne doit pas passer pour une liste vide.
  _jr.partial = [patients, gaps, questions, docs].some(x => !Array.isArray(x));
  const draft = document.getElementById('noteInput')?.value || '';
  c.innerHTML = `
    <header class="page-head">
      <div class="page-head-row">
        <div class="page-head-text"><h1 class="page-title" id="jrTitle"></h1><p class="page-meta" id="jrMeta"></p></div>
        <div class="page-actions">
          <button type="button" class="btn" onclick="showView('today')">${icon('waiting', 15)}Salle d'attente</button>
          <button type="button" class="btn" onclick="openAddRdv(null)">${icon('plus', 15)}Nouveau rendez-vous</button>
        </div>
      </div>
    </header>
    <div class="split jr">
      <div class="split-main">
        <div id="jrFocus"></div>
        <button type="button" class="btn btn-block jr-jump" id="jrJump" onclick="document.getElementById('jrTodo').scrollIntoView()"></button>
        <section class="section" id="jrDay" aria-label="Rendez-vous du jour"></section>
        <section class="section" id="jrNext" aria-label="Prochain jour"></section>
      </div>
      <aside class="split-side">
        <section class="section" id="jrTodo" aria-label="À traiter"></section>
        <section class="section" aria-labelledby="jrNotesT">
          <h2 class="section-title" id="jrNotesT">Notes rapides</h2>
          <form class="jr-note" onsubmit="event.preventDefault();addNote()">
            <label class="sr-only" for="noteInput">Nouvelle note</label>
            <input class="input" id="noteInput" placeholder="Écrire une note" value="${escA(draft)}"><button type="submit" class="btn">Ajouter</button>
          </form>
          <div id="notesList">${renderNotesList()}</div>
        </section>
        <section class="section" aria-labelledby="jrActT">
          <div class="section-head"><h2 class="section-title" id="jrActT">Activité récente</h2>${_jr.notifs.length ? '<button type="button" class="btn btn-quiet btn-sm" onclick="clearActivite()">Tout effacer</button>' : ''}</div>
          ${_jr.notifs.length ? `<div class="jr-activity">${_jr.notifs.slice(0, 5).map(notifItemHTML).join('')}</div>` : '<p class="muted">Rien de nouveau.</p>'}
        </section>
      </aside>
    </div>`;
  _jrDraw();
}

/** Recharge les rendez-vous et redessine sans toucher à la note en cours de saisie. */
async function _jrRefresh() {
  const rdvs = await api('/api/rdv', 'GET', null, { background: true });
  if (!Array.isArray(rdvs) || currentView !== 'dashboard-medecin' || _topOverlay() || document.querySelector('details.menu[open]')) return;
  _dayRdvs = rdvs;
  _jrDraw();
}

/** État d'un rendez-vous du jour, en mots de cabinet. */
function _jrState(r, now) {
  const t = _toMin(r.heure);
  if (r.statut === 'annulé') return { k: 'off', html: '<span class="status status-off">Annulé</span>' };
  if (r.statut === 'en_cours') return { k: 'cours', html: '<span class="status status-info">En consultation</span>', sub: r.debut_at ? `depuis ${r.debut_at}` : '' };
  if (r.statut === 'arrivé') return { k: 'salle', html: '<span class="status status-info">En salle d\'attente</span>', sub: r.arrive_at ? _since(Math.max(0, now - _toMin(r.arrive_at))) : '' };
  if (_isSeen(r)) return { k: 'vu', html: `<span class="status status-off">${icon('check', 14)}Vu</span>` };
  if (t !== null && t + 30 <= now) return { k: 'passe', html: '<span class="status status-off">Heure passée</span>' };
  return r.statut === 'confirmé' ? { k: 'avenir', html: '<span class="status status-ok">Confirmé</span>' } : { k: 'avenir', html: `<span class="status status-warn">${escH(RDV_STATUTS[r.statut] || r.statut)}</span>` };
}

/** Le patient à montrer en haut : en consultation, sinon arrivé le premier, sinon le prochain à venir. */
function _jrFocusRdv(rows) {
  const first = k => rows.find(x => x.s.k === k);
  const waiting = rows.filter(x => x.s.k === 'salle').sort((a, b) => (a.r.arrive_at || a.r.heure).localeCompare(b.r.arrive_at || b.r.heure))[0];
  return first('cours') || waiting || first('avenir') || null;
}

const _MES = ['av_od', 'av_og', 'to_od', 'to_og'];
const _mesDates = p => [...new Set(_MES.filter(k => p[k]).map(k => p[`${k}_date`]))];
/** Titre des mesures : leur propre date, jamais celle d'une visite où rien n'a été mesuré. */
function _jrMeasureTitle(p) {
  const d = _mesDates(p);
  return d.length !== 1 ? 'Dernières mesures' : d[0] === p.last_consult ? `Dernière visite, ${fmtDate(d[0])}` : `Mesures du ${fmtDate(d[0])}, pas à la dernière visite`;
}
/** Une valeur, avec sa date en dessous quand les quatre mesures ne sont pas du même jour. */
const _dated = (p, k, html) => !p[k] ? '' : html(p[k]) + (_mesDates(p).length > 1 ? `<span class="jr-date">${fmtDate(p[`${k}_date`])}</span>` : '');
const _measureRow = (label, od, og) => `<tr><th scope="row">${label}</th>${_eyes(`<td>${od || _none}</td>`, `<td>${og || _none}</td>`)}</tr>`;

function _jrDraw() {
  if (!document.getElementById('jrDay')) return;
  const today = todayISO(), now = _nowMin();
  document.getElementById('jrTitle').textContent = _cap(_dayName(today));   // aussi juste après minuit
  const all = _dayRdvs.filter(r => r.date === today).sort(_byHour).map(r => ({ r, s: _jrState(r, now) }));
  const rows = all.filter(x => x.s.k !== 'off'), cancelled = all.length - rows.length;
  const focus = _jrFocusRdv(rows), vus = rows.filter(x => x.s.k === 'vu').length;
  const missed = rows.filter(x => x.s.k === 'passe');
  const left = rows.filter(x => ['avenir', 'salle', 'cours'].includes(x.s.k)).length;
  const last = rows[rows.length - 1];

  document.getElementById('jrMeta').textContent = !rows.length ? 'Aucun rendez-vous aujourd\'hui.'
    : !left ? `${_pl(rows.length, 'rendez-vous', 'rendez-vous')} aujourd'hui. Le dernier était à ${last.r.heure}.`
    : `${_pl(rows.length, 'rendez-vous', 'rendez-vous')}, ${vus ? `${_pl(vus, 'patient vu', 'patients vus')}, ` : ''}encore ${left}. Dernier à ${last.r.heure}.`;

  const nextRow = _dayRdvs.filter(r => r.date > today && r.statut !== 'annulé').sort(_byHour)[0];
  document.getElementById('jrFocus').innerHTML = focus ? _jrFocusHTML(focus)
    : rows.length ? `<section class="jr-focus jr-evening"><div><h2 class="jr-name">La journée est finie</h2>
        <p class="jr-line">${missed.length ? `${missed.length > 1 ? `${missed.length} rendez-vous ne sont` : "1 rendez-vous n'est"} pas marqué${missed.length > 1 ? 's' : ''} comme terminé${missed.length > 1 ? 's' : ''}. S'il y a eu des absents, annulez-les d'abord.` : 'Tous les patients du jour ont été vus.'}</p></div>
        ${missed.length ? `<button type="button" class="btn" onclick="finishPastRdvs()">${icon('check', 15)}${missed.length > 1 ? 'Tout marquer comme terminé' : 'Marquer comme terminé'}</button>` : ''}</section>`
    : `<section class="jr-focus jr-evening"><div><h2 class="jr-name">Pas de rendez-vous aujourd'hui</h2><p class="jr-line">${nextRow ? `Prochain rendez-vous ${_dayName(nextRow.date)} à ${escH(nextRow.heure)}, ${escH(_rdvName(nextRow))}.` : 'Aucun rendez-vous à venir.'}</p></div>
        <button type="button" class="btn" onclick="showView('agenda')">Ouvrir l'agenda</button></section>`;

  // Journée chargée : les patients déjà passés se replient pour laisser la suite à l'écran.
  const done = rows.filter(x => ['vu', 'passe'].includes(x.s.k) && x !== focus);
  const fold = left > 0 && rows.length > 10 && done.length > 3;
  const visible = fold && !_jr.showPast ? rows.filter(x => !done.includes(x)) : rows;
  const day = document.getElementById('jrDay');
  day.hidden = !rows.length && !cancelled;
  day.innerHTML = `
    <div class="section-head"><h2 class="section-title">Rendez-vous du jour</h2>
      ${fold ? `<button type="button" class="btn btn-sm btn-quiet" aria-expanded="${_jr.showPast}" onclick="_jr.showPast=!_jr.showPast;_jrDraw()">${icon(_jr.showPast ? 'chevron-up' : 'chevron-down', 14)}${_jr.showPast ? 'Masquer' : 'Afficher'} les ${done.length} passés</button>` : ''}</div>
    <table class="table jr-table">
      <thead><tr><th scope="col" rowspan="2">Heure</th><th scope="col" rowspan="2">Patient</th><th scope="col" rowspan="2" class="jr-motif">Motif</th>
        <th scope="colgroup" colspan="2" class="jr-eye jr-over">Dernière acuité</th><th scope="colgroup" colspan="2" class="jr-eye jr-over">Dernier tonus</th>
        <th scope="col" rowspan="2">État</th><th scope="col" rowspan="2"><span class="sr-only">Actions</span></th></tr>
        <tr>${_eyes('<th scope="col" class="jr-eye">OD</th>', '<th scope="col" class="jr-eye">OG</th>').repeat(2)}</tr></thead>
      <tbody>${visible.map(x => _jrRow(x, x === focus)).join('')}</tbody>
    </table>
    ${cancelled ? `<p class="muted jr-cancel">${_pl(cancelled, 'rendez-vous annulé', 'rendez-vous annulés')} aujourd'hui.</p>` : ''}`;
  _jrDrawNext(today, !left);
  _jrDrawTodo();
}

function _jrFocusHTML({ r, s }) {
  const p = _jr.patients[r.patient_id] || {}, age = _ptAge(p.ddn), more = (p.antecedents_total || 0) - (p.antecedents || []).length;
  const label = s.k === 'cours' ? `En consultation${r.debut_at ? ` depuis ${r.debut_at}` : ''}`
    : s.k === 'salle' ? `En salle d'attente${s.sub ? `, ${s.sub}` : ''}` : `Prochain patient, ${r.heure}`;
  const cond = (p.antecedents || []).join(', ') + (more > 0 ? ` et ${more} ${more > 1 ? 'autres' : 'autre'}` : '');
  const step = s.k === 'cours' ? ['finish', 'Terminer'] : s.k === 'salle' ? ['start', 'Faire entrer'] : ['arrive', 'Noter son arrivée'];
  const measures = p.av_od || p.av_og || p.to_od || p.to_og;
  return `<section class="jr-focus" data-rid="${escA(r.id)}" aria-labelledby="jrFocusN">
    <div class="jr-who">
      <p class="jr-label">${escH(label)}</p>
      <h2 class="jr-name" id="jrFocusN">${escH(_rdvName(r))}</h2>
      <p class="jr-line">${age !== null ? `${age} ans, ` : ''}${escH(_normRdvType(r.type))}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}</p>
      ${cond ? `<p class="jr-line muted">${escH(cond)}</p>` : ''}
      ${r.notes ? `<p class="jr-line">Note : ${escH(r.notes)}</p>` : ''}
      <div class="btn-group"><button type="button" class="btn btn-primary" data-act="open">Ouvrir le dossier</button><button type="button" class="btn" data-act="${step[0]}">${step[1]}</button></div>
    </div>
    <div class="jr-last">${measures ? `
      <table class="jr-eyes"><caption>${escH(_jrMeasureTitle(p))}</caption>
        <thead><tr><td></td>${_eyes('<th scope="col">OD</th>', '<th scope="col">OG</th>')}</tr></thead>
        <tbody>${_measureRow('Acuité', _dated(p, 'av_od', escH), _dated(p, 'av_og', escH))}${_measureRow('Tonus <span class="muted">mmHg</span>', _dated(p, 'to_od', _iopHTML), _dated(p, 'to_og', _iopHTML))}</tbody></table>`
      : `<p class="muted">${p.last_consult ? 'Pas de mesure enregistrée.' : 'Première visite, aucune mesure enregistrée.'}</p>`}</div>
  </section>`;
}

function _jrRow({ r, s }, current) {
  const p = _jr.patients[r.patient_id] || {}, past = ['vu', 'passe'].includes(s.k), motif = escH(_normRdvType(r.type));
  const eye = (od, og) => _eyes(`<td class="num jr-eye">${od || _none}</td>`, `<td class="num jr-eye">${og || _none}</td>`);
  const m = [['OD', p.av_od, p.to_od], ['OG', p.av_og, p.to_og]].filter(x => x[1] || x[2]).map(([o, av, to]) => `<span>${o} ${[av && escH(av), to && `${_iopHTML(to)} mmHg`].filter(Boolean).join(', ')}</span>`).join('');
  return `<tr data-rid="${escA(r.id)}"${past ? ' class="is-past"' : ''}${current ? ' aria-current="true"' : ''}>
    <td class="num jr-time">${escH(r.heure)}</td>
    <td class="jr-pat"><button type="button" class="row-open" data-act="open">${escH(_rdvName(r))}</button><div class="cell-sub jr-motif-sub">${motif}</div>${r.urgent ? '<div class="alert-text">Urgent</div>' : ''}${m ? `<div class="jr-m">${m}</div>` : ''}${m && measuresNote(p) ? `<div class="cell-sub">${escH(measuresNote(p))}</div>` : ''}</td>
    <td class="jr-motif">${motif}</td>
    ${eye(escH(p.av_od), escH(p.av_og))}${eye(_iopHTML(p.to_od), _iopHTML(p.to_og))}
    <td class="jr-state">${s.html}${s.sub ? `<div class="cell-sub">${escH(s.sub)}</div>` : ''}</td>
    <td class="cell-actions">${rdvMenuHTML(r)}</td></tr>`;
}

/** Demain, ou le prochain jour qui a des rendez-vous. */
function _jrDrawNext(today, evening) {
  const tomorrow = _isoPlus(today, 1), coming = _dayRdvs.filter(r => r.date > today && r.statut !== 'annulé').sort(_byHour);
  const date = coming[0]?.date || tomorrow, list = coming.filter(r => r.date === date), max = evening ? 12 : 6;
  document.getElementById('jrNext').innerHTML = `
    <div class="section-head"><h2 class="section-title">${date === tomorrow ? `Demain, ${_dayName(date)}` : _cap(_dayName(date))}</h2><button type="button" class="btn btn-sm" onclick="showView('agenda')">Voir l'agenda</button></div>
    ${date !== tomorrow ? '<p class="muted jr-cancel">Aucun rendez-vous demain.</p>' : ''}
    ${list.length ? `<ul class="list">${list.slice(0, max).map(r => `
      <li class="list-row is-link" data-rid="${escA(r.id)}"><span class="list-time">${escH(r.heure)}</span>
        <div class="list-main"><button type="button" class="row-open" data-act="open">${escH(_rdvName(r))}</button><div class="list-sub">${escH(_normRdvType(r.type))}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}</div></div>
        <div class="list-end">${r.statut === 'confirmé' ? '<span class="status status-ok">Confirmé</span>' : '<span class="status status-warn">À confirmer</span>'}</div></li>`).join('')}</ul>
      ${list.length > max ? `<p class="muted jr-cancel">Et ${list.length - max} autres.</p>` : ''}` : '<p class="muted">Aucun rendez-vous demain.</p>'}`;
}

/** Une seule liste, du plus urgent au moins urgent. */
function _jrTodoItems() {
  const today = todayISO();
  const pending = _dayRdvs.filter(r => r.statut === 'en_attente' && r.date >= today).sort(_byHour);
  const when = r => r.date === today ? `aujourd'hui à ${r.heure}` : r.date === _isoPlus(today, 1) ? `demain à ${r.heure}` : `${fmtDate(r.date)} à ${r.heure}`;
  const rdvItem = r => ({ rid: r.id, name: _rdvName(r), what: `${r.urgent ? '<span class="alert-text">Demande urgente</span>' : 'Demande de rendez-vous'}, ${escH(when(r))}`, sub: escH(_normRdvType(r.type)), act: ['confirm', 'Confirmer'], menu: rdvMenuHTML(r) });
  const menu = (name, items) => `<details class="menu"><summary class="btn btn-icon btn-sm btn-quiet" aria-label="Autres actions, ${escA(name)}">${icon('dots', 15)}</summary><div class="menu-list">${items}</div></details>`;
  const mi = (todo, ic, label) => `<button type="button" class="menu-item" data-todo="${todo}">${icon(ic)}${label}</button>`;
  return [
    ...pending.filter(r => r.urgent).map(rdvItem),
    ...Object.values(_jr.gaps.reduce((o, g) => { (o[g.patient_id] ||= []).push(g); return o; }, {})).map(l => {   // un seul rappel par patient opéré
      const g = l[0], late = x => Math.round((_isoDate(today) - _isoDate(x.date_prevue)) / 86400000), name = `${g.prenom} ${g.nom}`.trim();
      return l.length > 1
        ? { id: g.id, kind: 'gap', name, what: `${l.length} contrôles post-opératoires <span class="alert-text">en retard</span>`, sub: `Jusqu'à ${_pl(late(g), 'jour')} de retard`, todo: ['file', 'Voir le suivi'] }
        : { id: g.id, kind: 'gap', name, what: `Contrôle post-opératoire, ${escH(_suiviLabel(g.etape).toLowerCase())}`, sub: `<span class="alert-text">${_pl(late(g), 'jour')} de retard</span>, prévu le ${fmtDate(g.date_prevue)}`, todo: ['plan', 'Planifier'], menu: menu(name, mi('done', 'check', 'Marquer comme fait') + mi('file', 'user', 'Ouvrir le dossier')) };
    }),
    ..._jr.questions.filter(q => q.statut === 'en_attente').reverse().map(q => ({ id: q.id, kind: 'q', name: `${q.patient_prenom} ${q.patient_nom}`.trim(), what: q.question ? `<span class="jr-clip">${escH(q.question)}</span>` : 'Question vocale', sub: `Reçue ${escH(_whenLow(q.date))}${q.reponse_ia ? '. Brouillon IA à vérifier' : ''}`, todo: ['answer', 'Répondre'] })),
    ...pending.filter(r => !r.urgent).map(rdvItem),
    ..._jr.docs.map(d => { const name = `${d.prenom} ${d.nom}`.trim(); return { id: d.id, kind: 'doc', name, what: `Document à valider : ${escH(d.type)}`, sub: `Envoyé le ${fmtDate(d.date)}`, todo: ['file', 'Voir'], menu: menu(name, mi('valid', 'check', 'Marquer comme validé')) }; }),
  ];
}
function _jrDrawTodo() {
  const items = _jrTodoItems(), shown = _jr.allTodo ? items : items.slice(0, 6);
  const jump = document.getElementById('jrJump'), urgent = _dayRdvs.filter(r => r.urgent && r.statut === 'en_attente' && r.date >= todayISO()).length;
  jump.classList.toggle('has-none', !items.length);
  jump.innerHTML = `À traiter : ${items.length}${urgent ? `, <span class="alert-text">dont ${_pl(urgent, 'urgent')}</span>` : ''}`;
  document.getElementById('jrTodo').innerHTML = `
    <div class="section-head"><h2 class="section-title">À traiter${items.length ? `<span class="tab-count">${items.length}</span>` : ''}</h2></div>
    ${_jr.partial ? `<div class="notice notice-warn">${icon('alert')}<div>Une partie de cette liste n'a pas pu être chargée.</div><button type="button" class="btn btn-sm" onclick="showView(currentView)">Réessayer</button></div>` : ''}
    ${items.length ? `<ul class="list jr-todo">${shown.map(i => `
      <li class="list-row"${i.rid ? ` data-rid="${escA(i.rid)}"` : ` data-todo-id="${escA(i.id)}" data-kind="${i.kind}"`}>
        <div class="list-main"><div class="list-title">${escH(i.name)}</div><div>${i.what}</div><div class="list-sub">${i.sub}</div></div>
        <div class="list-end"><button type="button" class="btn btn-sm" ${i.rid ? `data-act="${i.act[0]}"` : `data-todo="${i.todo[0]}"`}>${i.rid ? i.act[1] : i.todo[1]}<span class="sr-only">, ${escH(i.name)}</span></button>${i.menu || ''}</div></li>`).join('')}</ul>
      ${items.length > 6 ? `<button type="button" class="btn btn-sm btn-quiet jr-more" onclick="_jr.allTodo=!_jr.allTodo;_jrDrawTodo()">${_jr.allTodo ? 'Afficher moins' : `Afficher les ${items.length - 6} autres`}</button>` : ''}`
      : _jr.partial ? '' : '<p class="muted">Rien en attente.</p>'}`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-todo]'), row = b?.closest('[data-todo-id]');
  if (!row) return;
  const { todoId: id, kind } = row.dataset, act = b.dataset.todo;
  if (kind === 'q') { openQuestion(id); return; }
  const it = (kind === 'gap' ? _jr.gaps : _jr.docs).find(x => x.id === id);
  if (!it) return;
  if (act === 'plan') bookSuiviRdv(id, it.patient_id, _suiviLabel(it.etape), it.date_prevue < todayISO() ? todayISO() : it.date_prevue, '09:00');
  if (act === 'done') markSuiviDone(id, it.patient_id, it.etape, b);
  if (act === 'file') { window._pendingTab = kind === 'gap' ? 'suivi' : 'media'; loadPatient(it.patient_id); }
  if (act === 'valid') {
    const res = await api(`/api/patients/${it.patient_id}/documents/${id}/validate`, 'POST', {});
    if (!res.ok) { toast(res.error || "Le document n'a pas pu être validé", 'error'); return; }
    toast('Document validé');
    showView(currentView);
  }
});

/** Fin de journée : passe à « terminé » tous les rendez-vous dont l'heure est passée. */
async function finishPastRdvs() {
  const now = _nowMin(), today = todayISO();
  const list = _dayRdvs.filter(r => r.date === today && _jrState(r, now).k === 'passe');
  if (!list.length) return;
  if (!await confirmDialog({ title: list.length > 1 ? `Marquer ${list.length} rendez-vous comme terminés ?` : 'Marquer ce rendez-vous comme terminé ?', body: list.map(r => `${r.heure}  ${_rdvName(r)}`).join('\n'), confirmLabel: 'Marquer comme terminé' })) return;
  const done = [];
  for (const r of list) { const res = await api(`/api/rdv/${r.id}`, 'PUT', { statut: 'terminé' }); if (res.ok) done.push(r); }
  showView(currentView);
  if (done.length < list.length) toast(`${list.length - done.length} rendez-vous n'ont pas pu être modifiés`, 'error');
  if (done.length) _undoToast(`${done.length} rendez-vous ${done.length > 1 ? 'terminés' : 'terminé'}`, async () => { for (const r of done) await api(`/api/rdv/${r.id}`, 'PUT', { statut: r.statut }); showView(currentView); });
}

// ─── SALLE D'ATTENTE ──────────────────────────────────────────────────────────
async function renderTodayView(c) {
  const [rdvs] = await Promise.all([api('/api/rdv'), loadPatientsSidebar()]);   // patients : pour savoir qui est déjà vu
  _dayRdvs = _mustList(rdvs);
  c.innerHTML = `
    <header class="page-head"><div class="page-head-row">
      <div class="page-head-text"><h1 class="page-title">Salle d'attente</h1><p class="page-meta" id="wrMeta"></p></div>
      <div class="page-actions">
        <details class="menu"><summary class="btn btn-icon" aria-label="Autres actions">${icon('dots', 15)}</summary><div class="menu-list">
          <button type="button" class="menu-item" onclick="showView('today')">${icon('refresh')}Actualiser</button>
          <button type="button" class="menu-item" onclick="triggerEmailReminders()">${icon('mail')}Envoyer les rappels pour demain</button></div></details>
        <button type="button" class="btn" onclick="openAddRdv(null)">${icon('plus', 15)}Nouveau rendez-vous</button>
      </div></div></header>
    <div class="split wr"><div class="split-main" id="wrMain"></div><aside class="split-side" id="wrSide"></aside></div>`;
  _wrDraw();
}

function _wrDraw() {
  const main = document.getElementById('wrMain');
  if (!main) return;
  const now = _nowMin(), day = _dayRdvs.filter(r => r.date === todayISO()).sort(_byHour), of = (...s) => day.filter(r => s.includes(r.statut));
  const cours = of('en_cours'), salle = of('arrivé').sort((a, b) => (a.arrive_at || a.heure).localeCompare(b.arrive_at || b.heure));
  const attendus = day.filter(r => !['en_cours', 'arrivé', 'annulé'].includes(r.statut) && !_isSeen(r)), finis = day.filter(_isSeen), annules = of('annulé');
  const wait = r => r.arrive_at ? Math.max(0, now - _toMin(r.arrive_at)) : null;
  const longest = Math.max(0, ...salle.map(r => wait(r) || 0));
  document.getElementById('wrMeta').textContent = !day.length ? '' : salle.length
    ? `${_pl(salle.length, 'patient attend', 'patients attendent')}.${longest ? ` Attente la plus longue : ${longest} min.` : ''}` : 'Personne en salle d\'attente.';

  const row = (r, sub, end, late = '') => `<li class="list-row is-link" data-rid="${escA(r.id)}"><span class="list-time">${escH(r.heure)}</span>
    <div class="list-main"><button type="button" class="row-open" data-act="open">${escH(_rdvName(r))}</button><div class="list-sub">${escH(_normRdvType(r.type))}${late ? `, <span class="nowrap">${late}</span>` : ''}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}</div>${r.notes ? `<div class="list-sub">Note : ${escH(r.notes)}</div>` : ''}${sub ? `<div class="wr-sub">${sub}</div>` : ''}</div>
    <div class="list-end">${end}${rdvMenuHTML(r)}</div></li>`;
  const btn = (act, label, r, primary) => `<button type="button" class="btn btn-sm${primary ? ' btn-primary' : ''}" data-act="${act}">${label}<span class="sr-only">, ${escH(_rdvName(r))}</span></button>`;
  const block = (title, list, rows, empty) => `<section class="section"><div class="section-head"><h2 class="section-title">${title}${list.length ? `<span class="tab-count">${list.length}</span>` : ''}</h2></div>${list.length ? `<ul class="list">${rows}</ul>` : `<p class="muted">${empty}</p>`}</section>`;

  if (!day.length) {
    main.innerHTML = '<div class="empty"><h2 class="empty-title">Aucun rendez-vous aujourd\'hui</h2><p class="empty-text">Les patients du jour apparaissent ici, puis passent d\'une liste à l\'autre : attendus, en salle, en consultation, terminés.</p><button type="button" class="btn" onclick="openAddRdv(null)">Ajouter un rendez-vous</button></div>';
    document.getElementById('wrSide').innerHTML = '<section class="section"><h2 class="section-title">Terminés</h2><p class="muted">Personne pour le moment.</p></section>';
    return;
  }
  main.innerHTML = `
    ${!cours.length && !salle.length ? '<section class="section"><p class="muted">Personne en consultation ni en salle d\'attente. Notez l\'arrivée d\'un patient avec le bouton « Arrivé ».</p></section>' : `${block('En consultation', cours, cours.map((r, i) => row(r, r.debut_at ? `Entré à ${escH(r.debut_at)}` : '', btn('finish', 'Terminer', r, i === 0))).join(''), 'Aucune consultation en cours.')}
    ${block("En salle d'attente", salle, salle.map((r, i) => row(r, r.arrive_at ? `Arrivé à ${escH(r.arrive_at)}, ${wait(r) < 1 ? "à l'instant" : `attend <strong>${_since(wait(r))}</strong>`}` : '', btn('start', 'Faire entrer', r, i === 0 && !cours.length))).join(''), "Personne n'attend.")}`}
    ${block('Attendus', attendus, attendus.map(r => { const late = now - _toMin(r.heure); return row(r, '', btn('arrive', 'Arrivé', r), late > 120 ? 'heure passée' : late > 0 ? `prévu il y a ${late < 60 ? `${late} min` : `${Math.floor(late / 60)} h ${String(late % 60).padStart(2, '0')}`}` : ''); }).join(''), 'Tous les patients du jour sont arrivés.')}`;
  const past = attendus.filter(r => _jrState(r, now).k === 'passe').length;
  document.getElementById('wrSide').innerHTML = `
    ${block('Terminés', finis, finis.map(r => `<li class="list-row is-link" data-rid="${escA(r.id)}"><span class="list-time">${escH(r.heure)}</span><div class="list-main"><button type="button" class="row-open" data-act="open">${escH(_rdvName(r))}</button><div class="list-sub">${r.debut_at && r.fin_at ? `De ${escH(r.debut_at)} à ${escH(r.fin_at)}` : r.fin_at ? `Terminé à ${escH(r.fin_at)}` : r.statut !== 'terminé' ? 'Consultation enregistrée' : escH(_normRdvType(r.type))}</div></div><div class="list-end">${rdvMenuHTML(r)}</div></li>`).join(''), 'Personne pour le moment.')}
    ${past > 1 ? `<button type="button" class="btn btn-sm wr-all" onclick="finishPastRdvs()">Marquer les ${past} passés comme terminés</button>` : ''}
    ${annules.length ? block('Annulés', annules, annules.map(r => `<li class="list-row" data-rid="${escA(r.id)}"><span class="list-time">${escH(r.heure)}</span><div class="list-main">${escH(_rdvName(r))}</div><div class="list-end">${rdvMenuHTML(r)}</div></li>`).join(''), '') : ''}`;
}

// ─── STATISTIQUES ─────────────────────────────────────────────────────────────
let _stats = null, _statsChart = null;
const _st = { serie: 'consults', table: false, top: 'diagnostics' };
const _ST_SERIES = {
  consults: { key: 'consults_per_month', label: 'Consultations', unit: ['consultation', 'consultations'] },
  rdv: { key: 'rdv_per_month', label: 'Rendez-vous', unit: ['rendez-vous', 'rendez-vous'] },
  patients: { key: 'patients_per_month', label: 'Nouveaux patients', unit: ['nouveau patient', 'nouveaux patients'] },
};
const _ST_TOPS = {
  diagnostics: { label: 'Diagnostics', col: 'Consultations', data: s => s.top_diagnostics },
  motifs: { label: 'Motifs de consultation', col: 'Consultations', data: s => s.top_motifs },
  types: { label: 'Types de rendez-vous', col: 'Rendez-vous', data: s => s.rdv_by_type.map(d => ({ label: _normRdvType(d.type), count: d.count })) },
  antecedents: { label: 'Antécédents', col: 'Patients', data: s => s.top_antecedents },
  chirurgies: { label: 'Chirurgies', col: 'Patients', data: s => s.surgery_types },
  ivt: { label: 'Produits injectés (IVT)', col: 'Injections', data: s => s.ivt_by_med },
};
const _pct = (n, tot) => tot && n ? `soit ${Math.round(n / tot * 100)} %` : '';
const _monthName = (ym, opts) => _isoDate(`${ym}-01`).toLocaleDateString('fr-FR', opts);

async function renderStatistiques(c) {
  const s = await api('/api/stats');
  if (!s || s.error) throw new Error(s?.error || 'Statistiques indisponibles');
  _stats = s;
  const ages = Object.entries(s.age_bands).map(([k, n]) => ({ label: `${k.replace('-', ' à ').replace('80+', '80 ans et plus')}${k === '80+' ? '' : ' ans'}`, count: n }));
  const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const f = s.sex_dist.F || 0, m = s.sex_dist.M || 0, nr = s.sex_dist['N/R'] || 0;
  const line = (label, value, note = '') => `<div><dt>${label}</dt><dd><strong>${value}</strong>${note ? `<span class="muted"> ${note}</span>` : ''}</dd></div>`;
  c.innerHTML = `
    <header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">Statistiques</h1>
      <p class="page-meta">Vos patients et votre activité, au ${fmtDate(todayISO())}.</p></div></div></header>
    ${!s.total_patients ? `<div class="empty"><h2 class="empty-title">Pas encore de chiffres</h2><p class="empty-text">Les statistiques se remplissent avec vos premiers patients et vos premières consultations.</p><button type="button" class="btn" onclick="showView('patients')">Aller aux patients</button></div>` : `
    <section class="section" aria-labelledby="stMonthT">
      <div class="section-head"><h2 class="section-title" id="stMonthT"></h2>
        <div class="btn-group"><div class="seg" role="group" aria-label="Donnée affichée">${Object.entries(_ST_SERIES).map(([k, d]) => `<button type="button" data-serie="${k}">${d.label}</button>`).join('')}</div>
          <button type="button" class="btn" id="stTableBtn"></button></div></div>
      <p class="muted" id="stMonthSum"></p>
      <div id="stMonth"></div>
    </section>
    <section class="section st-cols">
      <div><h2 class="section-title">Âge des patients</h2>${_barTable(ages, 'Tranche d\'âge', 'Patients')}</div>
      <div><h2 class="section-title">Rendez-vous par jour de la semaine</h2>${_barTable(s.rdv_per_weekday.map((d, i) => ({ label: days[i], count: d.count })), 'Jour', 'Rendez-vous')}</div>
    </section>
    <section class="section">
      <div class="section-head"><h2 class="section-title"><label for="stTop">Les plus fréquents</label></h2>
        <select class="input st-select" id="stTop">${Object.entries(_ST_TOPS).map(([k, d]) => `<option value="${k}"${k === _st.top ? ' selected' : ''}>${d.label}</option>`).join('')}</select></div>
      <div id="stTopBody"></div>
    </section>
    <section class="section st-cols">
      <div><h2 class="section-title">Patients</h2><dl class="dl dl-row">
        ${line('Patients suivis', s.total_patients, `dont ${_pl(f, 'femme')} et ${_pl(m, 'homme')}${nr ? `, ${nr} sans indication` : ''}`)}
        ${line('Nouveaux ce mois-ci', s.new_this_month)}
        ${line('Nouveaux par an', s.new_this_year, `en ${s.patients_per_year.at(-1).year}${s.patients_per_year.slice(0, -1).reverse().filter(y => y.count).map(y => `, ${y.count} en ${y.year}`).join('')}`)}
        ${line('Consultations', s.total_consults, `${String(s.avg_consults).replace('.', ',')} par patient en moyenne`)}
        ${line('Patients opérés', s.patients_with_surgery, _pct(s.patients_with_surgery, s.total_patients))}
        ${line('Injections (IVT)', s.total_ivt)}</dl></div>
      <div><h2 class="section-title">Rendez-vous</h2><dl class="dl dl-row">
        ${line("Aujourd'hui", s.rdv_today)}${line('Cette semaine', s.rdv_week)}${line('Ce mois-ci', s.rdv_month)}
        ${line('Au total', s.total_rdv, 'passés et à venir')}
        ${line('Confirmés', s.rdv_confirmed, _pct(s.rdv_confirmed, s.total_rdv))}
        ${line('Demandés', s.rdv_pending, _pct(s.rdv_pending, s.total_rdv))}
        ${line('Annulés', s.rdv_cancelled, _pct(s.rdv_cancelled, s.total_rdv))}
        ${line('Urgents', s.rdv_urgent, _pct(s.rdv_urgent, s.total_rdv))}</dl></div>
    </section>`}`;
  if (!s.total_patients) return;
  c.querySelector('.seg').onclick = e => { const b = e.target.closest('[data-serie]'); if (b) { _st.serie = b.dataset.serie; _drawStatsMonth(); } };
  document.getElementById('stTableBtn').onclick = () => { _st.table = !_st.table; _drawStatsMonth(); };
  document.getElementById('stTop').onchange = e => { _st.top = e.target.value; _drawStatsTop(); };
  _drawStatsMonth(); _drawStatsTop(); _sizeBars(c);
}

/** Barres horizontales qui sont aussi un vrai tableau : libellé, barre, valeur. */
function _barTable(rows, head, unit) {
  const max = Math.max(1, ...rows.map(r => r.count));
  return `<table class="bars"><thead class="sr-only"><tr><th scope="col">${head}</th><th scope="col">${unit}</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th scope="row">${escH(r.label)}</th><td><span class="bar" data-w="${r.count / max * 100}"></span><span class="bar-n">${r.count}</span></td></tr>`).join('')}</tbody></table>`;
}
function _sizeBars(root) { root.querySelectorAll('.bar[data-w]').forEach(b => b.style.setProperty('--w', b.dataset.w / 100)); }

function _drawStatsTop() {
  const d = _ST_TOPS[_st.top], rows = d.data(_stats) || [], el = document.getElementById('stTopBody');
  el.innerHTML = rows.length ? `<p class="muted">${d.col === 'Patients' ? 'Nombre de patients' : `Nombre de ${d.col.toLowerCase()}`}${rows.length >= 8 ? `, ${rows.length} premiers` : ''}</p>${_barTable(rows, d.label, d.col)}` : '<p class="muted">Aucune donnée enregistrée.</p>';
  _sizeBars(el);
}

function _drawStatsMonth() {
  const box = document.getElementById('stMonth');
  if (!box) return;
  const d = _ST_SERIES[_st.serie], rows = _stats[d.key], total = rows.reduce((n, r) => n + r.count, 0), full = r => _cap(_monthName(r.month, { month: 'long', year: 'numeric' }));
  document.getElementById('stMonthT').textContent = `${d.label} par mois`;
  const best = rows.reduce((a, b) => b.count > a.count ? b : a, rows[0]);
  document.getElementById('stMonthSum').textContent = total ? `${total} ${d.unit[total > 1 ? 1 : 0]} sur 12 mois.${rows.filter(r => r.count === best.count).length === 1 ? ` Mois le plus chargé : ${full(best).toLowerCase()}, avec ${best.count}.` : ''}` : 'Rien sur les 12 derniers mois.';
  document.querySelectorAll('[data-serie]').forEach(b => b.setAttribute('aria-pressed', b.dataset.serie === _st.serie));
  document.getElementById('stTableBtn').textContent = _st.table ? 'Voir le graphique' : 'Voir en tableau';
  if (_statsChart) { _statsChart.destroy(); _statsChart = null; }
  if (_st.table || typeof Chart === 'undefined') {
    box.innerHTML = `<table class="table table-plain st-months"><thead><tr><th scope="col">Mois</th><th scope="col">${d.label}</th></tr></thead><tbody>${[...rows].reverse().map(r => `<tr><td>${full(r)}</td><td class="num">${r.count}</td></tr>`).join('')}</tbody></table>`;
    return;
  }
  box.innerHTML = `<div class="st-canvas"><canvas role="img" aria-label="${d.label} par mois sur 12 mois. Les valeurs sont dans le tableau."></canvas></div>`;
  const css = getComputedStyle(document.body), v = n => css.getPropertyValue(n).trim(), font = { family: 'Geist, sans-serif', size: 12.5 };
  const narrow = innerWidth <= 600;
  _statsChart = new Chart(box.querySelector('canvas'), {
    type: 'bar',
    data: { labels: rows.map(r => { const m = _monthName(r.month, { month: narrow ? 'narrow' : 'short' }); return /-01$/.test(r.month) || r === rows[0] ? [m, narrow ? r.month.slice(2, 4) : r.month.slice(0, 4)] : m; }), datasets: [{ data: rows.map(r => r.count), backgroundColor: v('--accent'), hoverBackgroundColor: v('--accent'), borderRadius: 3, maxBarThickness: 44, categoryPercentage: .78 }] },
    options: {
      maintainAspectRatio: false, animation: false, layout: { padding: { top: 20 } },
      plugins: { legend: { display: false }, tooltip: { displayColors: false, backgroundColor: v('--toast-bg'), titleColor: v('--toast-ink'), bodyColor: v('--toast-ink'), titleFont: font, bodyFont: font, callbacks: { title: i => full(rows[i[0].dataIndex]), label: i => `${i.raw} ${d.unit[i.raw > 1 ? 1 : 0]}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: v('--line-2') }, ticks: { color: v('--ink-3'), font, maxRotation: 0, autoSkip: false } },
        y: { beginAtZero: true, suggestedMax: 4, grid: { color: v('--line') }, border: { display: false }, ticks: { color: v('--ink-3'), font, precision: 0, maxTicksLimit: 5 } },
      },
    },
    plugins: [{ id: 'values', afterDatasetsDraw(ch) {   // la valeur est écrite au-dessus de chaque barre
      const x = ch.ctx; x.save(); x.fillStyle = v('--ink'); x.font = '500 12.5px Geist, sans-serif'; x.textAlign = 'center';
      ch.getDatasetMeta(0).data.forEach((b, i) => { if (rows[i].count) x.fillText(rows[i].count, b.x, b.y - 6); });
      x.restore();
    } }],
  });
}
// Changement de thème : le graphique reprend les bonnes couleurs.
new MutationObserver(() => { if (currentView === 'statistiques' && _stats) _drawStatsMonth(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
