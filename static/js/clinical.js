// ─── DOSSIER PATIENT : FORMULAIRES, ORDONNANCES, INJECTIONS, IMPRESSIONS ──────

const _dlgFooter = (modal, submit, label) => `<div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('${modal}')">Annuler</button><button type="button" class="btn btn-primary" id="${submit}">${label}</button></div>`;
/** Bloque le bouton pendant l'enregistrement : pas de double envoi. */
async function _dpBusy(btn, run) {
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  try { await run(); } finally { btn.removeAttribute('aria-busy'); }
}
// Ctrl + Entrée enregistre le dialogue ouvert.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
  const b = _topOverlay()?.querySelector('.modal-footer .btn-primary');
  if (b) { e.preventDefault(); b.click(); }
});

// ─── CHANGER DE MÉDECIN ───────────────────────────────────────────────────────
async function openAssignerMedecin(pid) {
  const list = MEDECINS.length ? MEDECINS : await api('/api/medecins'), current = window._currentPatient?.medecin_id || '';
  if (!Array.isArray(list)) { toast("La liste des médecins n'a pas pu être chargée", 'error'); return; }
  showModal('Changer de médecin', `<div class="field"><label class="field-label" for="assignMedecinSelect">Médecin</label><select class="input" id="assignMedecinSelect">${list.map(m => `<option value="${escA(m.id)}"${m.id === current ? ' selected' : ''}>${escH(`Dr ${m.prenom || ''} ${m.nom || ''}`.replace(/\s+/g, ' ').trim())}</option>`).join('')}</select><p class="field-hint">Ce médecin devient le médecin principal du patient.</p></div>`, async () => {
    const res = await api(`/api/patients/${pid}/assigner`, 'POST', { medecin_id: document.getElementById('assignMedecinSelect').value });
    if (!res.ok) { toast(res.error || "Le changement n'a pas pu être enregistré", 'error'); return; }
    closeModal();
    toast('Médecin modifié');
    loadPatient(pid);
  }, { size: 'sm' });
}

// ─── CONSULTATION ─────────────────────────────────────────────────────────────
const _CONSULT_EYE = [['acuite', 'Acuité'], ['tension', 'Tonus'], ['sph', 'Sphère'], ['cyl', 'Cylindre'], ['axe', 'Axe']];
const _consultKey = (k, e) => (k === 'acuite' || k === 'tension' ? `${k}_${e}` : `refraction_${e}_${k}`);

function openAddConsultation(pid) { _consultForm(pid, null); }
function openEditConsultation(pid, hid) {
  const h = _dp.patient.historique.find(x => x.id === hid);
  if (h) _consultForm(pid, h); else toast('Consultation introuvable', 'error');
}

function _consultForm(pid, h) {
  const v = k => h?.[k] ?? '', p = _dp.patient;
  const before = _dp.visits.filter(x => x !== h && (!h || x.date <= h.date)).reverse();
  const prev = k => { const x = before.find(y => y[k]); return x ? { value: x[k], date: x.date } : null; };
  // Pas d'exemple en gris dans les champs de mesure : il pourrait passer pour une valeur saisie.
  const input = (k, label, e) => {
    const key = _consultKey(k, e), old = prev(key), unit = { tension: 'mmHg', axe: '°' }[k];
    return `<td><div class="dp-in"><input class="input" id="c_${key}" value="${escA(v(key))}" autocomplete="off" ${k === 'acuite' ? '' : 'inputmode="decimal"'} aria-label="${label} ${e.toUpperCase()}"${old ? ` aria-describedby="p_${key}"` : ''} maxlength="40">${unit ? `<span class="dp-unit">${unit}</span>` : ''}</div><span class="is-high dp-warn" hidden>élevé</span><span class="dp-prev" id="p_${key}">${old ? `avant ${k === 'tension' ? dpIop(old.value) : escH(dpNum(old.value))}` : ''}</span></td>`;
  };
  const refr = ['od', 'og'].some(e => ['sph', 'cyl', 'axe'].some(k => prev(_consultKey(k, e))));
  const area = (k, label, rows, max) => `<div class="field"><label class="field-label" for="c_${k}">${label}</label><textarea class="input" id="c_${k}" rows="${rows}" maxlength="${max}">${escA(v(k))}</textarea></div>`;
  const last = before[0];
  document.getElementById('modalConsultationTitle').textContent = h ? 'Modifier la consultation' : 'Nouvelle consultation';
  document.getElementById('modalConsultationContent').innerHTML = `
    <p class="dp-who"><strong>${escH(dpName(p))}</strong>${(p.allergies || []).length ? ` <span class="alert-text">Allergie : ${p.allergies.map(escH).join(', ')}</span>` : ''}</p>
    <div class="field-grid dp-c-top">
      <div class="field"><label class="field-label" for="c_date">Date</label><input class="input" type="date" id="c_date" value="${escA(h ? h.date : todayISO())}"><p class="field-error">${icon('alert', 14)}Indiquez la date.</p></div>
      <div class="field"><label class="field-label" for="c_motif">Motif</label><input class="input" id="c_motif" value="${escA(v('motif'))}" maxlength="1000" list="c_motifs" autocomplete="off"><datalist id="c_motifs">${[...new Set(before.map(x => x.motif).filter(Boolean))].slice(0, 8).map(m => `<option value="${escA(m)}">`).join('')}</datalist></div>
    </div>
    <table class="dp-form-eyes eyes">
      <thead><tr><th scope="col"><span class="sr-only">Mesure</span></th><th scope="col">OD <span class="muted">œil droit</span></th><th scope="col">OG <span class="muted">œil gauche</span></th></tr></thead>
      <tbody>${_CONSULT_EYE.map(([k, label]) => `<tr><th scope="row">${label}</th>${input(k, label, 'od')}${input(k, label, 'og')}</tr>`).join('')}</tbody>
    </table>
    <div class="dp-form-help">${last ? `<span class="muted">« avant » : dernière valeur connue${last ? `, visite précédente le ${dpDate(last.date)}` : ''}.</span>` : ''}${refr ? '<button type="button" class="btn btn-sm" id="cCopyRefr">Reprendre la dernière réfraction</button>' : ''}</div>
    <div class="field"><label class="field-label" for="c_segment_ant">Segment antérieur</label><input class="input" id="c_segment_ant" value="${escA(v('segment_ant'))}" maxlength="2000"></div>
    <div class="field-grid">${area('diagnostic', 'Diagnostic', 2, 2000)}${area('traitement', 'Traitement', 2, 2000)}</div>
    ${area('notes', 'Notes', 3, 3000)}
    ${_dlgFooter('modalConsultation', 'cSave', h ? 'Enregistrer les modifications' : 'Enregistrer la consultation')}`;
  const box = document.getElementById('modalConsultationContent');
  const checkIop = i => { const high = parseIOP(i.value) > TONUS_ELEVE; i.closest('td').querySelector('.dp-warn').hidden = !high; i.classList.toggle('is-high', high); };
  ['od', 'og'].forEach(e => { const i = document.getElementById(`c_tension_${e}`); i.oninput = () => checkIop(i); checkIop(i); });
  // Entrée passe au champ suivant : OD, OG, puis la ligne du dessous.
  box.querySelector('.dp-form-eyes').onkeydown = e => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const all = [...box.querySelectorAll('.dp-form-eyes input'), document.getElementById('c_segment_ant')];
    all[all.indexOf(e.target) + 1]?.focus();
  };
  const copy = document.getElementById('cCopyRefr');
  if (copy) copy.onclick = () => { ['od', 'og'].forEach(e => ['sph', 'cyl', 'axe'].forEach(k => { const o = prev(_consultKey(k, e)); if (o) document.getElementById(`c_${_consultKey(k, e)}`).value = o.value; })); document.getElementById('modalConsultation').dataset.dirty = '1'; toast('Réfraction reprise. Vérifiez les valeurs.', 'info'); };
  const save = document.getElementById('cSave');
  save.onclick = () => _dpBusy(save, () => _saveConsult(pid, h));
  openModal('modalConsultation');
  if (!h && matchMedia('(pointer: fine)').matches) document.getElementById('c_motif').focus();
}

async function _saveConsult(pid, h) {
  const val = k => document.getElementById(`c_${k}`).value.trim(), body = {};
  ['date', 'motif', 'segment_ant', 'diagnostic', 'traitement', 'notes', ..._CONSULT_EYE.flatMap(([k]) => ['od', 'og'].map(e => _consultKey(k, e)))].forEach(k => { body[k] = val(k); });
  const df = document.getElementById('c_date').closest('.field');
  df.classList.toggle('has-error', !body.date);
  if (!body.date) { document.getElementById('c_date').focus(); return; }
  if (!Object.entries(body).some(([k, x]) => k !== 'date' && x)) { toast('La consultation est vide. Saisissez au moins une information.', 'warning'); return; }
  const res = await api(`/api/patients/${pid}/historique${h ? `/${h.id}` : ''}`, h ? 'PUT' : 'POST', body);
  if (!res.ok) { toast(res.error || "La consultation n'a pas pu être enregistrée", 'error'); return; }
  closeModal('modalConsultation');
  toast(h ? 'Consultation modifiée' : 'Consultation enregistrée');
  _dp.visit = h ? h.id : res.id;
  _dp.open.add(_dp.visit);
  _dpReload();
}

async function deleteConsultation(pid, hid) {
  const h = _dp.patient.historique.find(x => x.id === hid);
  if (!await confirmDialog({ title: 'Supprimer cette consultation ?', body: `${h?.motif || 'Consultation'}, ${dpDate(h?.date)}.\nSes mesures disparaîtront aussi des courbes.`, confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${pid}/historique/${hid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "La consultation n'a pas pu être supprimée", 'error'); return; }
  _dpReload();
  showUndoToast('Consultation supprimée', async () => {
    const r = await api(`/api/patients/${pid}/historique/${hid}/restore`, 'POST');
    if (!r.ok) { toast(r.error || "La consultation n'a pas pu être rétablie", 'error'); return; }
    if (_dp.pid === pid) { _dp.visit = hid; _dpReload(); }
  });
}

// ─── ORDONNANCES ──────────────────────────────────────────────────────────────
const _ORDO_TYPES = { medicaments: ['Médicaments', 'pill'], lunettes: ['Lunettes', 'glasses'], bilan: ['Examens', 'activity'] };
/** Contenu d'une ordonnance, pour la page et pour l'impression. */
function _ordoBody(o) {
  const c = o.contenu || {};
  if (o.type === 'lunettes') {
    const add = e => c[`${e}_add`] || c.addition, eye = e => `<tr><th scope="row">${e.toUpperCase()}</th>${[c[`${e}_sph`], c[`${e}_cyl`], c[`${e}_axe`] ? `${c[`${e}_axe`]}°` : '', add(e)].map(x => `<td>${x ? escH(dpNum(x)) : '–'}</td>`).join('')}</tr>`;
    return `<table class="table table-plain eyes dp-glasses"><thead><tr><th scope="col"><span class="sr-only">Œil</span></th><th scope="col">Sphère</th><th scope="col">Cylindre</th><th scope="col">Axe</th><th scope="col">Addition</th></tr></thead><tbody>${eye('od')}${eye('og')}</tbody></table>${c.type_verre ? `<p>Verres ${escH(c.type_verre)}</p>` : ''}`;
  }
  if (o.type === 'bilan') return `<ul class="dp-lines-list">${(c.examens || []).map(x => `<li>${escH(x)}</li>`).join('')}</ul>`;
  return `<ol class="dp-meds">${(c.medicaments || []).map(m => `<li><strong>${escH(m.nom)}</strong><span>${[m.posologie, m.duree && `pendant ${String(m.duree).replace(/^pendant\s+/i, '')}`].filter(Boolean).map(escH).join(', ')}</span></li>`).join('')}</ol>`;
}
function _dpOrdoTab() {
  const list = [..._dp.patient.ordonnances].sort((a, b) => b.date.localeCompare(a.date));
  if (!list.length) return _dpEmpty('Aucune ordonnance', 'Médicaments, lunettes ou examens. Les ordonnances créées ici restent dans le dossier et peuvent être imprimées.', 'addOrdo', 'Créer une ordonnance');
  return `<div class="section-head"><h2 class="section-title">Ordonnances</h2><button type="button" class="btn" data-do="addOrdo">${icon('plus', 15)}Nouvelle ordonnance</button></div>
  <div class="dp-ordos">${list.map(o => `
    <article class="dp-ordo">
      <div class="dp-ordo-side"><h3 class="section-title">${(_ORDO_TYPES[o.type] || [escH(o.type)])[0]}</h3><p class="muted"><span>${dpDate(o.date)}</span> <span>${escH(dpDoctor(o.medecin))}</span></p></div>
      <div class="dp-ordo-main">${_ordoBody(o)}${o.notes ? `<p class="dp-tight">${escH(o.notes)}</p>` : ''}</div>
      <div class="dp-ordo-act"><button type="button" class="btn btn-sm" data-do="printOrdo" data-id="${escA(o.id)}">${icon('print', 14)}Imprimer</button><button type="button" class="btn btn-sm" data-do="pdfOrdo" data-id="${escA(o.id)}">${icon('download', 14)}PDF</button>${_dpMenu([_dpItem('copy', 'Renouveler', 'renewOrdo', o.id), '<hr>', _dpItem('trash', 'Supprimer', 'deleteOrdo', o.id, 'danger')], `Actions, ordonnance du ${dpDate(o.date)}`)}</div>
    </article>`).join('')}</div>`;
}

/** from : identifiant d'une ordonnance à renouveler (facultatif). */
function openAddOrdonnance(pid, from) {
  const src = from && _dp.patient.ordonnances.find(o => o.id === from), type = src?.type || 'medicaments', al = _dp.patient.allergies || [];
  document.getElementById('modalOrdonnanceTitle').textContent = src ? "Renouveler l'ordonnance" : 'Nouvelle ordonnance';
  document.getElementById('modalOrdonnanceContent').innerHTML = `
    <p class="dp-who"><strong>${escH(dpName())}</strong></p>
    ${al.length ? `<div class="notice notice-alert">${icon('alert')}<div><strong>Allergie : ${al.map(escH).join(', ')}</strong></div></div>` : ''}
    <div class="field"><div class="seg" role="group" aria-label="Type d'ordonnance" id="oType">${Object.entries(_ORDO_TYPES).map(([k, [l]]) => `<button type="button" data-t="${k}" aria-pressed="${k === type}">${l}</button>`).join('')}</div></div>
    <div id="ordoFormBody"></div>
    <div class="field"><label class="field-label" for="oNotes">Remarque <span class="muted">(facultatif, imprimée sur l'ordonnance)</span></label><input class="input" id="oNotes" value="${escA(src?.notes || '')}"></div>
    ${_dlgFooter('modalOrdonnance', 'oSave', "Créer l'ordonnance")}`;
  const seg = document.getElementById('oType');
  seg.onclick = e => { const b = e.target.closest('button'); if (!b) return; [...seg.children].forEach(x => x.setAttribute('aria-pressed', x === b)); _ordoForm(b.dataset.t, null); };
  _ordoForm(type, src?.contenu);
  const save = document.getElementById('oSave');
  save.onclick = () => _dpBusy(save, () => submitOrdonnance(pid));
  openModal('modalOrdonnance');
  if (matchMedia('(pointer: fine)').matches) document.querySelector('#ordoFormBody input')?.focus();
}

function _ordoForm(type, c) {
  const box = document.getElementById('ordoFormBody');
  if (type === 'lunettes') {
    const last = [..._dp.visits].reverse().find(v => v.refraction_od_sph || v.refraction_og_sph);
    const cell = (e, k, l) => `<td><input class="input" id="l_${e}_${k}" aria-label="${l} ${e.toUpperCase()}" inputmode="decimal" autocomplete="off" value="${escA(c?.[`${e}_${k}`] || (k === 'add' && c?.addition) || '')}"></td>`;
    box.innerHTML = `
      <table class="dp-form-eyes eyes"><thead><tr><th scope="col"><span class="sr-only">Mesure</span></th><th scope="col">OD <span class="muted">œil droit</span></th><th scope="col">OG <span class="muted">œil gauche</span></th></tr></thead>
        <tbody>${[['sph', 'Sphère'], ['cyl', 'Cylindre'], ['axe', 'Axe'], ['add', 'Addition']].map(([k, l]) => `<tr><th scope="row">${l}</th>${cell('od', k, l)}${cell('og', k, l)}</tr>`).join('')}</tbody></table>
      <div class="dp-form-help">${last ? `<button type="button" class="btn btn-sm" id="lCopy">Reprendre la réfraction du ${dpDate(last.date)}</button>` : ''}</div>
      <div class="field dp-date"><label class="field-label" for="lTypeVerre">Verres</label><select class="input" id="lTypeVerre">${['unifocaux', 'progressifs', 'bifocaux'].map(x => `<option value="${x}"${x === c?.type_verre ? ' selected' : ''}>${x.replace(/^./, m => m.toUpperCase())}</option>`).join('')}</select></div>`;
    if (last) document.getElementById('lCopy').onclick = () => { ['od', 'og'].forEach(e => ['sph', 'cyl', 'axe'].forEach(k => { document.getElementById(`l_${e}_${k}`).value = last[`refraction_${e}_${k}`] || ''; })); document.getElementById('modalOrdonnance').dataset.dirty = '1'; };
    return;
  }
  const med = type !== 'bilan', items = med ? c?.medicaments : c?.examens?.map(nom => ({ nom }));
  let first = true;   // les exemples seulement sur la première ligne
  const f = (cls, label, ph, v) => `<div class="field ${cls}"><label class="field-label">${label}<input class="input" autocomplete="off"${first ? ` placeholder="Ex. : ${escA(ph)}"` : ''} value="${escA(v || '')}"></label></div>`;
  const row = (m = {}) => `<div class="dp-o-row${med ? '' : ' is-one'}">${med ? f('o-nom', 'Médicament', 'Timolol 0,5 %', m.nom) + f('o-pos', 'Posologie', '1 goutte matin et soir', m.posologie) + f('o-dur', 'Durée', '3 mois', m.duree) : f('o-nom', 'Examen', 'OCT maculaire des deux yeux', m.nom)}<button type="button" class="icon-btn" aria-label="Retirer la ligne" title="Retirer la ligne">${icon('x', 15)}</button></div>`;
  box.innerHTML = `<div id="oRows">${(items?.length ? items : [{}]).map(m => { const h = row(m); first = false; return h; }).join('')}</div><div class="dp-form-help"><button type="button" class="btn btn-sm" id="oAdd">${icon('plus', 14)}${med ? 'Ajouter un médicament' : 'Ajouter un examen'}</button></div>`;
  const rows = document.getElementById('oRows');
  const add = () => { rows.insertAdjacentHTML('beforeend', row()); rows.lastElementChild.querySelector('input').focus(); };
  document.getElementById('oAdd').onclick = add;
  rows.onclick = e => { const b = e.target.closest('.icon-btn'); if (!b) return; if (rows.children.length > 1) b.parentElement.remove(); else b.parentElement.querySelectorAll('input').forEach(i => { i.value = ''; }); };
  rows.onkeydown = e => { // Entrée : champ suivant, puis nouvelle ligne
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const all = [...rows.querySelectorAll('input')], next = all[all.indexOf(e.target) + 1];
    if (next) next.focus(); else if (e.target.closest('.dp-o-row').querySelector('input').value.trim()) add();
  };
}

async function submitOrdonnance(pid) {
  const type = document.querySelector('#oType [aria-pressed=true]').dataset.t;
  let contenu = {}, empty;
  if (type === 'lunettes') {
    ['od', 'og'].forEach(e => ['sph', 'cyl', 'axe', 'add'].forEach(k => { contenu[`${e}_${k}`] = document.getElementById(`l_${e}_${k}`).value.trim(); }));
    empty = !Object.values(contenu).some(Boolean);
    contenu.type_verre = document.getElementById('lTypeVerre').value;
  } else {
    const val = (r, c) => r.querySelector(`.${c} input`)?.value.trim() || '';
    const rows = [...document.querySelectorAll('#oRows .dp-o-row')].filter(r => val(r, 'o-nom'));
    const lost = [...document.querySelectorAll('#oRows .dp-o-row')].find(r => !val(r, 'o-nom') && (val(r, 'o-pos') || val(r, 'o-dur')));
    if (lost) { toast('Une ligne a une posologie sans nom de médicament', 'warning'); lost.querySelector('input').focus(); return; }
    contenu = type === 'bilan' ? { examens: rows.map(r => val(r, 'o-nom')) } : { medicaments: rows.map(r => ({ nom: val(r, 'o-nom'), posologie: val(r, 'o-pos'), duree: val(r, 'o-dur') })) };
    empty = !rows.length;
  }
  if (empty) { toast("L'ordonnance est vide", 'warning'); document.querySelector('#ordoFormBody input').focus(); return; }
  const res = await api(`/api/patients/${pid}/ordonnances`, 'POST', { type, contenu, notes: document.getElementById('oNotes').value.trim(), date: todayISO() });
  if (!res.ok) { toast(res.error || "L'ordonnance n'a pas pu être créée", 'error'); return; }
  closeModal('modalOrdonnance');
  await _dpReload();
  toast('Ordonnance créée', 'success', { duration: 8000, action: { label: 'Imprimer', onClick: () => printOrdonnance(res.id) } });
}

async function deleteOrdonnance(pid, oid) {
  const o = _dp.patient.ordonnances.find(x => x.id === oid);
  if (!await confirmDialog({ title: 'Supprimer cette ordonnance ?', body: `${(_ORDO_TYPES[o?.type] || ['Ordonnance'])[0]}, ${dpDate(o?.date)}.`, confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${pid}/ordonnances/${oid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "L'ordonnance n'a pas pu être supprimée", 'error'); return; }
  toast('Ordonnance supprimée');
  _dpReload();
}

// ─── INJECTIONS (IVT) ─────────────────────────────────────────────────────────
function _dpIvtTab() {
  const list = [..._dp.ivt].sort((a, b) => b.date.localeCompare(a.date) || b.numero - a.numero);
  if (!list.length) return _dpEmpty('Aucune injection', 'Les injections intravitréennes sont numérotées pour chaque œil et marquées sur les courbes.', 'addIvt', 'Ajouter une injection');
  const of = e => list.filter(i => i.oeil === e), gap = i => { const before = of(i.oeil).find(x => x.numero === i.numero - 1); return before ? dpDays(before.date, i.date) : null; };
  const sum = e => { const l = of(e), d = l.length && dpDays(l[0].date, todayISO()); return `<dl class="dp-ivt-eye"><dt>Injections ${e}</dt><dd>${l.length}</dd><dd class="dp-ivt-last">${l.length ? `Dernière le ${dpDate(l[0].date)}, ${d === 0 ? "aujourd'hui" : d < 0 ? `prévue dans ${dpPlural(-d, 'jour')}` : `il y a ${dpPlural(d, 'jour')}`}` : 'Aucune sur cet œil'}</dd></dl>`; };
  return `
  <div class="section-head"><h2 class="section-title">Injections intravitréennes</h2><button type="button" class="btn" data-do="addIvt">${icon('plus', 15)}Ajouter une injection</button></div>
  <div class="dp-ivt-sum eyes">${sum('OD')}${sum('OG')}</div>
  <div class="table-wrap"><table class="table table-stack dp-ivt-table"><thead><tr><th scope="col">Date</th><th scope="col">Œil</th><th scope="col">Numéro</th><th scope="col">Médicament</th><th scope="col">Intervalle</th><th scope="col">Médecin</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${list.map(i => `<tr><td class="num" data-label="Date">${dpDate(i.date)}</td><td data-label="Œil"><strong>${escH(i.oeil)}</strong></td><td class="num" data-label="Numéro">${i.numero}</td>
      <td data-label="Médicament"><div class="cell-title">${escH(i.medicament)} ${escH(dpDose(i.dose))}</div>${i.notes ? `<div class="cell-sub">${escH(i.notes)}</div>` : ''}</td>
      <td class="num" data-label="Intervalle">${gap(i) === null ? '<span class="muted">Première</span>' : dpPlural(gap(i), 'jour')}</td><td data-label="Médecin">${escH(dpDoctor(i.medecin)) || dpNone}</td>
      <td class="cell-actions"><button type="button" class="btn btn-quiet btn-icon btn-sm" data-do="deleteIvt" data-id="${escA(i.id)}" aria-label="Supprimer l'injection ${escA(i.oeil)} n° ${i.numero}" title="Supprimer">${icon('trash', 14)}</button></td></tr>`).join('')}</tbody></table></div>`;
}

const _IVT_DOSES = { Ranibizumab: '0,5 mg', Aflibercept: '2 mg', Bevacizumab: '1,25 mg', Faricimab: '6 mg', Brolucizumab: '6 mg' };
function openAddIVT(pid) {
  const last = [..._dp.ivt].sort((a, b) => b.date.localeCompare(a.date))[0], known = !last || _IVT_DOSES[last.medicament], med = last ? (known ? last.medicament : 'Autre') : 'Ranibizumab';
  showModal('Ajouter une injection', `
    ${last ? `<p class="muted dp-who" tabindex="-1" autofocus>Dernière injection : ${escH(last.oeil)} n° ${last.numero}, ${escH(last.medicament)}, le ${dpDate(last.date)}.</p>` : ''}
    <fieldset class="field dp-eye-field"><legend class="field-label">Œil</legend><div class="seg eyes">${DP_EYES.map(e => `<label class="dp-radio"><input type="radio" name="ivtEye" value="${e}"><span>${e}, ${DP_EYE_NAMES[e]}</span></label>`).join('')}</div><p class="field-error">${icon('alert', 14)}Indiquez l'œil.</p></fieldset>
    <div class="field-grid">
      <div class="field"><label class="field-label" for="ivt-med">Médicament</label><select id="ivt-med" class="input">${[...Object.keys(_IVT_DOSES), 'Autre'].map(m => `<option${m === med ? ' selected' : ''}>${m}</option>`).join('')}</select></div>
      <div class="field"><label class="field-label" for="ivt-dose">Dose</label><input id="ivt-dose" class="input" value="${escA(last ? dpDose(last.dose) : '0,5 mg')}"></div>
      <div class="field field-wide" id="ivt-other"${known ? ' hidden' : ''}><label class="field-label" for="ivt-med-autre">Nom du médicament</label><input id="ivt-med-autre" class="input" maxlength="120" value="${known ? '' : escA(last.medicament)}"><p class="field-error">${icon('alert', 14)}Indiquez le médicament.</p></div>
      <div class="field"><label class="field-label" for="ivt-date">Date</label><input type="date" id="ivt-date" class="input" value="${todayISO()}"><p class="field-error">${icon('alert', 14)}Indiquez la date.</p></div>
      <div class="field field-wide"><label class="field-label" for="ivt-notes">Notes <span class="muted">(facultatif)</span></label><input id="ivt-notes" class="input" maxlength="1000"></div>
    </div>`, async () => {
    const $ = id => document.getElementById(id), eye = document.querySelector('[name=ivtEye]:checked')?.value, other = $('ivt-med').value === 'Autre', name = other ? $('ivt-med-autre').value.trim() : $('ivt-med').value;
    document.querySelector('#modalDynBody .dp-eye-field').classList.toggle('has-error', !eye);
    $('ivt-other').classList.toggle('has-error', other && !name);
    $('ivt-date').closest('.field').classList.toggle('has-error', !$('ivt-date').value);
    if (!eye || !name || !$('ivt-date').value) { document.querySelector('#modalDynBody .has-error input')?.focus(); return; }
    const res = await api(`/api/patients/${pid}/ivt`, 'POST', { oeil: eye, medicament: name, dose: $('ivt-dose').value.trim(), date: $('ivt-date').value, notes: $('ivt-notes').value.trim() });
    if (!res.ok) { toast(res.error || "L'injection n'a pas pu être ajoutée", 'error'); return; }
    closeModal();
    toast(`Injection ${eye} n° ${res.numero} ajoutée`);
    _dpReload();
  });
  document.getElementById('ivt-med').onchange = e => {
    const other = e.target.value === 'Autre';
    document.getElementById('ivt-other').hidden = !other;
    document.getElementById('ivt-dose').value = _IVT_DOSES[e.target.value] || '';
    if (other) document.getElementById('ivt-med-autre').focus();
  };
}

async function deleteIVT(pid, iid) {
  const i = _dp.ivt.find(x => x.id === iid);
  if (!await confirmDialog({ title: 'Supprimer cette injection ?', body: `${i.oeil} n° ${i.numero}, ${i.medicament}, ${dpDate(i.date)}.\nLes injections suivantes de cet œil seront renumérotées.`, confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${pid}/ivt/${iid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "L'injection n'a pas pu être supprimée", 'error'); return; }
  _dpReload();
  showUndoToast('Injection supprimée', async () => { const r = await api(`/api/patients/${pid}/ivt/${iid}/restore`, 'POST'); if (!r.ok) toast(r.error || "L'injection n'a pas pu être rétablie", 'error'); _dpReload(); });
}

// ─── IMPRESSION ───────────────────────────────────────────────────────────────
// Une feuille A4 sobre, commune à l'ordonnance et au résumé.
const _PRINT_CSS = `@page{size:A4;margin:18mm}*{box-sizing:border-box}body{max-width:174mm;margin:0 auto;padding:24px 0;color:#000;background:#fff;font:11pt/1.5 Geist,Helvetica,Arial,sans-serif;font-variant-numeric:tabular-nums}
header{display:flex;justify-content:space-between;gap:24px;padding-bottom:10px;border-bottom:1px solid #000}header p,h1,h2,p{margin:0}h1{margin:22px 0 4px;font-size:16pt;font-weight:600}h2{margin:18px 0 6px;font-size:11.5pt;font-weight:600}.end{text-align:right}.who{margin-bottom:20px}
table{width:100%;margin:6px 0;border-collapse:collapse}th,td{padding:5px 8px;border-bottom:1px solid #bbb;text-align:left;vertical-align:top}th{font-weight:600}ol,ul{margin:0;padding-left:20px}li{margin-bottom:10px}li strong,li span{display:block}
.visit{break-inside:avoid;margin-top:12px}.sign{margin-top:40px;margin-left:auto;width:70mm;height:32mm;padding:6px 8px;border:1px solid #888;break-inside:avoid;font-size:9.5pt}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}footer{margin-top:28px;padding-top:6px;border-top:1px solid #bbb;font-size:9pt;color:#444}`;
const _printSign = doctor => `<div class="sign">Signature et cachet${doctor ? `<br>${escH(dpDoctor(doctor))}` : ''}</div>`;
/** Nom complet du médecin enregistré sous son seul nom de famille, s'il n'y en a qu'un. */
function dpDoctorFull(name) {
  const same = (MEDECINS || []).filter(m => dpDoctor(m.nom) === dpDoctor(name));
  return same.length === 1 ? dpDoctor(`${same[0].prenom || ''} ${same[0].nom}`) : dpDoctor(name);
}
/** doctor : qui signe. Pour une ordonnance, celui qui l'a faite, pas celui qui l'imprime. */
function _printDoc(title, body, { date, doctor = dpDoctor(`${USER.prenom || ''} ${USER.nom || ''}`) } = {}) {
  const p = window._currentPatient, age = _ptAge(p.ddn), w = window.open('', '_blank', 'width=820,height=1050');
  if (!w) { toast("Le navigateur a bloqué la fenêtre d'impression. Autorisez les fenêtres pour ce site.", 'error'); return; }
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escH(title)}, ${escH(dpName(p))}</title><style>${_PRINT_CSS}</style></head><body>
    <header><p><strong>${escH(USER.organisation || "Cabinet d'ophtalmologie")}</strong><br>${escH(doctor)}</p><p class="end">Le ${dpDate(date || todayISO())}</p></header>
    <h1>${escH(title)}</h1><p class="who">${escH(dpName(p))}${age !== null ? `, ${age} ans` : ''}${p.ddn ? `, ${dpBorn(p)}` : ''}</p>${body}</body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 350);
}

function printOrdonnance(oid) {
  const o = window._currentPatient.ordonnances.find(x => x.id === oid);
  if (!o) { toast('Ordonnance introuvable', 'error'); return; }
  const title = { lunettes: 'Ordonnance de lunettes', bilan: "Ordonnance d'examens" }[o.type] || 'Ordonnance';
  _printDoc(title, `${_ordoBody(o)}${o.notes ? `<h2>Remarque</h2><p>${escH(o.notes)}</p>` : ''}${_printSign(dpDoctorFull(o.medecin))}<footer>Référence ${escH(o.id)}</footer>`, { date: o.date, doctor: dpDoctorFull(o.medecin) });
}

function printPatientSummary() {
  const p = _dp.patient, list = v => (v || []).filter(Boolean).map(escH).join(', '), visits = [..._dp.visits].reverse();
  const next = dpNextRdv();
  const line = (l, a, b) => (a || b ? `<tr><td>${l}</td><td>${a || '–'}</td><td>${b || '–'}</td></tr>` : '');
  const f = (v, k) => ['od', 'og'].map(e => v[`${k}_${e}`]).map(x => (!x ? '' : k !== 'tension' ? escH(dpNum(x)) : parseIOP(x) > TONUS_ELEVE ? `<strong>${escH(dpNum(x))} mmHg, élevé</strong>` : `${escH(dpNum(x))} mmHg`));
  _printDoc('Résumé du dossier', `
    <table>${[['Dossier', escH(p.id)], ['Téléphone', escH(p.telephone)], ['E-mail', escH(p.email)], ['Antécédents', list(p.antecedents) || 'Aucun renseigné'], ['Allergies', `<strong>${list(p.allergies) || 'Aucune renseignée'}</strong>`],
      p.date_chirurgie && ['Opération', `${escH(p.type_chirurgie || 'Opération')}, le ${dpDate(p.date_chirurgie)}`], next && ['Prochain rendez-vous', `${dpDate(next.date)} à ${escH(next.heure)}, ${escH(_normRdvType(next.type))}`]].filter(r => r && r[1]).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
    <h2>Consultations</h2>${visits.map((v, i) => (i < 3 ? `<div class="visit"><strong>${dpDate(v.date)}, ${escH(v.motif || 'Consultation')}</strong><table><tr><th></th><th>OD</th><th>OG</th></tr>${line('Acuité', ...f(v, 'acuite'))}${line('Tonus', ...f(v, 'tension'))}${line('Réfraction', ...DP_EYES.map(e => escH(dpRefraction(v, e))))}</table>${[['Diagnostic', v.diagnostic], ['Traitement', v.traitement], ['Segment antérieur', v.segment_ant], ['Notes', v.notes]].filter(x => x[1]).map(([k, x]) => `<p>${k} : ${escH(x)}</p>`).join('')}</div>` : `<p>${dpDate(v.date)}, ${escH([v.motif, v.diagnostic, v.traitement].filter(Boolean).join(', '))}</p>`)).join('') || '<p>Aucune consultation.</p>'}
    ${_dp.ivt.length ? `<h2>Injections : ${DP_EYES.map(e => `${e} ${_dp.ivt.filter(i => i.oeil === e).length}`).join(', ')}</h2><table><tr><th>Date</th><th>Œil</th><th>Numéro</th><th>Médicament</th></tr>${_dp.ivt.slice(0, 12).map(i => `<tr><td>${dpDate(i.date)}</td><td>${escH(i.oeil)}</td><td>${i.numero}</td><td>${escH(i.medicament)} ${escH(dpDose(i.dose))}</td></tr>`).join('')}</table>${_dp.ivt.length > 12 ? `<p>Et ${_dp.ivt.length - 12} autres.</p>` : ''}` : ''}
    ${p.ordonnances.length ? `<h2>Dernières ordonnances</h2>${p.ordonnances.slice(0, 3).map(o => `<p>${dpDate(o.date)}, ${(_ORDO_TYPES[o.type] || [escH(o.type)])[0].toLowerCase()}</p>`).join('')}` : ''}`);
}
