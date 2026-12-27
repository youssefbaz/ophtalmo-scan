// ─── AGENDA ───────────────────────────────────────────────────────────────────
// Jour, semaine, mois ; sur téléphone, une liste par semaine. Glisser un rendez-vous
// le déplace ; au clavier, Entrée l'ouvre puis « Modifier ou déplacer ».
let _allRdvs = [];
const _cal = { view: 'semaine', date: null, statut: 'actifs', q: '', pickYear: null, drag: null };
const _CAL_VIEWS = { jour: 'Jour', semaine: 'Semaine', mois: 'Mois' };
const _CAL_FILTERS = {
  actifs: ['Tous sauf annulés', r => r.statut !== 'annulé'], attente: ['Demandes en attente', r => r.statut === 'en_attente'], aconfirmer: ['À confirmer', r => ['en_attente', 'programmé'].includes(r.statut)],
  confirmes: ['Confirmés', r => r.statut === 'confirmé'], urgents: ['Urgents', r => r.urgent && r.statut !== 'annulé'], termines: ['Terminés', r => r.statut === 'terminé'], annules: ['Annulés', r => r.statut === 'annulé'],
};
const _calPhone = matchMedia('(max-width: 600px)');
_calPhone.addEventListener('change', () => { if (currentView === 'agenda') _calDraw(); });

const _monday = iso => _isoPlus(iso, -((_isoDate(iso).getDay() + 6) % 7));
const _calMode = () => _calPhone.matches ? 'liste' : _cal.view;
const _calFiltered = () => !!_cal.q || _cal.statut !== 'actifs';

async function renderAgenda(c) {
  const first = !document.getElementById('calBody');
  _allRdvs = _mustList(await api('/api/rdv'));
  _cal.date ||= todayISO();
  c.innerHTML = `
    <header class="page-head"><div class="page-head-row">
      <div class="page-head-text"><h1 class="page-title">Agenda</h1><p class="page-meta" id="calMeta"></p></div>
      <div class="page-actions"><button type="button" class="btn" id="calPendingBtn" onclick="calOpenPending()"></button>
        <button type="button" class="btn btn-primary" onclick="openRdvForm({date:_cal.date})">${icon('plus', 15)}Nouveau rendez-vous</button></div></div></header>
    <div class="toolbar cal-bar">
      <button type="button" class="btn" onclick="calToday()">Aujourd'hui</button>
      <div class="cal-nav"><button type="button" class="btn btn-icon" id="calPrev" onclick="calNav(-1)">${icon('chevron-left', 15)}</button><button type="button" class="btn btn-icon" id="calNext" onclick="calNav(1)">${icon('chevron-right', 15)}</button></div>
      <details class="menu menu-start" id="calPicker"><summary class="btn btn-quiet cal-title"><span id="calTitle" aria-live="polite"></span>${icon('chevron-down', 14)}</summary><div class="menu-list" id="calPickerBody"></div></details>
      <div class="toolbar-end">
        <label class="search">${icon('search', 15)}<span class="sr-only">Chercher un patient ou un motif</span><input class="input" type="search" id="calSearch" placeholder="Chercher" autocomplete="off" value="${escA(_cal.q)}"></label>
        <label class="sr-only" for="calStatut">Afficher</label><select class="input" id="calStatut">${Object.entries(_CAL_FILTERS).map(([k, [l]]) => `<option value="${k}"${k === _cal.statut ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <div class="seg" id="calViews" role="group" aria-label="Vue">${Object.entries(_CAL_VIEWS).map(([k, l]) => `<button type="button" data-view-cal="${k}">${l}</button>`).join('')}</div>
      </div>
    </div>
    <div id="calBody"></div>`;
  document.getElementById('calSearch').oninput = e => { _cal.q = e.target.value; _calDraw(); };
  document.getElementById('calStatut').onchange = e => { _cal.statut = e.target.value; _calDraw(); };
  document.getElementById('calViews').onclick = e => { const b = e.target.closest('[data-view-cal]'); if (b) { _cal.view = b.dataset.viewCal; _calDraw(); } };
  document.getElementById('calPicker').addEventListener('toggle', e => { if (e.target.open) { _cal.pickYear = +_cal.date.slice(0, 4); _calPickerDraw(); } }, true);
  _calBind(document.getElementById('calBody'));
  _calDraw();
  if (first) _calShowToday();
}

/** Jours affichés par la vue en cours. */
function _calDays() {
  const m = _calMode();
  if (m === 'jour') return [_cal.date];
  if (m !== 'mois') { const a = _monday(_cal.date); return Array.from({ length: 7 }, (_, i) => _isoPlus(a, i)); }
  const [y, mo] = _cal.date.split('-').map(Number), first = _monday(`${_cal.date.slice(0, 7)}-01`), last = todayISO(new Date(y, mo, 0));
  const out = [];
  for (let d = first; d <= last || out.length % 7; d = _isoPlus(d, 1)) out.push(d);
  return out;
}
function _calTitleText(days) {
  const m = _calMode();
  if (m === 'jour') return _cap(_dayName(_cal.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  if (m === 'mois') return _cap(_dayName(_cal.date, { month: 'long', year: 'numeric' }));
  const a = days[0], b = days[6], same = a.slice(0, 7) === b.slice(0, 7), sameY = a.slice(0, 4) === b.slice(0, 4), short = _calPhone.matches ? 'short' : 'long';
  return `${_dayName(a, { day: 'numeric', ...(same ? {} : { month: short }), ...(sameY ? {} : { year: 'numeric' }) })} au ${_dayName(b, { day: 'numeric', month: short, year: 'numeric' })}`;
}

function _calDraw() {
  const body = document.getElementById('calBody');
  if (!body) return;
  const mode = _calMode(), days = _calDays(), words = _norm(_cal.q).split(' ').filter(Boolean), keep = _CAL_FILTERS[_cal.statut][1];
  const shown = _allRdvs.filter(r => keep(r) && words.every(w => _norm(`${_rdvName(r)} ${_normRdvType(r.type)}`).includes(w))).sort(_byHour);
  const by = {};
  shown.forEach(r => (by[r.date] ||= []).push(r));
  const inMonth = d => mode !== 'mois' || d.slice(0, 7) === _cal.date.slice(0, 7);
  const n = days.filter(inMonth).reduce((t, d) => t + (by[d]?.length || 0), 0);
  document.getElementById('calTitle').textContent = _calTitleText(days);
  document.getElementById('calMeta').textContent = `${n ? _pl(n, 'rendez-vous', 'rendez-vous') : 'Aucun rendez-vous'} ${{ jour: 'ce jour', semaine: 'cette semaine', liste: 'cette semaine', mois: 'ce mois' }[mode]}${_calFiltered() ? ', avec le filtre' : ''}.`;
  const unit = { jour: 'Jour', mois: 'Mois' }[mode] || 'Semaine', fem = unit === 'Semaine';
  [['calPrev', fem ? 'Semaine précédente' : `${unit} précédent`], ['calNext', fem ? 'Semaine suivante' : `${unit} suivant`]].forEach(([id, l]) => { const b = document.getElementById(id); b.setAttribute('aria-label', l); b.title = l; });
  document.querySelectorAll('[data-view-cal]').forEach(b => b.setAttribute('aria-pressed', b.dataset.viewCal === _cal.view));
  const pend = _calPendingList(), pb = document.getElementById('calPendingBtn');
  pb.hidden = !pend.length;
  pb.innerHTML = `À confirmer<strong>${pend.length}</strong>`;
  const scroll = document.getElementById('mainContent').scrollTop;
  body.innerHTML = mode === 'liste' ? _calListHTML(days, by) : mode === 'mois' ? _calMonthHTML(days, by) : _calGridHTML(days, by);
  _calPlace(body);
  document.getElementById('mainContent').scrollTop = scroll;
}

const _calCls = r => `st-${{ 'confirmé': 'ok', 'en_attente': 'wait', 'programmé': 'plan', 'terminé': 'done', 'annulé': 'off', 'arrivé': 'now', 'en_cours': 'now' }[r.statut] || 'plan'}${r.urgent ? ' is-urgent' : ''}`;
const _calLabel = r => `${r.heure}, ${_rdvName(r)}, ${_normRdvType(r.type)}, ${RDV_STATUTS[r.statut] || r.statut}${r.urgent ? ', urgent' : ''}`;
const _calDragAttr = r => ['terminé', 'annulé'].includes(r.statut) ? '' : ' draggable="true"';

/** Vues Jour et Semaine : une colonne par jour, une hauteur par heure. */
function _calGridHTML(days, by) {
  const day = days.length === 1, all = days.flatMap(d => by[d] || []).map(r => _toMin(r.heure)).filter(m => m !== null);
  const lo = Math.min(8, ...all.map(m => Math.floor(m / 60))), hi = Math.min(24, Math.max(19, ...all.map(m => Math.ceil((m + 20) / 60)))), today = todayISO();
  // Écart le plus court entre deux heures : 10 à 20 minutes. Plus il est court, plus l'heure est haute.
  const gaps = days.flatMap(d => { const t = [...new Set((by[d] || []).map(r => _toMin(r.heure)))].filter(m => m !== null).sort((a, b) => a - b); return t.slice(1).map((m, i) => m - t[i]); });
  _cal.lo = lo; _cal.hi = hi; _cal.slot = Math.max(10, Math.min(20, ...gaps));
  const col = d => {
    const list = by[d] || [], noHour = list.filter(r => _toMin(r.heure) === null), evs = _calLanes(list.filter(r => _toMin(r.heure) !== null), day ? 4 : 2);
    return `<div class="cal-col${d === today ? ' is-today' : ''}" data-day="${d}" role="group" aria-label="${escA(_dayName(d))}, ${list.length ? _pl(list.length, 'rendez-vous', 'rendez-vous') : 'aucun rendez-vous'}">
      ${evs.map(({ r, lane, lanes, more }) => more
        ? `<button type="button" class="cal-ev cal-plus" data-goto="${d}" data-top="${_toMin(r.heure) - lo * 60}" data-lane="${lane}" data-lanes="${lanes}" aria-label="${more} autres rendez-vous vers ${r.heure}, voir le jour">+${more}</button>`
        : `<button type="button" class="cal-ev ${_calCls(r)}" data-ev="${escA(r.id)}" data-top="${_toMin(r.heure) - lo * 60}" data-lane="${lane}" data-lanes="${lanes}"${_calDragAttr(r)} aria-label="${escA(_calLabel(r))}" title="${escA(_calLabel(r))}"><span class="cal-t">${escH(r.heure)}</span><span class="cal-n">${escH(day ? _rdvName(r) : r.patient_nom || _rdvName(r))}</span>${day ? `<span class="cal-m">${escH(_normRdvType(r.type))}</span>${r.urgent ? '<span class="alert-text">Urgent</span>' : ''}<span class="cal-s">${statusHTML(r.statut)}</span>` : ''}</button>`).join('')}
      ${noHour.map(r => `<button type="button" class="cal-ev ${_calCls(r)}" data-ev="${escA(r.id)}" data-top="0" data-lane="0" data-lanes="1" aria-label="${escA(_calLabel(r))}"><span class="cal-n">${escH(r.patient_nom)}</span></button>`).join('')}
    </div>`;
  };
  return `<div class="cal-grid${day ? ' cal-day' : ''}" data-hours="${hi - lo}" data-slot="${_cal.slot}">
    ${day ? '' : `<div class="cal-heads"><span></span>${days.map(d => `<button type="button" class="cal-head${d === today ? ' is-today' : ''}" data-goto="${d}"${d === today ? ' aria-current="date"' : ''} aria-label="${escA(_cap(_dayName(d)))}, voir le jour">${escH(_dayName(d, { weekday: 'short' }).replace('.', ''))} <strong>${+d.slice(8)}</strong></button>`).join('')}</div>`}
    <div class="cal-cols"><div class="cal-hours" aria-hidden="true">${Array.from({ length: hi - lo }, (_, i) => `<span>${String(lo + i).padStart(2, '0')}:00</span>`).join('')}</div>${days.map(col).join('')}</div>
  </div>`;
}

/** Rendez-vous trop proches : côte à côte, `max` colonnes au plus, le reste derrière « +3 ». */
function _calLanes(list, max) {
  const out = [];
  let group = [], end = -1;
  const flush = () => {
    const ends = [];
    group.forEach(g => { let l = ends.findIndex(e => e <= g.m); if (l === -1) l = ends.length; ends[l] = g.m + _cal.slot; g.lane = l; });
    const lanes = Math.min(ends.length, max);
    const hidden = ends.length > max ? group.filter(g => g.lane >= max - 1) : [];
    group.forEach(g => { if (!hidden.includes(g)) out.push({ r: g.r, lane: g.lane, lanes }); });
    if (hidden.length) out.push({ r: hidden[0].r, lane: max - 1, lanes, more: hidden.length });
    group = [];
  };
  list.forEach(r => { const m = _toMin(r.heure); if (m >= end && group.length) flush(); group.push({ r, m }); end = Math.max(group.length > 1 ? end : -1, m + _cal.slot); });
  if (group.length) flush();
  return out;
}

/** Positions et trait de l'heure, posés en JS (aucun style dans le HTML). */
function _calPlace(body) {
  const grid = body.querySelector('.cal-grid');
  if (!grid) return;
  grid.style.setProperty('--hours', grid.dataset.hours);
  grid.style.setProperty('--per', 60 / grid.dataset.slot);
  grid.style.setProperty('--days', grid.querySelectorAll('.cal-col').length);
  grid.querySelectorAll('[data-top]').forEach(e => { e.style.setProperty('--top', e.dataset.top / 60); e.style.setProperty('--lane', e.dataset.lane); e.style.setProperty('--lanes', e.dataset.lanes); });
  const now = _nowMin(), col = grid.querySelector('.cal-col.is-today');
  if (col && now >= _cal.lo * 60 && now <= _cal.hi * 60) { const l = document.createElement('div'); l.className = 'cal-now'; l.style.setProperty('--top', (now - _cal.lo * 60) / 60); col.appendChild(l); }
}

function _calMonthHTML(days, by) {
  const today = todayISO(), month = _cal.date.slice(0, 7), max = 4;
  return `<div class="cal-month"><div class="cal-mheads">${days.slice(0, 7).map(d => `<span>${escH(_cap(_dayName(d, { weekday: 'long' })))}</span>`).join('')}</div>
    <div class="cal-mgrid">${days.map(d => {
      const list = by[d] || [], cut = list.length > max ? max - 1 : max;
      return `<div class="cal-cell${d.slice(0, 7) !== month ? ' is-out' : ''}${d === today ? ' is-today' : ''}" data-day="${d}">
        <button type="button" class="cal-num" data-goto="${d}"${d === today ? ' aria-current="date"' : ''} aria-label="${escA(_cap(_dayName(d)))}, ${list.length ? _pl(list.length, 'rendez-vous', 'rendez-vous') : 'aucun rendez-vous'}, voir le jour">${+d.slice(8)}</button>
        ${list.slice(0, cut).map(r => `<button type="button" class="cal-mev ${_calCls(r)}" data-ev="${escA(r.id)}"${_calDragAttr(r)} aria-label="${escA(_calLabel(r))}" title="${escA(_calLabel(r))}"><span class="cal-t">${escH(r.heure)}</span><span class="cal-n">${escH(r.patient_nom || _rdvName(r))}</span></button>`).join('')}
        ${list.length > cut ? `<button type="button" class="cal-mmore" data-goto="${d}">${list.length - cut} autres</button>` : ''}</div>`;
    }).join('')}</div></div>`;
}

function _calListHTML(days, by) {
  const today = todayISO(), some = days.filter(d => by[d]?.length || d === today);
  return `<div class="cal-strip">${days.map(d => `<button type="button" class="${d === today ? 'is-today' : ''}" data-jump="${d}" aria-label="${escA(_cap(_dayName(d)))}, ${by[d]?.length ? _pl(by[d].length, 'rendez-vous', 'rendez-vous') : 'aucun rendez-vous'}"${by[d]?.length ? '' : ' disabled'}><span>${escH(_dayName(d, { weekday: 'narrow' }))}</span><strong>${+d.slice(8)}</strong><i${by[d]?.length ? ' class="on"' : ''}></i></button>`).join('')}</div>
    ${some.length ? some.map(d => `<section class="cal-lday" id="cal-${d}"><h2 class="section-title">${d === today ? `Aujourd'hui, ${_dayName(d)}` : _cap(_dayName(d))}</h2>
      ${by[d]?.length ? `<ul class="list">${by[d].map(r => `<li class="list-row is-link"><span class="list-time">${escH(r.heure)}</span><div class="list-main"><button type="button" class="row-open" data-ev="${escA(r.id)}">${escH(_rdvName(r))}</button><div class="list-sub">${escH(_normRdvType(r.type))}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}</div></div><div class="list-end">${statusHTML(r.statut)}</div></li>`).join('')}</ul>` : '<p class="muted">Aucun rendez-vous.</p>'}</section>`).join('')
      : `<div class="empty"><h2 class="empty-title">Semaine libre</h2><p class="empty-text">${_calFiltered() ? 'Aucun rendez-vous ne correspond au filtre cette semaine.' : 'Aucun rendez-vous cette semaine.'}</p></div>`}`;
}

// ── Navigation ──
function calNav(dir) {
  const m = _calMode();
  if (m === 'mois') { const [y, mo] = _cal.date.split('-').map(Number); _cal.date = todayISO(new Date(y, mo - 1 + dir, 1)); }
  else _cal.date = _isoPlus(_cal.date, dir * (m === 'jour' ? 1 : 7));
  _calDraw();
}
function calToday() { _cal.date = todayISO(); _calDraw(); _calShowToday(); }
/** Sur téléphone, la liste s'ouvre sur aujourd'hui, pas sur le lundi déjà passé. */
function _calShowToday() {
  const el = _calMode() === 'liste' && document.getElementById(`cal-${todayISO()}`);
  if (el && el.previousElementSibling?.classList.contains('cal-lday')) el.scrollIntoView({ block: 'start' });
}
function calSelectDay(date) { _cal.date = date; _cal.view = 'jour'; _calDraw(); }
function _calPickerDraw() {
  const y = _cal.pickYear, cur = _cal.date.slice(0, 7);
  document.getElementById('calPickerBody').innerHTML = `<div class="cal-pick-y"><button type="button" class="icon-btn" aria-label="Année précédente" onclick="calPickerYear(-1)">${icon('chevron-left', 15)}</button><strong aria-live="polite">${y}</strong><button type="button" class="icon-btn" aria-label="Année suivante" onclick="calPickerYear(1)">${icon('chevron-right', 15)}</button></div>
    <div class="cal-pick-m">${Array.from({ length: 12 }, (_, i) => { const k = `${y}-${String(i + 1).padStart(2, '0')}`; return `<button type="button" class="menu-item"${k === cur ? ' aria-current="true"' : ''} onclick="calPickerSelect(${i})">${_dayName(`${k}-01`, { month: 'short' }).replace('.', '')}</button>`; }).join('')}</div>`;
}
function calPickerYear(dir) { _cal.pickYear += dir; _calPickerDraw(); }
function calPickerSelect(i) { const k = `${_cal.pickYear}-${String(i + 1).padStart(2, '0')}`, t = todayISO(); _cal.date = t.startsWith(k) ? t : `${k}-01`; _calDraw(); }

// ── Souris, glisser, clavier ──
function _calTimeAt(col, y) {   // heure sous le pointeur, arrondie à 10 minutes
  const r = col.getBoundingClientRect(), m = _cal.lo * 60 + (y - r.top) / r.height * (_cal.hi - _cal.lo) * 60;
  return _toHM(Math.max(_cal.lo * 60, Math.min(_cal.hi * 60 - 10, Math.round(m / 10) * 10)));
}
function _calBind(body) {
  body.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.dataset.ev) return calOpenRdv(b.dataset.ev);
    if (b?.dataset.goto) return calSelectDay(b.dataset.goto);
    if (b?.dataset.jump) return document.getElementById(`cal-${b.dataset.jump}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const slot = !b && e.target.closest('[data-day]');   // un creux de l'agenda : nouveau rendez-vous à cette heure
    if (slot) openRdvForm({ date: slot.dataset.day, heure: slot.classList.contains('cal-col') ? _toHM(Math.floor(_toMin(_calTimeAt(slot, e.clientY - 4)) / 10) * 10) : '' });
  });
  body.addEventListener('keydown', e => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || !e.target.matches('.cal-ev, .cal-mev')) return;
    e.preventDefault();
    const all = [...body.querySelectorAll('.cal-ev, .cal-mev')];
    all[all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  });
  const clear = () => { body.querySelector('.cal-ghost')?.remove(); body.querySelectorAll('.is-drop').forEach(x => x.classList.remove('is-drop')); };
  body.addEventListener('dragstart', e => {
    const ev = e.target.closest?.('[data-ev]');
    if (!ev) return;
    _cal.drag = { id: ev.dataset.ev, dy: e.clientY - ev.getBoundingClientRect().top };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ev.dataset.ev);
    setTimeout(() => ev.classList.add('is-dragged'));
  });
  body.addEventListener('dragend', () => { clear(); body.querySelector('.is-dragged')?.classList.remove('is-dragged'); _cal.drag = null; });
  body.addEventListener('dragover', e => {
    const slot = e.target.closest('[data-day]');
    if (!slot || !_cal.drag) return;
    e.preventDefault();
    if (!slot.classList.contains('cal-col')) { if (!slot.classList.contains('is-drop')) { clear(); slot.classList.add('is-drop'); } return; }
    const h = _calTimeAt(slot, e.clientY - _cal.drag.dy);
    let g = body.querySelector('.cal-ghost');
    if (!g) { g = document.createElement('div'); g.className = 'cal-ghost'; }
    if (g.parentNode !== slot) slot.appendChild(g);
    g.textContent = h;
    g.style.setProperty('--top', (_toMin(h) - _cal.lo * 60) / 60);
  });
  body.addEventListener('drop', e => {
    const slot = e.target.closest('[data-day]'), d = _cal.drag;
    if (!slot || !d) return;
    e.preventDefault();
    clear();
    calMoveRdv(d.id, slot.dataset.day, slot.classList.contains('cal-col') ? _calTimeAt(slot, e.clientY - d.dy) : null);
  });
}

/** Déplacement : on confirme, on peut prévenir le patient, puis on peut encore annuler. */
function calMoveRdv(id, date, heure) {
  const r = findRdv(id);
  if (!r) return;
  heure ||= r.heure;
  if (r.date === date && r.heure === heure) return;
  const near = rdvsAround(date, heure, id), when = (d, h) => `${_cap(_dayName(d))} à ${escH(h)}`;
  showModal('Déplacer ce rendez-vous ?', `
    <p class="rdv-patient">${escH(_rdvName(r))}, ${escH(_normRdvType(r.type))}</p>
    <dl class="dl dl-row rdv-gap"><div><dt>Actuellement</dt><dd>${when(r.date, r.heure)}</dd></div><div><dt>Nouvelle date</dt><dd><strong>${when(date, heure)}</strong></dd></div></dl>
    <div id="calMoveMsg" aria-live="polite">${date < todayISO() ? `<div class="notice notice-warn">${icon('alert')}<div>Cette date est déjà passée.</div></div>` : ''}${near.length ? `<div class="notice notice-warn">${icon('alert')}<div>Vous recevez déjà ${near.map(x => `${escH(_rdvName(x))} à ${escH(x.heure)}`).join(' et ')}.</div></div>` : ''}</div>
    <label class="check"><input type="checkbox" id="calMoveMail"><span>Envoyer la nouvelle date au patient par e-mail</span></label>`, async () => {
    const mail = document.getElementById('calMoveMail').checked, old = { date: r.date, heure: r.heure };
    const res = await api(`/api/rdv/${id}`, 'PUT', { date, heure });
    if (!res.ok) { document.getElementById('calMoveMsg').innerHTML = `<div class="notice notice-alert">${icon('alert')}<div><strong>${escH(res.error || "Le rendez-vous n'a pas pu être déplacé.")}</strong>${res.conflict ? ' Choisissez un autre créneau.' : ''}</div></div>`; return; }
    const sent = mail ? await api(`/api/rdv/${id}/notify-change`, 'POST', { old_date: old.date, old_heure: old.heure }) : null;
    closeModal();
    showView('agenda');
    if (sent && !sent.ok) toast(`Rendez-vous déplacé, mais l'e-mail n'est pas parti. ${sent.error || ''}`, 'warning');
    _undoToast(`${_rdvName(r)} déplacé au ${fmtDate(date)} à ${heure}${sent?.ok ? ', e-mail envoyé' : ''}`, async () => {
      const back = await api(`/api/rdv/${id}`, 'PUT', old);
      if (!back.ok) { toast(back.error || "Le rendez-vous n'a pas pu revenir à son ancienne date", 'error'); return; }
      showView('agenda');
      if (sent?.ok) _showRdvChangedDialog(id, back);   // le patient a déjà reçu l'autre date
    });
  }, { confirmLabel: 'Déplacer', size: 'sm' });
}

// ── Détail d'un rendez-vous ──
function calOpenRdv(id) {
  const r = findRdv(id);
  if (!r) return;
  const p = (window._sidebarPatients || []).find(x => x.id === r.patient_id) || {}, age = _ptAge(p.ddn), pending = r.statut === 'en_attente';
  const line = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  showModal(_rdvName(r), `<div data-rid="${escA(r.id)}">
    <dl class="dl dl-row">
      ${line('Date', `<strong>${_cap(_dayName(r.date))} à ${escH(r.heure)}</strong>`)}
      ${line('Motif', `${escH(_normRdvType(r.type))}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}`)}
      ${line('Statut', statusHTML(r.statut))}
      ${line('Patient', [age !== null ? `${age} ans` : '', escH((p.antecedents || []).join(', '))].filter(Boolean).join(', '))}
      ${line('Médecin', escH(drLabel(r.medecin)))}${line('Note', escH(r.notes))}
    </dl>
    <div class="modal-footer cal-detail">
      ${rdvMenuHTML(r, { open: false })}<button type="button" class="btn" data-act="edit">Modifier ou déplacer</button>
      ${pending ? '<button type="button" class="btn" data-act="open">Dossier</button><button type="button" class="btn btn-primary" data-act="confirm">Confirmer</button>' : '<button type="button" class="btn btn-primary" data-act="open">Ouvrir le dossier</button>'}
    </div></div>`, null, { footer: false });
}

// ── Rendez-vous à confirmer, plusieurs à la fois ──
const _calPendingList = () => _allRdvs.filter(r => r.date >= todayISO() && ['en_attente', 'programmé'].includes(r.statut)).sort((a, b) => (b.statut === 'en_attente') - (a.statut === 'en_attente') || (b.urgent - a.urgent) || _byHour(a, b));
function calOpenPending() {
  const list = _calPendingList(), asked = list.filter(r => r.statut === 'en_attente'), planned = list.filter(r => r.statut !== 'en_attente');
  const rows = l => `<ul class="list">${l.map(r => `<li class="list-row"><label class="cal-chk"><input type="checkbox" value="${escA(r.id)}"><span class="list-main"><span class="list-title">${escH(_rdvName(r))}</span><span class="list-sub">${_cap(_dayName(r.date, { weekday: 'short', day: 'numeric', month: 'long' }))} à ${escH(r.heure)}, ${escH(_normRdvType(r.type))}${r.urgent ? ', <span class="alert-text">urgent</span>' : ''}</span></span></label></li>`).join('')}</ul>`;
  if (!list.length) { showModal('Rendez-vous à confirmer', '<div class="empty"><h3 class="empty-title">Tout est confirmé</h3><p class="empty-text">Aucun rendez-vous à venir n\'attend de confirmation.</p></div>'); return; }
  showModal('Rendez-vous à confirmer', `
    <label class="check cal-all"><input type="checkbox" id="calAll"><span>Tout sélectionner</span></label>
    ${asked.length ? `<h3 class="section-title">Demandés par les patients</h3>${rows(asked)}` : ''}
    ${planned.length ? `<h3 class="section-title rdv-top">Programmés par le cabinet, pas encore confirmés</h3>${rows(planned)}` : ''}
    <div class="modal-footer"><span class="muted cal-count" id="calCount" aria-live="polite"></span><button type="button" class="btn btn-danger" data-bulk="annulé">Annuler ces rendez-vous</button><button type="button" class="btn btn-primary" data-bulk="confirmé">Confirmer</button></div>`, null, { footer: false });
  const box = document.getElementById('modalDynBody'), checks = [...box.querySelectorAll('.cal-chk input')], all = document.getElementById('calAll');
  const sync = () => {
    const n = checks.filter(x => x.checked).length;
    all.checked = n === checks.length; all.indeterminate = n > 0 && n < checks.length;
    document.getElementById('calCount').textContent = n ? _pl(n, 'sélectionné') : 'Aucun sélectionné';
    box.querySelectorAll('[data-bulk]').forEach(b => { b.disabled = !n; });
  };
  all.onchange = () => { checks.forEach(x => { x.checked = all.checked; }); sync(); };
  checks.forEach(x => { x.onchange = sync; });
  box.querySelectorAll('[data-bulk]').forEach(b => { b.onclick = () => bulkValiderRdv(b.dataset.bulk, checks.filter(x => x.checked).map(x => x.value)); });
  sync();
}
function bulkValiderRdv(statut, ids) { return once('rdv-bulk', () => _bulkValiderRdv(statut, ids)); }
async function _bulkValiderRdv(statut, ids) {
  if (!ids?.length) return;
  const yes = statut === 'confirmé', n = _pl(ids.length, 'rendez-vous', 'rendez-vous');
  if (!await confirmDialog({ title: yes ? `Confirmer ${n} ?` : `Annuler ${n} ?`, body: yes ? 'Les patients qui ont une adresse e-mail sont prévenus, si l\'envoi d\'e-mails est activé.' : 'Les créneaux redeviennent libres. Les patients ne reçoivent pas d\'e-mail : pensez à les prévenir.', confirmLabel: yes ? 'Confirmer' : 'Annuler les rendez-vous', cancelLabel: 'Retour', danger: !yes })) return;
  const done = [];
  let mails = 0;
  for (const id of ids) { const before = findRdv(id)?.statut, r = await api(`/api/rdv/${id}/valider`, 'POST', { statut }); if (r.ok) done.push([id, before]); if (r.email === 'en_cours') mails++; }
  delete document.getElementById('modalDynamic').dataset.dirty;
  closeModal();
  showView('agenda');
  loadNotifications();
  if (done.length < ids.length) toast(`${ids.length - done.length} rendez-vous n'ont pas pu être modifiés`, 'error');
  if (!done.length) return;
  if (yes) toast(`${_pl(done.length, 'rendez-vous', 'rendez-vous')} ${done.length > 1 ? 'confirmés' : 'confirmé'}, ${mails ? `${_pl(mails, 'e-mail')} en cours d'envoi` : "aucun e-mail envoyé"}`);
  else _undoToast(`${_pl(done.length, 'rendez-vous', 'rendez-vous')} ${done.length > 1 ? 'annulés' : 'annulé'}`, async () => { for (const [id, s] of done) await api(`/api/rdv/${id}`, 'PUT', { statut: s }); showView('agenda'); });
}

// ─── QUESTIONS DES PATIENTS ───────────────────────────────────────────────────
const _q = { tab: 'todo', sel: null, list: [], arch: [], open: false, drafts: {}, noAi: {} };
const _Q_TABS = { todo: 'À répondre', done: 'Répondues', arch: 'Archivées' };
const _qName = q => `${q.patient_prenom || ''} ${q.patient_nom || ''}`.trim();
const _qIn = tab => tab === 'arch' ? _q.arch : _q.list.filter(q => (q.statut === 'en_attente') === (tab === 'todo'));

/** Ouvre la boîte de réception sur une question précise. */
function openQuestion(id) { _q.tab = 'todo'; _q.sel = id; _q.open = true; showView('questions-medecin'); }

async function renderQuestionsMedecin(c) {
  const [list, arch] = await Promise.all([api('/api/questions'), _q.tab === 'arch' ? api('/api/questions?archived=1') : _q.arch]);
  _q.list = _mustList(list);
  _q.arch = _mustList(arch);
  c.innerHTML = `
    <header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">Questions des patients</h1></div>
      <div class="page-actions"><div class="seg" role="group" aria-label="Afficher" id="qTabs">${Object.entries(_Q_TABS).map(([k, l]) => `<button type="button" data-qtab="${k}">${l}<span id="qn-${k}"></span></button>`).join('')}</div></div></div></header>
    <div class="inbox" id="qBox"><div class="inbox-list" id="qList"></div><div class="inbox-read" id="qRead" tabindex="-1"></div></div>`;
  document.getElementById('qTabs').onclick = async e => {
    const b = e.target.closest('[data-qtab]');
    if (!b || b.dataset.qtab === _q.tab) return;
    _q.tab = b.dataset.qtab; _q.sel = null; _q.open = false;
    if (_q.tab === 'arch') { const a = await api('/api/questions?archived=1'); if (Array.isArray(a)) _q.arch = a; else toast(a.error, 'error'); }
    _qDraw();
  };
  document.getElementById('qList').onclick = e => { const b = e.target.closest('[data-qid]'); if (b) { _q.sel = b.dataset.qid; _q.open = true; _qDraw(); if (_calPhone.matches) document.getElementById('mainContent').scrollTop = 0; document.getElementById('qRead').focus({ preventScroll: true }); } };
  _qDraw();
}

function _qDraw() {
  const rows = [..._qIn(_q.tab)];
  if (_q.tab === 'todo') rows.reverse();   // la plus ancienne attend depuis le plus longtemps
  if (!rows.some(q => q.id === _q.sel)) { _q.sel = rows[0]?.id || null; _q.open = false; }
  document.querySelectorAll('[data-qtab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.qtab === _q.tab));
  ['todo', 'done'].forEach(k => { document.getElementById(`qn-${k}`).textContent = _qIn(k).length || ''; });
  document.getElementById('qBox').classList.toggle('is-open', _q.open);
  document.getElementById('qBox').classList.toggle('is-empty', !rows.length);
  document.getElementById('qList').innerHTML = rows.length ? `<ul>${rows.map(q => `<li><button type="button" class="inbox-item" data-qid="${escA(q.id)}"${q.id === _q.sel ? ' aria-current="true"' : ''}>
      <span class="inbox-top"><strong>${escH(_qName(q))}</strong><span class="muted">${escH(fmtWhen(q.date).replace(/ à .*/, ''))}</span></span>
      <span class="inbox-txt">${q.question ? escH(q.question) : 'Question vocale'}</span>${q.statut === 'en_attente' && q.reponse_ia ? '<span class="muted">Brouillon IA à vérifier</span>' : ''}</button></li>`).join('')}</ul>` : '';
  _resetRecorder();
  const read = document.getElementById('qRead'), q = rows.find(x => x.id === _q.sel);
  read.innerHTML = q ? _qReadHTML(q) : `<div class="empty"><h2 class="empty-title">${{ todo: 'Aucune question en attente', done: 'Aucune question répondue', arch: 'Aucune question archivée' }[_q.tab]}</h2><p class="empty-text">${{ todo: 'Les questions posées depuis l\'espace patient arrivent ici.', done: 'Vos réponses se retrouvent ici.', arch: 'Une question répondue peut être archivée pour alléger la liste.' }[_q.tab]}</p></div>`;
  const area = q && document.getElementById(`rep-${q.id}`);
  if (area) area.oninput = () => { _q.drafts[q.id] = area.value; };
}

function _qReadHTML(q) {
  const p = (window._sidebarPatients || []).find(x => x.id === q.patient_id) || {}, age = _ptAge(p.ddn), id = escA(q.id), pid = escA(q.patient_id);
  const audio = (x, kind, label) => !x[`has_${kind}_audio`] ? '' : _q.tab === 'arch' ? '<p class="muted">Message vocal effacé à l\'archivage.</p>' : `<audio controls preload="none" src="/api/questions/${escA(x.id)}/audio/${kind}" aria-label="${label}"></audio>`;
  const ask = x => `<div class="bubble"><div class="bubble-body">${x.question ? `<p>${escH(x.question)}</p>` : ''}${audio(x, 'question', 'Écouter la question')}</div><div class="bubble-meta">${escH(_qName(x))}, ${escH(_whenLow(x.date))}</div></div>`;
  const answer = x => x.statut === 'en_attente' ? '' : `<div class="bubble mine"><div class="bubble-body">${x.reponse ? `<p>${escH(x.reponse)}</p>` : ''}${audio(x, 'reponse', 'Écouter la réponse')}</div><div class="bubble-meta">${escH(drLabel(x.repondu_par))}, ${escH(_whenLow(x.date_reponse))}</div></div>`;
  const before = _q.list.filter(x => x.patient_id === q.patient_id && x.id !== q.id && x.statut !== 'en_attente' && x.date <= q.date).reverse();
  const ai = q.reponse_ia && !_q.noAi[q.id], text = _q.drafts[q.id] ?? (ai ? stripEmoji(q.reponse_ia) : '');
  const composer = q.statut !== 'en_attente' ? '' : composerHTML({ id: `rep-${id}`, label: 'Votre réponse', rows: ai ? 8 : 5, value: text });
  return `
    <button type="button" class="btn btn-quiet btn-sm inbox-back" onclick="_q.open=false;_qDraw()">${icon('arrow-left', 15)}Toutes les questions</button>
    <div class="inbox-who"><div><h2 class="inbox-name">${escH(_qName(q))}</h2><p class="muted">${[age !== null ? `${age} ans` : '', escH((p.antecedents || []).join(', '))].filter(Boolean).join(', ')}</p></div>
      <button type="button" class="btn btn-sm" onclick="loadPatient('${pid}')">Ouvrir le dossier</button></div>
    ${before.length ? `<details class="inbox-before"><summary>${_pl(before.length, 'échange précédent', 'échanges précédents')}</summary><div class="inbox-thread">${before.map(x => ask(x) + answer(x)).join('')}</div></details>` : ''}
    <div class="inbox-thread">${ask(q)}${answer(q)}</div>
    ${q.statut === 'en_attente' ? `<div class="inbox-answer">
      ${ai ? `<div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div><p class="muted">Proposé par l'IA à partir de la question et du dossier. Corrigez-le avant de l'envoyer : le patient le recevra comme votre réponse.</p>${composer}<label class="check inbox-read-ok"><input type="checkbox" id="qRelu" onchange="document.getElementById('qSend').disabled=!this.checked"><span>J'ai relu et corrigé ce texte</span></label></div>` : composer}
      <div class="btn-group"><button type="button" class="btn btn-primary" id="qSend"${ai ? ' disabled' : ''} onclick="_qSend('${pid}','${id}')">${icon('send', 15)}Envoyer la réponse</button>
        ${q.reponse_ia ? `<button type="button" class="btn btn-quiet" onclick="_qToggleAi('${id}')">${ai ? 'Écrire sans le brouillon' : "Reprendre le brouillon de l'IA"}</button>` : ''}</div></div>`
      : _q.tab === 'arch' ? `<p class="muted">Archivée le ${fmtDate(q.deleted_at)}.</p>` : `<button type="button" class="btn" onclick="_qArchive('${pid}','${id}')">${icon('archive', 15)}Archiver</button>`}`;
}
async function _qSend(pid, qid) {
  const b = document.getElementById('qSend');
  if (b.getAttribute('aria-busy') === 'true') return;
  b.setAttribute('aria-busy', 'true');
  try { await sendReponse(pid, qid); } finally { b.removeAttribute('aria-busy'); }
}
function _qToggleAi(id) {
  _q.noAi[id] = !_q.noAi[id];
  delete _q.drafts[id];
  _qDraw();
  document.getElementById(`rep-${id}`)?.focus();
}
async function _qArchive(pid, qid) {
  const q = _q.list.find(x => x.id === qid);
  if ((q?.has_question_audio || q?.has_reponse_audio) && !await confirmDialog({ title: 'Archiver cette question ?', body: 'Les messages vocaux seront effacés. Le texte reste dans les archives.', confirmLabel: 'Archiver' })) return;
  await softDeleteQuestion(pid, qid);
}

// ─── LISTE DE PATIENTS SANS NOM ───────────────────────────────────────────────
async function renderListePatientsAnon(c) {
  const patients = _mustList(await api('/api/patients'));
  c.innerHTML = `
    <header class="page-head"><div class="page-head-text"><h1 class="page-title">Liste des patients</h1><p class="page-meta">${_pl(patients.length, 'patient')}, sans les noms.</p></div></header>
    ${patients.length ? `<div class="table-wrap"><table class="table table-plain table-stack"><thead><tr><th scope="col">Dossier</th><th scope="col">Âge</th><th scope="col">Antécédents</th></tr></thead>
      <tbody>${patients.map(p => { const age = p.age ?? _ptAge(p.ddn); return `<tr><td data-label="Dossier">${escH(p.code || p.id)}</td><td class="num" data-label="Âge">${age == null ? _none : `${age} ans`}</td><td data-label="Antécédents">${escH((Array.isArray(p.antecedents) ? p.antecedents : []).join(', ')) || _none}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="empty"><h2 class="empty-title">Aucun patient</h2></div>'}`;
}
