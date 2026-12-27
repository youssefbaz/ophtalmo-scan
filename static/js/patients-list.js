// ─── PAGE « PATIENTS » ────────────────────────────────────────────────────────
// Liste complète : recherche, filtre, tri, sélection multiple, ajout, import, export.
// Remplace l'ancienne liste du menu latéral ; les noms de fonctions sont gardés.
let _showAllPatients = false;
const _pt = { q: '', sort: 'nom', dir: 1, limit: 100, error: false };

let _ptSeq = 0;

function _ptName(p) { return `${p.prenom || ''} ${p.nom || ''}`.trim(); }
function _norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’-]/g, ' ').replace(/\s+/g, ' ').trim(); }
function _ptAge(ddn) {
  if (!ddn) return null;
  const b = parseDate(ddn), n = new Date();
  if (isNaN(b)) return null;
  return n.getFullYear() - b.getFullYear() - (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate()) ? 1 : 0);
}

/** Tous les mots tapés doivent se trouver dans le nom, le prénom ou le numéro de dossier. */
function matchPatients(list, q) {
  const words = _norm(q).split(' ').filter(Boolean);
  return words.length ? list.filter(p => { const hay = _norm(`${p.prenom} ${p.nom} ${p.id}`) + '|' + _norm((p.nom || '').replace(/['’\s-]/g, '')); return words.every(w => hay.includes(w)); }) : list;
}

/** Recharge la liste (cache window._sidebarPatients) et la page si elle est ouverte. */
async function loadPatientsSidebar(q, opts) {
  if (typeof q === 'string') _pt.q = q;
  if (!USER || USER.role !== 'medecin') return;
  const seq = ++_ptSeq, res = await api('/api/patients', 'GET', null, opts);
  if (seq !== _ptSeq || sessionLocked()) return;   // une demande plus récente est partie
  _pt.error = !Array.isArray(res);
  if (!_pt.error) {
    window._sidebarPatients = res;
    const ids = new Set(res.map(p => p.id));
    window._selPats = (window._selPats || []).filter(p => ids.has(p.id));
    if (res.some(p => 'nb_questions' in p)) setNavCount('questions-medecin', res.reduce((n, p) => n + (p.nb_questions || 0), 0));
  }
  _renderDayList();
  _renderPatientRows();
}
function searchPatients(q) { _pt.q = q; _pt.limit = 100; _renderPatientRows(); }
function setSidebarFilter(showAll) { _showAllPatients = showAll; _pt.limit = 100; _renderPatientRows(); }

// Les lecteurs Excel et PDF se chargent pendant que le dialogue s'ouvre.
function _openImport() { ['xlsx', 'pdfjs'].forEach(l => loadLib(l).catch(() => {})); openImport(); }

async function renderPatients(c) {
  c.innerHTML = `
    <header class="page-head">
      <div class="page-head-row">
        <div class="page-head-text"><h1 class="page-title">${t('Patients')}</h1></div>
        <div class="page-actions">
          <details class="menu">
            <summary class="btn btn-icon" aria-label="${t('Autres actions')}">${icon('dots', 15)}</summary>
            <div class="menu-list">
              <button type="button" class="menu-item" onclick="_openImport()">${icon('upload')}${t('Importer une liste')}</button>
              <button type="button" class="menu-item" onclick="exportPatientsCSV()">${icon('download')}${t('Exporter en CSV')}</button>
              <hr>
              <button type="button" class="menu-item" onclick="showView('unassigned-patients')">${icon('users')}${t('Patients sans médecin')}</button>
            </div>
          </details>
          <button type="button" class="btn btn-primary" onclick="openAddPatient()">${icon('plus', 15)}${t('Ajouter un patient')}</button>
        </div>
      </div>
    </header>
    <div class="toolbar">
      <label class="search">${icon('search', 15)}<span class="sr-only">${t('Rechercher un patient')}</span>
        <input class="input" type="search" id="ptSearch" placeholder="${t('Nom ou numéro de dossier')}" autocomplete="off" value="${escA(_pt.q)}" oninput="searchPatients(this.value)"></label>
      <div class="seg" role="group" aria-label="${t('Filtrer')}">
        <button type="button" id="btnMesPatients" onclick="setSidebarFilter(false)"></button>
        <button type="button" id="btnTousPatients" onclick="setSidebarFilter(true)"></button>
      </div>
    </div>
    <div class="bulk-bar" id="patientActionBar" hidden>
      <strong id="patActionLabel" aria-live="polite"></strong>
      <button type="button" class="btn btn-sm pat-action-single" onclick="loadPatient(window._selPats[0].id)">${t('Ouvrir')}</button>
      <button type="button" class="btn btn-sm pat-action-single" onclick="_sidebarEditPatient()">${t('Modifier')}</button>
      <button type="button" class="btn btn-sm pat-action-single" onclick="openMessageModal(window._selPats[0].id,'','')">${t('Envoyer un message')}</button>
      <button type="button" class="btn btn-sm btn-danger" onclick="deleteSelectedPatients()">${t('Supprimer')}</button>
      <button type="button" class="btn btn-sm btn-quiet" onclick="clearPatientSelection()">${t('Annuler la sélection')}</button>
    </div>
    <div id="patientListSidebar">${window._sidebarPatients ? '' : skeletonHTML(7)}</div>`;
  if (window._sidebarPatients) _renderPatientRows();
  if (!window._frameRdvs) await refreshFrame();
  await loadPatientsSidebar();
}

function _ptNextRdv() {
  const now = todayISO(), next = {};
  (window._frameRdvs || []).filter(r => r.date >= now && !['annulé', 'terminé'].includes(r.statut))
    .forEach(r => { const k = `${r.date} ${r.heure}`; if (!next[r.patient_id] || k < next[r.patient_id].k) next[r.patient_id] = { k, date: r.date, heure: r.heure }; });
  return next;
}
const _iop = v => parseFloat(String(v ?? '').replace(',', '.'));
const _iopHTML = v => (v === '' || v == null) ? '' : _iop(v) > 21 ? `<span class="is-high">${escH(v)} ${t('élevé')}</span>` : escH(v);
// OD reste à gauche de OG à l'écran, même quand la page se lit de droite à gauche.
const _eyes = (od, og) => document.documentElement.dir === 'rtl' ? og + od : od + og;
const _none = '<span class="muted" aria-label="Non renseigné">–</span>';

function _ptVisible() {
  let list = window._sidebarPatients || [];
  if (!_showAllPatients) list = list.filter(p => !p.linked);
  list = matchPatients(list, _pt.q);
  const next = _ptNextRdv();
  const key = {
    nom: p => _norm(`${p.nom} ${p.prenom}`), age: p => _ptAge(p.ddn), visite: p => p.last_consult || null,
    rdv: p => next[p.id]?.k || null,
    tonus: p => { const m = Math.max(_iop(p.to_od) || 0, _iop(p.to_og) || 0); return m || null; },
  }[_pt.sort];
  // Les valeurs absentes restent toujours en fin de liste.
  return { next, list: [...list].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x > y ? 1 : x < y ? -1 : 0) * _pt.dir;
  }) };
}

function sortPatients(col) {
  if (_pt.sort === col) _pt.dir *= -1;
  else { _pt.sort = col; _pt.dir = ['visite', 'tonus'].includes(col) ? -1 : 1; }
  _renderPatientRows();
  document.querySelector(`#patientListSidebar [data-sort="${col}"]`)?.focus();
}

function _renderPatientRows() {
  const el = document.getElementById('patientListSidebar');
  if (!el) return;
  const all = window._sidebarPatients || [];
  if (_pt.error && !all.length) {
    el.innerHTML = `<div class="empty"><h2 class="empty-title">${t("La liste n'a pas pu être chargée")}</h2><p class="empty-text">${t('Vérifiez votre connexion, puis réessayez.')}</p><button type="button" class="btn" onclick="loadPatientsSidebar()">${icon('refresh', 15)}${t('Réessayer')}</button></div>`;
    return;
  }
  const mine = all.filter(p => !p.linked).length;
  const bm = document.getElementById('btnMesPatients'), bt = document.getElementById('btnTousPatients');
  bm.textContent = `${t('Mes patients')} ${mine}`; bm.setAttribute('aria-pressed', !_showAllPatients);
  bt.textContent = `${t('Tous')} ${all.length}`;   bt.setAttribute('aria-pressed', _showAllPatients);

  const { list, next } = _ptVisible();
  if (!list.length) {
    el.innerHTML = _pt.q
      ? `<div class="empty"><h2 class="empty-title">${t('Aucun patient trouvé')}</h2><p class="empty-text">${t('Aucun nom ni numéro de dossier ne contient')} « ${escH(_pt.q)} ».</p><button type="button" class="btn" onclick="document.getElementById('ptSearch').value='';searchPatients('')">${t('Effacer la recherche')}</button></div>`
      : `<div class="empty"><h2 class="empty-title">${t('Aucun patient pour le moment')}</h2><p class="empty-text">${t('Ajoutez votre premier patient, ou importez une liste existante.')}</p><div class="btn-group"><button type="button" class="btn" onclick="openAddPatient()">${t('Ajouter un patient')}</button><button type="button" class="btn" onclick="_openImport()">${t('Importer une liste')}</button></div></div>`;
    _updatePatientActionBar();
    return;
  }

  const measures = all.some(p => 'av_od' in p);   // colonnes masquées si l'API ne les donne pas
  const sel = new Set((window._selPats || []).map(p => p.id));
  const th = (col, label) => `<th scope="col" rowspan="${measures ? 2 : 1}"${_pt.sort === col ? ` aria-sort="${_pt.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="th-sort" data-sort="${col}" onclick="sortPatients('${col}')">${label}${icon('chevron-down', 13)}</button></th>`;
  const rs = measures ? ' rowspan="2"' : '';
  el.innerHTML = `
    <div class="table-wrap"><table class="table pt-table">
      <thead>
        <tr>
          <th scope="col"${rs} class="pt-check"><label><span class="sr-only">${t('Tout sélectionner')}</span><input type="checkbox" id="btnSelectAll" onchange="toggleSelectAllPatients()"></label></th>
          ${th('nom', t('Nom'))}${th('age', t('Âge'))}<th scope="col"${rs} class="pt-cond">${t('Antécédents')}</th>${th('visite', t('Dernière visite'))}
          ${measures ? `<th scope="colgroup" colspan="2" class="pt-eye pt-over">${t('Acuité')}</th><th scope="colgroup" colspan="2" class="pt-eye pt-over"${_pt.sort === 'tonus' ? ` aria-sort="${_pt.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="th-sort" data-sort="tonus" onclick="sortPatients('tonus')">${t('Tonus')} (mmHg)${icon('chevron-down', 13)}</button></th>` : ''}
          ${th('rdv', t('Prochain rendez-vous'))}
        </tr>
        ${measures ? `<tr>${_eyes('<th scope="col" class="pt-eye">OD</th>', '<th scope="col" class="pt-eye">OG</th>').repeat(2)}</tr>` : ''}
      </thead>
      <tbody>${list.slice(0, _pt.limit).map(p => _patientRow(p, next[p.id], sel.has(p.id), measures)).join('')}</tbody>
    </table></div>
    ${list.length > _pt.limit ? `<div class="toolbar pt-more"><button type="button" class="btn" onclick="_pt.limit+=200;_renderPatientRows()">${t('Afficher plus')}</button><span class="muted">${_pt.limit} / ${list.length}</span></div>` : ''}`;
  _updatePatientActionBar();
}

function _patientRow(p, rdv, selected, measures) {
  const age = _ptAge(p.ddn), name = _ptName(p) || p.id;
  const more = (p.antecedents_total || 0) - (p.antecedents || []).length;
  const cond = (p.antecedents || []).map(escH).join(', ') + (more > 0 ? ` ${t('et')} ${more} ${t(more > 1 ? 'autres' : 'autre')}` : '');
  const visit = p.last_consult ? fmtDate(p.last_consult) : '';
  const note = measures ? escH(measuresNote(p)) : '';
  const nextTxt = rdv ? (rdv.date === todayISO() ? `${t("Aujourd'hui")} ${rdv.heure}` : `${fmtDate(rdv.date)} ${rdv.heure || ''}`) : '';
  const urgent = (p.nb_rdv_urgent || 0) > 0 ? `<div class="alert-text">${t('Demande urgente à traiter')}</div>` : '';
  const high = [['OD', p.to_od], ['OG', p.to_og]].filter(([, v]) => _iop(v) > 21).map(([o, v]) => `<span class="is-high">${t('Tonus')} ${o} ${escH(v)} ${t('élevé')}</span>`).join(', ');
  const mobile = [age !== null ? `${age} ${t('ans')}` : '', visit ? `${t('vu le')} ${visit}` : t('jamais vu')].filter(Boolean).join(', ');
  return `<tr data-pid="${escA(p.id)}" aria-selected="${selected}">
    <td class="pt-check"><label><span class="sr-only">${t('Sélectionner')} ${escH(name)}</span><input type="checkbox" class="pat-check" ${selected ? 'checked' : ''}></label></td>
    <td class="pt-name"><button type="button" class="row-open">${p.nom ? `<strong>${escH(p.nom)}</strong> ${escH(p.prenom)}` : escH(name)}</button>
      ${p.linked ? `<div class="cell-sub">${t('Suivi partagé')}${_drName(p.medecin_id)}</div>` : ''}
      ${cond ? `<div class="cell-sub pt-cond-sub">${cond}</div>` : ''}${urgent}
      <div class="pt-m">${mobile}${high ? `<br>${high}${note ? ` (${note.toLowerCase()})` : ''}` : ''}${rdv ? `<br>${t('Prochain rendez-vous')} : ${nextTxt}` : ''}</div></td>
    <td class="num">${age === null ? _none : `${age} ${t('ans')}`}</td>
    <td class="pt-cond">${cond || _none}</td>
    <td class="num">${visit || _none}${note ? `<div class="cell-sub pt-note">${note}</div>` : ''}</td>
    ${measures ? [[escH(p.av_od), escH(p.av_og)], [_iopHTML(p.to_od), _iopHTML(p.to_og)]].map(m => _eyes(...m.map(v => `<td class="num pt-eye">${v || _none}</td>`))).join('') : ''}
    <td class="num">${nextTxt || _none}</td>
  </tr>`;
}
function _drName(id) { const d = (MEDECINS || []).find(m => m.id === id); return d ? `, Dr ${escH(d.nom)}` : ''; }

document.addEventListener('click', e => {
  const row = e.target.closest('.pt-table tr[data-pid]');
  if (row && e.target.closest('.row-open')) loadPatient(row.dataset.pid);
});
document.addEventListener('change', e => {
  if (e.target.classList.contains('pat-check')) togglePatientSelection(e.target.closest('tr').dataset.pid, null, e.target.checked);
});

/**
 * measuresNote(p) : les mesures de /api/patients ne datent pas toujours de la dernière visite.
 * → '' si elles en datent, sinon « Mesures du 21/12/2025 » ou « Acuité du …, tonus du … ». Texte brut.
 */
function measuresNote(p) {
  const by = new Map();
  [['acuité', 'av_od'], ['acuité', 'av_og'], ['tonus', 'to_od'], ['tonus', 'to_og']].forEach(([label, k]) => {
    if (!p[k]) return;
    const d = p[`${k}_date`] || '';
    if (!by.has(d)) by.set(d, new Map());
    by.get(d).set(label, [...(by.get(d).get(label) || []), k.endsWith('od') ? 'OD' : 'OG']);
  });
  const old = [...by].filter(([d]) => d && d !== p.last_consult);
  if (!old.length) return '';
  if (by.size === 1) return `Mesures du ${fmtDate(old[0][0])}`;
  const txt = old.map(([d, m]) => `${[...m].map(([l, eyes]) => eyes.length === 1 && p[`${l === 'tonus' ? 'to' : 'av'}_od`] && p[`${l === 'tonus' ? 'to' : 'av'}_og`] ? `${l} ${eyes[0]}` : l).join(' et ')} du ${fmtDate(d)}`).join(', ');
  return txt[0].toUpperCase() + txt.slice(1);
}

// ── Sélection ──
function togglePatientSelection(pid, label, checked) {
  const sel = window._selPats || (window._selPats = []);
  const i = sel.findIndex(p => p.id === pid);
  const on = checked === undefined ? i === -1 : checked;
  if (on && i === -1) sel.push({ id: pid, label: label || _ptName((window._sidebarPatients || []).find(p => p.id === pid) || {}) || pid });
  if (!on && i !== -1) sel.splice(i, 1);
  _updatePatientActionBar();
}
function toggleSelectAllPatients() {
  const { list } = _ptVisible(), sel = new Set((window._selPats || []).map(p => p.id));
  const all = list.length && list.every(p => sel.has(p.id));
  window._selPats = all ? [] : list.map(p => ({ id: p.id, label: _ptName(p) }));
  _updatePatientActionBar();
}
function clearPatientSelection() { window._selPats = []; _updatePatientActionBar(); }

function _updatePatientActionBar() {
  const sel = window._selPats || [], ids = new Set(sel.map(p => p.id));
  document.querySelectorAll('.pt-table tr[data-pid]').forEach(tr => {
    const on = ids.has(tr.dataset.pid);
    tr.setAttribute('aria-selected', on);
    tr.querySelector('.pat-check').checked = on;
  });
  const bar = document.getElementById('patientActionBar');
  if (!bar) return;
  bar.hidden = !sel.length;
  document.getElementById('patActionLabel').textContent = sel.length > 1 ? `${sel.length} ${t('patients sélectionnés')}` : sel[0]?.label || '';
  bar.querySelectorAll('.pat-action-single').forEach(b => { b.style.display = sel.length === 1 ? '' : 'none'; });
  const head = document.getElementById('btnSelectAll');
  if (head) { const n = _ptVisible().list.filter(p => ids.has(p.id)).length, tot = _ptVisible().list.length; head.checked = n > 0 && n === tot; head.indeterminate = n > 0 && n < tot; }
}

async function deleteSelectedPatients() {
  const sel = [...(window._selPats || [])];
  if (!sel.length) return;
  const many = sel.length > 1;
  const ok = await confirmDialog({
    title: many ? `Supprimer ${sel.length} patients ?` : 'Supprimer ce patient ?',
    body: `${sel.slice(0, 8).map(p => p.label).join('\n')}${sel.length > 8 ? `\net ${sel.length - 8} autres` : ''}\n\n${many ? 'Leurs dossiers seront masqués' : 'Son dossier sera masqué'}. Un administrateur peut encore ${many ? 'les' : 'le'} restaurer depuis la corbeille.`,
    confirmLabel: 'Supprimer', danger: true,
  });
  if (!ok) return;
  const done = [];
  for (const p of sel) { const r = await api(`/api/patients/${p.id}`, 'DELETE'); if (r && r.ok) done.push(p.id); }
  window._selPats = [];
  await loadPatientsSidebar();
  if (done.length < sel.length) toast(`${sel.length - done.length} patient${sel.length - done.length > 1 ? 's' : ''} non supprimé${sel.length - done.length > 1 ? 's' : ''}. Réessayez.`, 'error');
  if (done.length) showUndoToast(done.length > 1 ? `${done.length} patients supprimés` : 'Patient supprimé', async () => {
    for (const id of done) await api(`/api/patients/${id}/restore`, 'POST');
    await loadPatientsSidebar();
  });
}

async function _sidebarEditPatient() {
  const p = (window._selPats || [])[0];
  if (p && await loadPatient(p.id)) openEditPatient(p.id);
}

/**
 * loadPatient(pid) → Promise<boolean> : ouvre un dossier tout de suite, le contenu suit.
 * Vrai quand le dossier est dessiné et toujours à l'écran ; faux si l'utilisateur est déjà ailleurs.
 */
function loadPatient(pid) {
  currentPatientId = pid;
  return showView('patient-profile');
}
