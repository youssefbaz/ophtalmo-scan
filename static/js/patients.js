// ─── DOSSIER PATIENT : CADRE, ONGLETS, IMAGES ─────────────────────────────────
// En-tête et onglet Examen : patient-synthese.js. Formulaires, ordonnances,
// injections, impressions : clinical.js. Boutons : data-do="action" data-id="…",
// une seule table d'actions (DP_DO), jamais de nom de patient dans un attribut onclick.

async function renderPatientProfile(c, pid) {
  const again = _dp && _dp.pid === pid && c.querySelector('.page-head');
  if (!again) { _dp?.ro?.disconnect(); _dp = { pid, tab: 'exam', visit: null, mode: 'both', metric: 'acuite', eye: '', type: '', open: new Set(), cache: {}, boxes: {}, drafts: {} }; }
  const st = _dp, url = `/api/patients/${encodeURIComponent(pid)}`;
  const [patient, docs, questions, suivi, ivt, account] = await Promise.all([
    api(url), api(`${url}/documents`), api(`${url}/questions`), api(`${url}/suivi`), api(`${url}/ivt`),
    USER.role === 'medecin' ? api(`${url}/has-account`) : { has_account: false },
  ]);
  if (_dp !== st || !c.isConnected) return;
  if (!patient || patient.error || !patient.id) throw new Error(patient?.error || 'Patient introuvable');
  const missing = [];
  const arr = (v, name) => (Array.isArray(v) ? v : (missing.push(name), []));
  Object.assign(st, {
    patient, docs: arr(docs, 'documents envoyés par le patient'), questions: arr(questions, 'questions'), suivi: arr(suivi, 'suivi post-opératoire'),
    ivt: arr(ivt, 'injections'), account: account && !account.error ? account : { has_account: false }, missing,
  });
  // L'API donne la plus récente d'abord, l'ordre de saisie départageant un même jour : on retourne, sans retrier.
  st.visits = patient.historique.filter(h => h.date).reverse();
  st.images = _dpExamImages();
  if (!st.visits.some(v => v.id === st.visit)) st.visit = st.visits[st.visits.length - 1]?.id || null;
  window._currentPatient = patient;
  window._currentIVT = st.ivt;
  window._currentAccount = st.account;
  if (window._pendingTab) { st.tab = { synth: 'exam' }[window._pendingTab] || window._pendingTab; window._pendingTab = null; }
  if (!DP_TABS[st.tab]) st.tab = 'exam';
  c.innerHTML = `${_dpHeader()}
    ${missing.length ? `<div class="notice notice-warn">${icon('alert')}<div><strong>Une partie du dossier n'a pas pu être chargée :</strong> ${missing.join(', ')}.</div><button type="button" class="btn btn-sm" data-do="reload">Réessayer</button></div>` : ''}
    <div class="dp-body" id="dpBody"></div>`;
  _dpShowTab();
}

const DP_TABS = {
  exam: () => _dpExamTab(), hist: () => _dpConsultTab(), ivt: () => _dpIvtTab(), media: () => _dpMediaTab(),
  ordo: () => _dpOrdoTab(), rdvp: () => _dpRdvTab(), suivi: () => _dpPostopTab(), qst: () => _dpQuestionTab(),
};

function _dpShowTab() {
  const body = document.getElementById('dpBody');
  if (!body) return;
  if (typeof _resetRecorder === 'function') _resetRecorder();
  body.innerHTML = DP_TABS[_dp.tab]();
  document.querySelectorAll('.page-head .tab-btn[data-tab]').forEach(b => {
    const on = b.dataset.tab === _dp.tab;
    b.classList.toggle('active', on);
    if (on) { b.setAttribute('aria-current', 'true'); _dpRevealTab(b); } else b.removeAttribute('aria-current');
  });
  if (_dp.tab === 'exam') { _dpWatchTrends(body); _dpPreload(); }
}
function _dpRevealTab(b) { const n = b.parentElement; if (b.offsetLeft < n.scrollLeft || b.offsetLeft + b.offsetWidth > n.scrollLeft + n.clientWidth) n.scrollLeft = b.offsetLeft - 16; }
function dpGoTab(id) { _dp.tab = id; _dpShowTab(); const m = document.getElementById('mainContent'); if (m.scrollTop > 200) m.scrollTop = 0; }

const _dpDoc = id => [..._dp.patient.imagerie, ..._dp.docs, ...(_dp.deleted || [])].find(d => d.id === id);

const DP_DO = {
  reload: () => showView('patient-profile', dpName()),
  tab: id => dpGoTab(id),
  visit: id => dpSelectVisit(id),
  mode: id => { _dp.mode = id; document.getElementById('dpNow').innerHTML = _dpNow(); document.querySelector(`.dp-viewer [data-id="${id}"]`)?.focus(); },
  metric: id => {
    _dp.metric = id;
    const s = document.querySelector('.dp-trend');
    s.outerHTML = _dpTrendSection(id, true, 0);
    _dpWatchTrends(document.getElementById('dpBody'));
    document.querySelector(`.dp-trend [data-do=metric][data-id=${id}]`).focus();
  },
  seeVisit: id => { _dp.visit = id; dpGoTab('exam'); },
  view: id => openImageViewer(id),
  // Fiche
  addConsult: () => openAddConsultation(_dp.pid), editConsult: id => openEditConsultation(_dp.pid, id), deleteConsult: id => deleteConsultation(_dp.pid, id), report: id => generateConsultationSummary(_dp.pid, id),
  addOrdo: () => openAddOrdonnance(_dp.pid), renewOrdo: id => openAddOrdonnance(_dp.pid, id), printOrdo: id => printOrdonnance(id), pdfOrdo: id => downloadOrdonnancePDF(_dp.pid, id), deleteOrdo: id => deleteOrdonnance(_dp.pid, id),
  addIvt: () => openAddIVT(_dp.pid), deleteIvt: id => deleteIVT(_dp.pid, id),
  message: () => openMessageModal(_dp.pid, '', ''), assistant: () => startAiContext(_dp.pid), editPatient: () => openEditPatient(_dp.pid), assign: () => openAssignerMedecin(_dp.pid),
  addSurgery: () => setDateChirurgie(_dp.pid), editSurgery: () => editChirurgie(_dp.pid, _dp.patient.date_chirurgie, _dp.patient.type_chirurgie || ''), removeSurgery: () => deleteChirurgie(_dp.pid),
  pdf: () => downloadPatientPDF(_dp.pid), printSummary: () => printPatientSummary(_dp.pid), exportAnon: () => exportPatientAnon(_dp.pid),
  portalLink: () => copyPatientPortalLink(_dp.account.username || '', dpName()), createAccount: () => openCreateAccount(_dp.pid, dpName(), _dp.patient.email || ''), invite: () => sendPatientInvite(_dp.pid),
  deletePatient: () => deletePatient(_dp.pid, dpName()),
  // Rendez-vous
  addRdv: () => openAddRdv(_dp.pid), editRdv: id => openEditRdvModal(id), confirmRdv: id => validerRdv(id, 'confirmé'), deleteRdv: id => deleteRdv(id), reminders: () => triggerEmailReminders(),
  // Images et documents
  addImages: () => openUploadImagerie(_dp.pid), sortImages: () => { _dp.eye = 'none'; dpGoTab('media'); }, eyeFilter: id => { _dp.eye = id; _dpShowTab(); document.querySelector(`#dpBody [data-do=eyeFilter][data-id="${id}"]`)?.focus(); },
  docInfo: id => openDocInfo(id), docEdit: id => openEditDoc(id), docValidate: id => validateDoc(id), docDelete: id => softDeleteDoc(id), docRestore: id => restoreDoc(id), docAnalyze: id => analyzeDocAI(id),
  docFile: id => window.open(dpImgUrl(id), '_blank', 'noopener'), docDownload: id => { const a = document.createElement('a'); a.href = `${dpImgUrl(id)}?download=1`; a.download = ''; a.click(); },
  // Questions
  answer: id => { _dp.answering = id; _dpShowTab(); document.getElementById(`rep-${id}`)?.focus(); }, sendAnswer: id => sendReponse(_dp.pid, id), useDraft: id => { const t = document.getElementById(`rep-${id}`); t.value = _dp.drafts[id] = _dp.questions.find(q => q.id === id).reponse_ia; t.focus(); },
  archiveQuestion: id => dpArchiveQuestion(id),
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]');
  if (!b || !_dp || !DP_DO[b.dataset.do]) return;
  if (b.closest('summary')) e.preventDefault();
  DP_DO[b.dataset.do](b.dataset.id, b);
});
// Une réponse commencée survit à un changement d'onglet ou à un rechargement du dossier.
document.addEventListener('input', e => { if (e.target.id?.startsWith('rep-') && e.target.closest('.dp-questions')) _dp.drafts[e.target.id.slice(4)] = e.target.value; });
document.addEventListener('change', e => { if (e.target.id === 'dpTypeFilter') { _dp.type = e.target.value; _dpShowTab(); document.getElementById('dpTypeFilter').focus(); } });
document.addEventListener('toggle', e => {
  const d = e.target;
  if (d.matches?.('details.dp-visit')) _dp.open[d.open ? 'add' : 'delete'](d.dataset.id);
  if (d.id === 'dpDeleted' && d.open) _dpLoadDeleted();
  if (d.id === 'dpArchived' && d.open) _dpLoadArchived();
}, true);
// Image illisible : un message à la place, jamais une icône cassée.
document.addEventListener('error', e => {
  const im = e.target;
  if (!im.matches?.('img.dp-img')) return;
  const box = document.createElement('span');
  box.className = 'viewer-empty';
  box.textContent = "L'image n'a pas pu être chargée.";
  im.replaceWith(box);
}, true);
/** Appelé par le suivi post-opératoire (rdv.js). */
function modifierOperation() { DP_DO.editSurgery(); }

const _dpMenu = (items, label = 'Autres actions') => `<details class="menu"><summary class="btn btn-quiet btn-icon btn-sm" aria-label="${escA(label)}" title="Autres actions">${icon('dots', 15)}</summary><div class="menu-list">${items.filter(Boolean).join('')}</div></details>`;
const _dpItem = (ic, label, act, id, cls = '') => `<button type="button" class="menu-item ${cls}" data-do="${act}" data-id="${escA(id)}">${icon(ic)}${label}</button>`;
const _dpEmpty = (title, text, act, verb) => `<div class="empty"><h2 class="empty-title">${title}</h2><p class="empty-text">${text}</p>${act ? `<button type="button" class="btn" data-do="${act}">${verb}</button>` : ''}</div>`;

// ─── CONSULTATIONS ────────────────────────────────────────────────────────────
function _dpConsultTab() {
  const list = _dp.patient.historique, total = _dp.patient.historique_total ?? list.length;
  if (!list.length) return _dpEmpty('Aucune consultation', 'Chaque consultation garde les mesures des deux yeux, le diagnostic et le traitement.', 'addConsult', 'Saisir la première consultation');
  if (!_dp.open.size && !_dp.seenList) { _dp.open.add(list[0].id); _dp.seenList = true; }
  const eye = (h, e) => `<span class="dp-c-eye"><span class="dp-c-tag">${e.toUpperCase()}</span><span>${escH(dpNum(h[`acuite_${e}`])) || dpNone}</span><span class="dp-c-iop">${h[`tension_${e}`] ? `${dpIop(h[`tension_${e}`])}${parseIOP(h[`tension_${e}`]) > TONUS_ELEVE ? '' : ' mmHg'}` : ''}</span></span>`;
  return `
  <div class="dp-c-head" aria-hidden="true"><span>Date</span><span>Motif</span><span class="eyes dp-c-eyes"><span>OD, acuité et tonus</span><span>OG, acuité et tonus</span></span></div>
  <div class="dp-c-list">${list.map(h => `
    <details class="dp-visit" data-id="${escA(h.id)}"${_dp.open.has(h.id) ? ' open' : ''}>
      <summary><span class="dp-c-date">${dpDate(h.date) || 'Sans date'}</span>
        <span class="dp-c-main"><span class="list-title">${escH(h.motif || 'Consultation')}</span>${h.diagnostic ? `<span class="list-sub">${escH(h.diagnostic)}</span>` : ''}</span>
        <span class="eyes dp-c-eyes">${eye(h, 'od')}${eye(h, 'og')}</span>${icon('chevron-down', 16)}</summary>
      ${_dpConsultDetail(h)}
    </details>`).join('')}</div>
  ${total > list.length ? `<p class="muted dp-gap">Les ${list.length} consultations les plus récentes sont affichées, sur ${total}.</p>` : ''}`;
}

function _dpConsultDetail(h) {
  const line = (label, od, og) => (od || og ? `<tr><th scope="row">${label}</th><td>${od || dpNone}</td><td>${og || dpNone}</td></tr>` : '');
  const f = (k, show = v => escH(dpNum(v))) => ['od', 'og'].map(e => (h[`${k}_${e}`] ? show(h[`${k}_${e}`]) : ''));
  const rows = line('Acuité', ...f('acuite')) + line('Tonus (mmHg)', ...f('tension', dpIop)) + line('Réfraction', ...DP_EYES.map(e => escH(dpRefraction(h, e))));
  const text = (label, v) => (v ? `<div><dt>${label}</dt><dd>${escH(v)}</dd></div>` : '');
  const texts = text('Diagnostic', h.diagnostic) + text('Traitement', h.traitement) + text('Injection', dpIvtText(h)) + text('Segment antérieur', h.segment_ant) + text('Notes', h.notes) + text('Médecin', dpDoctor(h.medecin));
  const pics = _dp.images.filter(d => d.date === h.date).length;
  return `<div class="dp-c-detail">
    <div class="dp-c-grid">
      ${rows ? `<table class="table table-plain eyes dp-eyes-table"><thead><tr><th scope="col"><span class="sr-only">Mesure</span></th><th scope="col">OD</th><th scope="col">OG</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">Aucune mesure pour cette visite.</p>'}
      ${texts ? `<dl class="dl">${texts}</dl>` : ''}
    </div>
    <div class="btn-group dp-gap">
      <button type="button" class="btn btn-sm" data-do="editConsult" data-id="${escA(h.id)}">Modifier</button>
      <button type="button" class="btn btn-sm" data-do="seeVisit" data-id="${escA(h.id)}">${pics ? `Voir ${pics > 1 ? `les ${pics} images` : "l'image"}` : "Ouvrir dans l'examen"}</button>
      <button type="button" class="btn btn-sm" data-do="report" data-id="${escA(h.id)}">${icon('sparkle', 14)}Compte-rendu IA</button>
      <button type="button" class="btn btn-sm btn-danger" data-do="deleteConsult" data-id="${escA(h.id)}">Supprimer</button>
    </div>
      </div>`;
}

// ─── IMAGERIE ET DOCUMENTS ────────────────────────────────────────────────────
function _dpMediaTab() {
  const imgs = [..._dp.patient.imagerie].sort((a, b) => b.date.localeCompare(a.date)), docs = _dp.docs;
  const del = `<details class="dp-fold" id="dpDeleted"><summary>${icon('chevron-right', 15)}Documents supprimés</summary><div id="dpDeletedList"></div></details>`;
  if (!imgs.length && !docs.length) return _dpEmpty('Aucune image ni document', "Rétinographies, OCT, champs visuels ou comptes-rendus en PDF. Les fichiers envoyés par le patient arrivent aussi ici.", 'addImages', 'Ajouter des images') + del;
  const noEye = imgs.filter(d => !d.oeil).length;
  if (_dp.eye === 'none' && !noEye) _dp.eye = '';
  const types = [...new Set(imgs.map(d => d.type))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (_dp.type && !types.includes(_dp.type)) _dp.type = '';
  const shown = imgs.filter(d => (!_dp.eye || (_dp.eye === 'none' ? !d.oeil : dpHasEye(d, _dp.eye))) && (!_dp.type || d.type === _dp.type));
  const dates = [...new Set(shown.map(d => d.date))], kinds = ['fundus', 'oct', 'autre'];
  const f = (id, label) => `<button type="button" data-do="eyeFilter" data-id="${id}" aria-pressed="${_dp.eye === id}">${label}</button>`;
  const waiting = docs.filter(d => !d.valide), sent = [...waiting, ...docs.filter(d => d.valide)];
  return `
  ${sent.length ? `<section class="section">
    <h2 class="section-title">Envoyés par le patient${waiting.length ? `, ${waiting.length} à valider` : ''}</h2>
    <ul class="list">${sent.map(_dpSentRow).join('')}</ul>
  </section>` : ''}
  <section class="section" aria-label="Images du cabinet">
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Œil">${f('', 'Tous')}${f('OD', 'OD')}${f('OG', 'OG')}${noEye ? f('none', `Sans œil ${noEye}`) : ''}</div>
      ${types.length > 1 ? `<label class="dp-select"><span class="sr-only">Type d'image</span><select class="input" id="dpTypeFilter"><option value="">Tous les types</option>${types.map(x => `<option${x === _dp.type ? ' selected' : ''}>${escH(x)}</option>`).join('')}</select></label>` : ''}
      <div class="toolbar-end"><button type="button" class="btn" data-do="addImages">${icon('plus', 15)}Ajouter des images</button></div>
    </div>
    ${_dp.eye === 'none' ? '<p class="muted dp-hint-line">Indiquez l\'œil pour que ces images apparaissent dans l\'examen, du bon côté.</p>' : ''}
    ${!shown.length ? `<p class="muted dp-hint-line">${imgs.length ? 'Aucune image pour ce filtre.' : 'Aucune image ajoutée par le cabinet.'}</p>` : dates.map(date => {
      const v = _dp.visits.find(x => x.date === date), day = shown.filter(d => d.date === date);
      // Par type : OD à gauche, OG à droite. Une place vide montre l'œil qui manque ce jour-là.
      const groups = [...new Set(day.map(d => d.type))].sort((a, b) => kinds.indexOf(dpKind({ type: a })) - kinds.indexOf(dpKind({ type: b })) || a.localeCompare(b, 'fr')).map(type => day.filter(d => d.type === type));
      return `<section class="dp-day"><h3 class="dp-day-title">${dpDate(date)}${v ? ` <span class="muted">${escH(v.motif || '')}</span>` : ''}</h3><div class="dp-groups${_dp.eye ? ' is-one' : ''}">${groups.map(g => `<div class="dp-tiles eyes">${_dpPair(g)}</div>`).join('')}</div></section>`;
    }).join('')}
  </section>${del}`;
}

/** Un type d'image, un jour : OD puis OG, et l'œil manquant dit en toutes lettres. */
function _dpPair(g) {
  const of = e => g.filter(d => d.oeil === e).map(_dpTile).join(''), both = g.filter(d => !DP_EYES.includes(d.oeil)).map(_dpTile).join('');
  const hole = e => (_dp.eye || both ? '' : `<p class="dp-hole muted" data-eye="${e}">Pas d'image ${e}</p>`);
  return (of('OD') || hole('OD')) + (of('OG') || hole('OG')) + both;
}
const _dpFileWord = d => (!d.has_image ? 'Sans fichier' : /pdf/.test(d.mime) || /\.pdf$/i.test(d.description || '') ? 'PDF' : 'DICOM');
function _dpTile(d) {
  const eye = dpEyeLabel(d), pic = dpIsPicture(d);
  return `<figure class="dp-tile" data-eye="${d.oeil}">
    <button type="button" class="dp-tile-open" data-do="${pic ? 'view' : 'docInfo'}" data-id="${escA(d.id)}" aria-label="Ouvrir : ${escA(d.type)} ${eye}, ${dpDate(d.date)}">${eye ? `<span class="viewer-label">${eye}</span>` : ''}${pic ? `<img class="dp-img" loading="lazy" src="${dpImgUrl(d.id)}" alt="">` : `<span class="viewer-empty">${icon('file', 20)}${_dpFileWord(d)}</span>`}</button>
    <figcaption><span class="dp-tile-text"><span>${escH(d.type)}</span>${eye ? '' : '<span class="muted">Œil non indiqué</span>'}${d.analyse_ia ? '<span class="muted">Note IA à vérifier</span>' : ''}</span>
      ${eye || !pic ? '' : `<button type="button" class="btn btn-sm" data-do="docEdit" data-id="${escA(d.id)}">Préciser</button>`}${_dpMenu(_dpDocItems(d), `Actions, ${d.type} ${eye}`)}</figcaption>
  </figure>`;
}
function _dpDocItems(d) {
  return [_dpItem('info', 'Détails', 'docInfo', d.id), _dpItem('edit', 'Modifier la date, l\'œil ou le type', 'docEdit', d.id),
    d.has_image && _dpItem('download', 'Télécharger', 'docDownload', d.id), !dpIsPicture(d) && _dpItem('sparkle', 'Demander une note IA', 'docAnalyze', d.id),
    '<hr>', _dpItem('trash', 'Supprimer', 'docDelete', d.id, 'danger')];
}
function _dpSentRow(d) {
  const pic = dpIsPicture(d), ai = { pending: 'Note IA en cours', failed: 'Note IA en échec', failed_temp: 'Note IA en échec', failed_perm: 'Note IA en échec' }[d.analysis_status] || (d.analyse_ia ? 'Note IA à vérifier' : '');
  return `<li class="list-row is-link dp-sent">
    <span class="dp-thumb">${pic ? `<img class="dp-img" loading="lazy" src="${dpImgUrl(d.id)}" alt="">` : icon('file', 18)}</span>
    <div class="list-main"><button type="button" class="row-open" data-do="${pic ? 'view' : 'docInfo'}" data-id="${escA(d.id)}">${escH(d.type)}${d.oeil ? ` ${dpEyeLabel(d)}` : ''}</button><div class="list-sub">${[`Reçu le ${dpDate(d.date)}`, escH(d.description), ai].filter(Boolean).join(', ')}</div></div>
    <div class="list-end">${d.valide ? '<span class="status status-ok">Validé</span>' : `<button type="button" class="btn btn-sm" data-do="docValidate" data-id="${escA(d.id)}">${icon('check', 14)}Valider</button>`}${_dpMenu(_dpDocItems(d), `Actions, ${d.type}`)}</div>
  </li>`;
}
async function _dpLoadDeleted() {
  const box = document.getElementById('dpDeletedList');
  box.innerHTML = skeletonHTML(2);
  const list = await api(`/api/patients/${_dp.pid}/documents/deleted`);
  if (!box.isConnected) return;
  if (!Array.isArray(list)) { box.innerHTML = '<p class="alert-text">La liste n\'a pas pu être chargée. Refermez puis rouvrez pour réessayer.</p>'; return; }
  _dp.deleted = list;
  box.innerHTML = list.length ? `<ul class="list">${list.map(d => `<li class="list-row"><div class="list-main"><div class="list-title">${escH(d.type)} ${dpEyeLabel(d)}</div><div class="list-sub">Du ${dpDate(d.date)}, supprimé le ${dpDate(d.deleted_at)}</div></div><div class="list-end">${d.has_image ? `<button type="button" class="btn btn-sm" data-do="${dpIsPicture(d) ? 'view' : 'docFile'}" data-id="${escA(d.id)}">Voir</button>` : ''}<button type="button" class="btn btn-sm" data-do="docRestore" data-id="${escA(d.id)}">${icon('undo', 14)}Restaurer</button></div></li>`).join('')}</ul>` : '<p class="muted">Aucun document supprimé.</p>';
}

async function _dpDocWrite(id, path, method, body) {
  const res = await api(`/api/patients/${_dp.pid}/documents/${id}${path}`, method, body);
  if (!res.ok) { toast(res.error || "L'opération n'a pas abouti", 'error'); return false; }
  return true;
}
const _dpReload = () => renderPatientProfile(document.querySelector('#mainContent .view-root'), _dp.pid).catch(e => { console.error(e); toast("Le dossier n'a pas pu être rechargé", 'error'); });

async function validateDoc(id) { if (await _dpDocWrite(id, '/validate', 'POST')) { toast('Document validé'); _dpReload(); } }
async function softDeleteDoc(id) {
  if (!await _dpDocWrite(id, '', 'DELETE')) return;
  if (document.getElementById('dpViewer')?.classList.contains('open')) closeModal('dpViewer');
  _dpReload();
  showUndoToast('Document supprimé', () => restoreDoc(id));
}
async function restoreDoc(id) { if (await _dpDocWrite(id, '/restore', 'POST')) { toast('Document restauré'); _dpReload(); } }

/** Détails d'un document, et note de l'IA. Seul endroit où cette note est affichée. */
function openDocInfo(id) {
  const d = _dpDoc(id);
  if (!d) return;
  const failed = /^failed/.test(d.analysis_status || ''), pic = dpIsPicture(d);
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  showModal(d.type, `
    <dl class="dl dl-row">
      ${row("Date d'examen", dpDate(d.date))}${row('Œil', d.oeil ? DP_EYE_NAMES[d.oeil].replace(/^./, m => m.toUpperCase()) : 'Non indiqué')}
      ${row('Description', escH(d.description))}${row('Notes', escH(d.notes))}${row('Envoyé par', d.uploaded_by === 'patient' ? 'Le patient' : 'Le cabinet')}
      ${row('Fichier', d.has_image ? (pic ? 'Image' : _dpFileWord(d)) : 'Aucun fichier')}
    </dl>
    ${d.analysis_status === 'pending' ? `<div class="ai-note dp-gap" aria-live="polite"><div class="ai-note-label">${icon('sparkle', 15)}Note IA en cours de rédaction</div></div>`
      : d.analyse_ia ? `<div class="ai-note dp-gap"><div class="ai-note-label">${icon(failed ? 'alert' : 'sparkle', 15)}${failed ? 'La note IA a échoué' : 'Brouillon à vérifier par le médecin'}</div>${escH(stripEmoji(d.analyse_ia))}</div>` : ''}
    <div class="btn-group dp-gap">
      ${d.has_image ? `<button type="button" class="btn" data-do="${pic ? 'view' : /DICOM/.test(_dpFileWord(d)) ? 'docDownload' : 'docFile'}" data-id="${escA(id)}">${/DICOM/.test(_dpFileWord(d)) && !pic ? 'Télécharger le fichier' : 'Ouvrir le fichier'}</button>` : ''}
      ${!pic && d.analysis_status !== 'pending' ? `<button type="button" class="btn" data-do="docAnalyze" data-id="${escA(id)}">${icon('sparkle', 15)}${d.analyse_ia ? 'Refaire la note IA' : 'Demander une note IA'}</button>` : ''}
    </div>`);
}

async function analyzeDocAI(id) {
  const pid = _dp.pid, res = await api(`/api/patients/${pid}/documents/${id}/analyze`, 'POST', {});
  if (res.consent_required) { toast("Le patient n'a pas donné son accord pour l'IA. Il peut le donner depuis son espace, dans Paramètres, puis Consentements.", 'warning', { duration: 9000 }); return; }
  if (!res.ok) { toast(res.error || "La note IA n'a pas pu être demandée", 'error'); return; }
  const d = _dpDoc(id);
  d.analysis_status = 'pending';
  openDocInfo(id);
  for (let i = 0; i < 25; i++) {
    await new Promise(r => setTimeout(r, 3000));
    if (_dp.pid !== pid) return;
    const list = d.source === 'imagerie' ? (await api(`/api/patients/${pid}`)).imagerie : await api(`/api/patients/${pid}/documents`);
    const now = Array.isArray(list) && list.find(x => x.id === id);
    if (!now || now.analysis_status === 'pending') continue;
    Object.assign(d, now);
    if (document.getElementById('modalDynamic')?.classList.contains('open') && document.getElementById('modalDynTitle').textContent === d.type) openDocInfo(id);
    else toast(/^failed/.test(now.analysis_status) ? 'La note IA a échoué' : 'La note IA est prête. À vérifier.', /^failed/.test(now.analysis_status) ? 'error' : 'info');
    if (_dp.tab === 'media') _dpShowTab();
    return;
  }
}

// ── Ajout et correction d'images ──
const DP_IMG_TYPES = ['Rétinographie', 'OCT', 'OCT Macula', 'OCT RNFL', "Fond d'œil", 'Angiographie', 'Champ visuel', 'Topographie cornéenne', 'Biométrie', 'Autre'];
function _dpImgFields(k, type, eye, hint = '') {
  const known = DP_IMG_TYPES.find(x => _norm(x) === _norm(type)), custom = type && !known;
  return `
    <div class="field"><label class="field-label" for="upType${k}">Type</label><select class="input" id="upType${k}" data-type>${DP_IMG_TYPES.map(x => `<option${x === (custom ? 'Autre' : known) ? ' selected' : ''}>${escH(x)}</option>`).join('')}</select>
      <input class="input dp-custom" data-custom aria-label="Préciser le type" placeholder="Préciser le type" maxlength="80" value="${custom ? escA(type) : ''}"${custom ? '' : ' hidden'}></div>
    <fieldset class="field dp-eye-field"><legend class="field-label">Œil</legend>
      <div class="seg eyes">${[['OD', 'OD'], ['OG', 'OG'], ['ODG', 'Les deux'], ['-', 'Sans objet']].map(([v, l]) => `<label class="dp-radio"><input type="radio" name="upEye${k}" value="${v}"${v === eye ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      ${hint ? `<p class="field-hint">${hint}</p>` : ''}<p class="field-error">${icon('alert', 14)}Indiquez l'œil.</p></fieldset>`;
}
document.addEventListener('change', e => {
  if (e.target.matches('[data-type]')) { const c = e.target.parentElement.querySelector('[data-custom]'); c.hidden = e.target.value !== 'Autre'; if (!c.hidden) c.focus(); }
  if (e.target.matches('.dp-eye-field input')) e.target.closest('.field').classList.remove('has-error');
});
function _dpReadImgFields(root) {
  const eye = root.querySelector('.dp-eye-field input:checked')?.value, sel = root.querySelector('[data-type]').value;
  root.querySelector('.dp-eye-field').classList.toggle('has-error', !eye);
  return { oeil: eye === '-' ? '' : eye, type: (sel === 'Autre' && root.querySelector('[data-custom]').value.trim()) || sel, ok: !!eye };
}

let _up = [];
function openUploadImagerie(pid) {
  _up = [];
  const v = dpVisit(), date = _dp.tab === 'exam' && v ? v.date : todayISO();
  showModal('Ajouter des images', `
    <label class="dp-drop" id="dpDrop"><input type="file" class="sr-only" id="dpFiles" autofocus multiple accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,.pdf,.dcm,application/dicom">
      <strong>Choisir des fichiers</strong><span class="muted">ou les déposer ici. JPEG, PNG, WebP, PDF ou DICOM.</span></label>
    <div class="field dp-date"><label class="field-label" for="upDate">Date de l'examen</label><input class="input" type="date" id="upDate" value="${escA(date)}" max="${todayISO()}"><p class="field-error">${icon('alert', 14)}<span></span></p></div>
    <div id="dpUpList"></div>`, () => _dpSendUploads(pid), { confirmLabel: 'Ajouter au dossier', size: 'lg' });
  const drop = document.getElementById('dpDrop'), input = document.getElementById('dpFiles');
  input.onchange = () => { _dpAddFiles(input.files); input.value = ''; };
  ['dragover', 'dragenter'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove('is-over'); }));
  drop.addEventListener('drop', e => _dpAddFiles(e.dataTransfer.files));
}
/** L'œil et le type lus dans le nom du fichier sont proposés, avec la mention « à vérifier ». */
function _dpGuess(name) {
  const n = ` ${_norm(name).replace(/[^a-z0-9]+/g, ' ')} `;
  const od = / (od|droit) /.test(n), og = / (og|os|gauche) /.test(n);
  return { eye: od !== og ? (od ? 'OD' : 'OG') : '', type: / oct /.test(n) ? 'OCT Macula' : / (cv|champ) /.test(n) ? 'Champ visuel' : / topo/.test(n) ? 'Topographie cornéenne' : 'Rétinographie' };
}
function _dpAddFiles(files) {
  const list = document.getElementById('dpUpList');
  [...files].forEach(file => {
    const k = `f${Date.now()}${_up.length}`, g = _dpGuess(file.name), pic = file.type.startsWith('image/');
    const el = document.createElement('div');
    el.className = 'dp-up';
    el.innerHTML = `<span class="dp-thumb dp-up-thumb">${pic ? '<img alt="">' : icon('file', 20)}</span>
      <div class="dp-up-main"><div class="dp-up-name"><span></span><span class="muted">${file.size > 1048576 ? `${dpNum((file.size / 1048576).toFixed(1))} Mo` : `${Math.max(1, Math.round(file.size / 1024))} Ko`}</span></div>
        <div class="dp-up-fields">${_dpImgFields(k, g.type, g.eye, g.eye ? 'Lu dans le nom du fichier, à vérifier.' : '')}</div>
        <div class="dp-up-state" aria-live="polite"></div></div>
      <button type="button" class="icon-btn" aria-label="Retirer ce fichier">${icon('x', 15)}</button>`;
    el.querySelector('.dp-up-name span').textContent = file.name;
    if (pic) { const im = el.querySelector('img'), u = URL.createObjectURL(file); im.onload = im.onerror = () => URL.revokeObjectURL(u); im.src = u; }
    const item = { file, el };
    el.querySelector('.icon-btn').onclick = () => { _up = _up.filter(x => x !== item); el.remove(); };
    _up.push(item);
    list.appendChild(el);
  });
  if (files.length) document.getElementById('modalDynamic').dataset.dirty = '1';
}
async function _dpSendUploads(pid) {
  if (!_up.length) { toast('Choisissez au moins un fichier', 'warning'); return; }
  const date = document.getElementById('upDate'), df = date.closest('.field'), bad = !date.value ? 'Indiquez la date.' : date.value > todayISO() ? "La date ne peut pas être dans le futur." : '';
  df.classList.toggle('has-error', !!bad);
  df.querySelector('.field-error span').textContent = bad;
  const jobs = _up.map(item => ({ item, ...(_dpReadImgFields(item.el)) }));
  const wrong = jobs.find(j => !j.ok);
  if (bad || wrong) { (bad ? date : wrong.item.el.querySelector('.dp-eye-field input')).focus(); return; }
  let done = 0;
  for (const j of jobs) {
    const state = j.item.el.querySelector('.dp-up-state');
    state.innerHTML = '<progress max="100" value="0">Envoi</progress>';
    const res = await _dpPostFile(pid, j, date.value, p => { const b = state.querySelector('progress'); if (b) b.value = p; });
    if (res.ok) { done++; _up = _up.filter(x => x !== j.item); j.item.el.remove(); }
    else state.innerHTML = `<p class="alert-text">${escH(res.error || "Ce fichier n'a pas pu être envoyé.")}</p>`;
  }
  if (done) { if (_dp.tab === 'exam') { const v = _dp.visits.find(x => x.date === date.value); if (v) _dp.visit = v.id; } _dpReload(); }
  if (!_up.length) { closeModal(); toast(done > 1 ? `${done} images ajoutées` : 'Image ajoutée'); }
}
// XHR et non fetch : c'est le seul moyen de suivre la progression d'un envoi.
function _dpPostFile(pid, { item, type, oeil }, date, onProgress) {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest(), fd = new FormData();
    xhr.open('POST', `/api/patients/${encodeURIComponent(pid)}/upload`);
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    xhr.timeout = 300000;
    xhr.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100));
    xhr.onload = async () => { if ((xhr.status === 401 || xhr.status === 403) && !await checkSession()) { resolve({ error: 'Reconnectez-vous, puis ajoutez de nouveau ce fichier.' }); return; } try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({ error: xhr.status === 429 ? 'Trop d\'envois. Réessayez dans une minute.' : 'Le serveur a refusé ce fichier.' }); } };
    xhr.onerror = () => resolve({ error: 'Connexion impossible. Réessayez.' });
    xhr.ontimeout = () => resolve({ error: "L'envoi a pris trop de temps. Réessayez." });
    fd.append('file', item.file, item.file.name);
    Object.entries({ type, oeil, date, description: item.file.name }).forEach(([k, v]) => fd.append(k, v));
    xhr.send(fd);
  });
}

function openEditDoc(id) {
  const d = _dpDoc(id);
  showModal('Modifier le document', `
    ${dpIsPicture(d) ? `<div class="viewer dp-edit-view"><img class="dp-img" src="${dpImgUrl(id)}" alt=""></div>` : ''}
    <div class="dp-up-fields" id="dpEditDoc">${_dpImgFields('E', d.type, d.oeil)}</div>
    <div class="field dp-date"><label class="field-label" for="edDate">Date de l'examen</label><input class="input" type="date" id="edDate" value="${escA(d.date)}" max="${todayISO()}"></div>
    <div class="field"><label class="field-label" for="edDesc">Description <span class="muted">(facultatif)</span></label><input class="input" id="edDesc" maxlength="500" value="${escA(d.description)}"></div>`, async () => {
    const f = _dpReadImgFields(document.getElementById('dpEditDoc'));
    if (!f.ok) return;
    if (!await _dpDocWrite(id, '', 'PUT', { type: f.type, oeil: f.oeil, date: document.getElementById('edDate').value, description: document.getElementById('edDesc').value })) return;
    closeModal();
    if (document.getElementById('dpViewer')?.classList.contains('open')) closeModal('dpViewer');
    toast('Document modifié');
    _dpReload();
  });
}

// ─── VISIONNEUSE PLEIN ÉCRAN ──────────────────────────────────────────────────
// Une série = même œil et même type d'image. Précédent et suivant changent de date
// dans la série. Zoom, déplacement et réglages s'appliquent aux deux images comparées.
const _vw = {};
const _vwFlat = () => Object.assign(_vw, { z: 1, x: 0, y: 0, light: 100, contrast: 100 });

function openImageViewer(id) {
  const start = _dpDoc(id);
  if (!start) return;
  if (document.getElementById('modalDynamic')?.classList.contains('open')) closeModal();
  const all = [..._dp.patient.imagerie, ..._dp.docs.filter(d => d.valide || d.id === id)];
  if (!all.some(d => d.id === id)) all.push(start); // document supprimé, ouvert depuis l'historique
  const key = d => `${d.oeil || ''}|${dpKind(d) === 'autre' ? d.type : dpKind(d)}`, order = { OD: 0, OG: 1, ODG: 2 };
  _vw.series = {};
  all.filter(dpIsPicture).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).forEach(d => {
    const k = key(d);
    (_vw.series[k] ||= { label: [d.oeil ? dpEyeLabel(d) : 'Œil non indiqué', dpKind(d) === 'autre' ? d.type : DP_KINDS[dpKind(d)]].join(', '), rank: `${dpKind(d) === 'autre' ? 1 : 0}${dpKind(d)}${order[d.oeil] ?? 3}`, list: [] }).list.push(d);
  });
  _vw.k = key(start);
  _vw.i = _vw.series[_vw.k].list.findIndex(d => d.id === id);
  _vw.cmp = null;
  _vwFlat();
  let el = document.getElementById('dpViewer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dpViewer';
    el.className = 'modal-overlay dp-full';
    el.innerHTML = '<div class="modal viewer" role="dialog" aria-modal="true" aria-label="Image en plein écran" tabindex="-1"></div>';
    document.body.appendChild(el);
    _vwBind(el);
  }
  _vwDraw();
  if (!el.classList.contains('open')) _openOverlay(el, el.firstElementChild);
}
const _vwList = () => _vw.series[_vw.k].list;

function _vwDraw(focusKey) {
  const el = document.getElementById('dpViewer'), list = _vwList(), d = list[_vw.i], two = _vw.cmp !== null;
  const btn = (k, label, ic, extra = '') => `<button type="button" class="viewer-btn" data-vw="${k}"${ic ? ` aria-label="${label}" title="${label}"` : ''} ${extra}>${ic ? icon(ic, 17) : label}</button>`;
  const pick = (which, cur) => `<label class="dp-vw-pick"><span class="sr-only">${which === 'cmp' ? 'Date à gauche' : 'Date à droite'}</span><select data-vwsel="${which}">${list.map((x, n) => `<option value="${n}"${n === cur ? ' selected' : ''}>${dpDate(x.date)}</option>`).join('')}</select></label>`;
  const pane = (doc, sel) => `<div class="dp-pane"><img class="dp-img" draggable="false" src="${dpImgUrl(doc.id)}" alt="${escA(doc.type)} ${dpEyeLabel(doc)}, ${dpDate(doc.date)}"><span class="dp-pane-label"><strong>${escH(dpEyeLabel(doc) || 'Œil non indiqué')}</strong> ${sel || dpDate(doc.date)}</span></div>`;
  const keys = Object.keys(_vw.series).sort((a, b) => _vw.series[a].rank.localeCompare(_vw.series[b].rank, 'fr'));
  el.firstElementChild.innerHTML = `
    <div class="viewer-bar">
      <div class="dp-vw-left"><label class="dp-vw-pick"><span class="sr-only">Série d'images</span><select data-vwsel="k">${keys.map(k => `<option value="${escA(k)}"${k === _vw.k ? ' selected' : ''}>${escH(_vw.series[k].label)}</option>`).join('')}</select></label>
        <span class="dp-vw-who">${escH(dpName())}</span></div>
      <div class="viewer-tools">
        ${list.length > 1 ? `${btn('prev', 'Image précédente', 'chevron-left', _vw.i ? '' : 'disabled')}<span class="dp-vw-count">${_vw.i + 1} sur ${list.length}</span>${btn('next', 'Image suivante', 'chevron-right', _vw.i < list.length - 1 ? '' : 'disabled')}` : ''}
        ${btn('close', 'Fermer', 'x')}
      </div>
    </div>
    <div class="dp-stage${two ? ' is-two' : ''}">${two ? pane(list[_vw.cmp], pick('cmp', _vw.cmp)) : ''}${pane(d, two ? pick('i', _vw.i) : '')}</div>
    <div class="viewer-bar dp-vw-foot">
      <div class="viewer-tools">${btn('out', 'Réduire', 'zoom-out')}<output class="dp-vw-zoom"></output>${btn('in', 'Agrandir', 'zoom-in')}${btn('fit', 'Ajuster')}</div>
      <div class="dp-vw-ranges"><label>Luminosité<input type="range" min="40" max="240" value="${_vw.light}" data-vwr="light"></label><label>Contraste<input type="range" min="40" max="260" value="${_vw.contrast}" data-vwr="contrast"></label>${btn('reset', 'Réinitialiser')}</div>
      <div class="viewer-tools">${list.length > 1 ? btn('compare', 'Comparer deux dates', '', `aria-pressed="${two}"`) : ''}
        <details class="menu"><summary class="viewer-btn" aria-label="Autres actions" title="Autres actions">${icon('dots', 17)}</summary><div class="menu-list">
          ${[_dpItem('info', 'Détails', 'docInfo', d.id), _dpItem('edit', 'Modifier la date, l\'œil ou le type', 'docEdit', d.id), _dpItem('download', 'Télécharger', 'docDownload', d.id), '<hr>', d.deleted ? _dpItem('undo', 'Restaurer', 'docRestore', d.id) : _dpItem('trash', 'Supprimer', 'docDelete', d.id, 'danger')].join('')}</div></details></div>
    </div>
    ${d.analyse_ia ? `<div class="ai-note dp-vw-ai"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div>${escH(stripEmoji(d.analyse_ia))}</div>` : ''}`;
  _vwApply();
  if (focusKey) (el.querySelector(`[data-vw="${focusKey}"]:not(:disabled)`) || el.querySelector(`[data-vwsel="${focusKey}"]`) || el.firstElementChild).focus();
}
function _vwApply() {
  const el = document.getElementById('dpViewer'), stage = el.querySelector('.dp-pane'), w = stage.clientWidth, h = stage.clientHeight;
  const mx = w * (_vw.z - 1) / 2 + w * .25 * (_vw.z > 1), my = h * (_vw.z - 1) / 2 + h * .25 * (_vw.z > 1);
  _vw.x = Math.min(mx, Math.max(-mx, _vw.x)); _vw.y = Math.min(my, Math.max(-my, _vw.y));
  el.querySelectorAll('.dp-pane .dp-img').forEach(im => { im.style.transform = `translate(${_vw.x}px, ${_vw.y}px) scale(${_vw.z})`; im.style.filter = _vw.light === 100 && _vw.contrast === 100 ? '' : `brightness(${_vw.light}%) contrast(${_vw.contrast}%)`; });
  el.querySelector('.dp-vw-zoom').textContent = `${Math.round(_vw.z * 100)} %`;
  el.querySelector('.dp-stage').classList.toggle('is-zoomed', _vw.z > 1);
}
/** Zoom autour d'un point donné par rapport au centre du cadre. */
function _vwZoom(f, px = 0, py = 0) {
  const z = Math.min(12, Math.max(1, _vw.z * f)), r = z / _vw.z;
  _vw.x = px - (px - _vw.x) * r; _vw.y = py - (py - _vw.y) * r; _vw.z = z;
  if (z === 1) { _vw.x = 0; _vw.y = 0; }
  _vwApply();
}
function _vwStep(n, key) { const i = _vw.i + n; if (i < 0 || i >= _vwList().length) return; _vw.i = i; _vwDraw(key); }
const _vwDo = {
  prev: () => _vwStep(-1, 'prev'), next: () => _vwStep(1, 'next'), close: () => closeModal('dpViewer'), in: () => _vwZoom(1.5), out: () => _vwZoom(1 / 1.5), fit: () => _vwZoom(0),
  reset: () => { _vwFlat(); _vwDraw('reset'); },
  // Par défaut : la date d'avant à gauche, la date ouverte à droite.
  compare: () => { if (_vw.cmp !== null) _vw.cmp = null; else { if (!_vw.i) _vw.i = 1; _vw.cmp = _vw.i - 1; } _vwDraw('compare'); },
};
function _vwBind(el) {
  const center = (e, pane) => { const r = pane.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  el.addEventListener('click', e => { const b = e.target.closest('[data-vw]'); if (b) _vwDo[b.dataset.vw](); });
  el.addEventListener('change', e => {
    const s = e.target.dataset.vwsel;
    if (s === 'k') { // autre série : on reste à la date la plus proche
      const date = _vwList()[_vw.i].date;
      _vw.k = e.target.value;
      const l = _vwList(), n = l.reduce((b, d, i) => (Math.abs(dpDays(d.date, date)) < Math.abs(dpDays(l[b].date, date)) ? i : b), 0);
      Object.assign(_vw, { i: n, cmp: _vw.cmp !== null && l.length > 1 ? Math.max(0, n - 1) : null });
      if (_vw.cmp === _vw.i) _vw.i = 1;
      _vwZoom(0); _vwDraw('k');
    } else if (s) { _vw[s] = +e.target.value; _vwDraw(s); }
  });
  el.addEventListener('input', e => { const r = e.target.dataset.vwr; if (r) { _vw[r] = +e.target.value; _vwApply(); } });
  el.addEventListener('wheel', e => { const p = e.target.closest('.dp-pane'); if (!p) return; e.preventDefault(); _vwZoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0018)), ...center(e, p)); }, { passive: false });
  el.addEventListener('dblclick', e => { const p = e.target.closest('.dp-pane'); if (p && !e.target.closest('select')) _vwZoom(_vw.z > 1 ? 0 : 2.5, ...center(e, p)); });
  const fingers = new Map();
  el.addEventListener('pointerdown', e => { const p = e.target.closest('.dp-pane'); if (!p || e.target.closest('select')) return; p.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  el.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const other = [...fingers].find(([k]) => k !== e.pointerId)?.[1];
    if (other) {
      const d0 = Math.hypot(f.x - other.x, f.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y), p = e.target.closest('.dp-pane') || el.querySelector('.dp-pane');
      _vwZoom(d1 / Math.max(1, d0), ...center({ clientX: (e.clientX + other.x) / 2, clientY: (e.clientY + other.y) / 2 }, p));
    } else if (_vw.z > 1) { _vw.x += e.clientX - f.x; _vw.y += e.clientY - f.y; _vwApply(); }
    f.x = e.clientX; f.y = e.clientY;
  });
  ['pointerup', 'pointercancel'].forEach(n => el.addEventListener(n, e => fingers.delete(e.pointerId)));
  document.addEventListener('keydown', e => {
    if (_topOverlay() !== el || e.target.matches('select, input') || e.ctrlKey || e.metaKey || el.querySelector('details[open]')) return;
    const f = { ArrowLeft: 'prev', ArrowRight: 'next', '+': 'in', '=': 'in', '-': 'out', '0': 'fit', c: 'compare' }[e.key];
    if (!f || (f === 'compare' && _vwList().length < 2)) return;
    e.preventDefault(); _vwDo[f]();
  });
  addEventListener('resize', () => el.classList.contains('open') && _vwApply());
}

// ─── RENDEZ-VOUS ──────────────────────────────────────────────────────────────
function _dpRdvTab() {
  const all = [..._dp.patient.rdv].sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure)), today = todayISO();
  if (!all.length) return _dpEmpty('Aucun rendez-vous', "Les rendez-vous pris ici apparaissent dans l'agenda.", 'addRdv', 'Planifier un rendez-vous');
  const next = all.filter(r => r.date >= today), past = all.filter(r => r.date < today).reverse();
  const row = (r, isPast) => `<tr>
    <td class="num" data-label="Date"><div>${dpDate(r.date)}${r.date === today ? '<div class="cell-sub">Aujourd\'hui</div>' : ''}</div></td><td class="num" data-label="Heure">${escH(r.heure)}</td>
    <td data-label="Motif"><div><div class="cell-title">${escH(_normRdvType(r.type))}</div>${r.urgent ? '<div class="alert-text">Urgent</div>' : ''}${r.notes ? `<div class="cell-sub">${escH(r.notes)}</div>` : ''}${r.demande_par === 'patient' ? '<div class="cell-sub">Demandé par le patient</div>' : ''}</div></td>
    <td data-label="Médecin">${escH(dpDoctor(r.medecin)) || dpNone}</td><td data-label="Statut">${statusHTML(r.statut)}</td>
    <td class="cell-actions">${r.statut === 'en_attente' && !isPast ? `<button type="button" class="btn btn-sm" data-do="confirmRdv" data-id="${escA(r.id)}">Confirmer</button> ` : ''}${isPast ? '' : `<button type="button" class="btn btn-sm dp-desk" data-do="editRdv" data-id="${escA(r.id)}">Modifier</button> `}${_dpMenu([_dpItem('edit', 'Modifier', 'editRdv', r.id, isPast ? '' : 'dp-phone'), _dpItem('trash', 'Supprimer', 'deleteRdv', r.id, 'danger')], `Actions, rendez-vous du ${dpDate(r.date)}`)}</td></tr>`;
  const table = (list, isPast) => `<div class="table-wrap"><table class="table table-stack dp-rdv"><thead><tr><th scope="col">Date</th><th scope="col">Heure</th><th scope="col">Motif</th><th scope="col">Médecin</th><th scope="col">Statut</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${list.map(r => row(r, isPast)).join('')}</tbody></table></div>`;
  return `
  <section class="section"><div class="section-head"><h2 class="section-title">À venir</h2><div class="btn-group">
      <button type="button" class="btn btn-sm btn-quiet" data-do="reminders" title="Pour tous les patients attendus demain">${icon('mail', 14)}Envoyer les rappels de demain</button>
      <button type="button" class="btn btn-sm" data-do="addRdv">${icon('plus', 14)}Rendez-vous</button></div></div>
    ${next.length ? table(next) : '<p class="muted">Aucun rendez-vous à venir.</p>'}</section>
  ${past.length ? `<section class="section"><h2 class="section-title">Passés</h2>${table(past, true)}</section>` : ''}`;
}

// ─── SUIVI POST-OPÉRATOIRE ────────────────────────────────────────────────────
// Le tableau des contrôles et ses dialogues sont dans rdv.js, partagés avec la page Journée.
function _dpPostopTab() {
  const p = _dp.patient;
  return renderSuiviTab(_dp.suivi, p, _dp.pid) + (p.date_chirurgie ? `<details class="dp-fold"><summary>${icon('chevron-right', 15)}Consultations depuis l'opération</summary><div>${renderPostOpTimeline(p)}</div></details>` : '');
}

// ─── QUESTIONS DU PATIENT ─────────────────────────────────────────────────────
function _dpQuestionTab() {
  const wait = _dp.questions.filter(q => q.statut === 'en_attente'), done = _dp.questions.filter(q => q.statut !== 'en_attente');
  const archived = `<details class="dp-fold" id="dpArchived"><summary>${icon('chevron-right', 15)}Questions archivées</summary><div id="dpArchivedList"></div></details>`;
  if (!wait.length && !done.length) return _dpEmpty('Aucune question', "Les questions posées par le patient depuis son espace arrivent ici.") + archived;
  // Un seul formulaire ouvert : l'enregistreur vocal est unique dans la page.
  if (!wait.some(q => q.id === _dp.answering)) _dp.answering = wait[0]?.id;
  const audio = (q, kind) => `<audio controls preload="none" class="dp-audio" src="/api/questions/${encodeURIComponent(q.id)}/audio/${kind}"></audio>`;
  const ask = q => `<p class="q-text">${escH(q.question || 'Question vocale')}</p>${q.has_question_audio ? audio(q, 'question') : ''}<p class="muted">Posée le ${escH(dpDate(q.date))}</p>`;
  const form = q => `
    ${q.reponse_ia ? `<div class="ai-note dp-gap"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div>${escH(stripEmoji(q.reponse_ia))}<div class="dp-gap"><button type="button" class="btn btn-sm" data-do="useDraft" data-id="${escA(q.id)}">Reprendre ce texte</button></div></div>` : ''}
    <div class="dp-gap">${composerHTML({ id: `rep-${q.id}`, label: 'Votre réponse', value: _dp.drafts[q.id] || '' })}</div>
    <button type="button" class="btn dp-act" data-do="sendAnswer" data-id="${escA(q.id)}">${icon('send', 15)}Envoyer la réponse</button>`;
  return `<div class="page-narrow dp-questions">
    ${wait.length ? `<section class="section"><h2 class="section-title">Sans réponse</h2>${wait.map(q => `<article class="question-card">${ask(q)}${q.id === _dp.answering ? form(q) : `<button type="button" class="btn btn-sm dp-act" data-do="answer" data-id="${escA(q.id)}">Répondre</button>`}</article>`).join('')}</section>` : ''}
    ${done.length ? `<section class="section"><h2 class="section-title">Avec réponse</h2>${done.map(q => `<article class="question-card">${ask(q)}<div class="dp-answer"><div>${escH(q.reponse || 'Réponse vocale')}</div>${q.has_reponse_audio ? audio(q, 'reponse') : ''}<p class="muted">${[escH(dpDoctor(q.repondu_par)), q.date_reponse ? `le ${dpDate(q.date_reponse)}` : ''].filter(Boolean).join(', ')}</p></div><button type="button" class="btn btn-sm btn-quiet dp-act" data-do="archiveQuestion" data-id="${escA(q.id)}">${icon('archive', 14)}Archiver</button></article>`).join('')}</section>` : ''}
    ${archived}</div>`;
}
async function dpArchiveQuestion(id) {
  const res = await api(`/api/patients/${_dp.pid}/questions/${id}`, 'DELETE');
  if (!res.ok) { toast(res.error || "La question n'a pas pu être archivée", 'error'); return; }
  toast('Question archivée');
  _dpReload();
}
async function _dpLoadArchived() {
  const box = document.getElementById('dpArchivedList');
  box.innerHTML = skeletonHTML(2);
  const list = await api(`/api/patients/${_dp.pid}/questions/deleted`);
  if (!box.isConnected) return;
  box.innerHTML = !Array.isArray(list) ? '<p class="alert-text">La liste n\'a pas pu être chargée.</p>' : list.length ? list.map(q => `<article class="question-card"><p class="q-text">${escH(q.question || 'Question vocale')}</p><div class="dp-answer">${escH(q.reponse || 'Réponse vocale')}<p class="muted">${[escH(dpDoctor(q.repondu_par)), `archivée le ${dpDate(q.deleted_at)}`].filter(Boolean).join(', ')}</p></div></article>`).join('') : '<p class="muted">Aucune question archivée.</p>';
}
