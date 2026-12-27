// ─── RENDEZ-VOUS : NOUVEAU, MODIFIER ──────────────────────────────────────────
const RDV_MOTIFS = ['Consultation', 'Première consultation', 'Contrôle', 'Suivi glaucome', 'Contrôle du tonus', 'IVT anti-VEGF', 'OCT de contrôle', 'Champ visuel', 'Fond d\'œil', 'Bilan rétine', 'Bilan orthoptique', 'Laser', 'Pré-opératoire', 'Chirurgie de la cataracte', 'Contrôle post-opératoire', 'Adaptation lentilles', 'Urgence'];

function openAddRdv(pid) { openRdvForm({ pid }); }

/**
 * openRdvForm({ rdv }) modifie, openRdvForm({ pid, date, heure }) crée.
 * Le patient se choisit par son nom ; le dialogue prévient si l'heure est déjà prise.
 */
async function openRdvForm({ rdv = null, pid = '', date = '', heure = '' } = {}) {
  if (document.getElementById('modalDynamic')?.classList.contains('open')) closeModal();
  if (!window._sidebarPatients) await loadPatientsSidebar();
  if (!window._frameRdvs) await refreshFrame();
  const r = rdv || {}, p = !rdv && pid ? (window._sidebarPatients || []).find(x => x.id === pid) || (window._currentPatient?.id === pid ? window._currentPatient : null) : null;
  const statuts = Object.entries(RDV_STATUTS).filter(([k]) => k !== 'en_attente' || r.statut === 'en_attente');
  document.getElementById('modalRdvTitle').textContent = rdv ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous';
  document.getElementById('modalRdvContent').innerHTML = `
    <form id="rdvForm" novalidate>
      <input type="hidden" id="rdvId" value="${escA(r.id)}">
      <input type="hidden" id="rdvPid" value="${escA(rdv ? r.patient_id : pid)}">
      <div class="field" id="rdvPatField">
        ${rdv || p ? `<span class="field-label">Patient</span><p class="rdv-patient">${escH(rdv ? _rdvName(r) : _ptName(p))}</p>`
          : `<label class="field-label" for="rdvPatSearch">Patient</label>
             <div class="combo"><input class="input" id="rdvPatSearch" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="rdvPatList" aria-autocomplete="list" placeholder="Nom ou numéro de dossier"><div class="combo-list" id="rdvPatList" role="listbox" aria-label="Patients" hidden></div></div>
             <p class="field-error">${icon('alert', 14)}Choisissez un patient dans la liste.</p>`}
      </div>
      <div class="field" id="rdvTypeField"><label class="field-label" for="rdvType">Motif</label><input class="input" id="rdvType" list="rdvMotifs" autocomplete="off" value="${escA(rdv ? r.type : 'Consultation')}"><datalist id="rdvMotifs">${RDV_MOTIFS.map(m => `<option value="${escA(m)}">`).join('')}</datalist><p class="field-error">${icon('alert', 14)}Indiquez un motif.</p></div>
      <div class="field-grid">
        <div class="field" id="rdvDateField"><label class="field-label" for="rdvDate">Date</label><input type="date" class="input" id="rdvDate" value="${escA(rdv ? r.date : date || todayISO())}"><p class="field-error">${icon('alert', 14)}Choisissez une date.</p></div>
        <div class="field" id="rdvHeureField"><label class="field-label" for="rdvHeure">Heure</label><input type="time" class="input" id="rdvHeure" value="${escA(rdv ? r.heure : heure || _firstFree(date || todayISO()))}"><p class="field-error">${icon('alert', 14)}Choisissez une heure.</p></div>
      </div>
      <div id="rdvConflict" aria-live="polite"></div>
      <div class="field-grid">
        <div class="field"><label class="field-label" for="rdvMedecin">Médecin</label><input class="input" id="rdvMedecin" value="${escA(rdv ? r.medecin : USER.nom)}"></div>
        <div class="field"><label class="field-label" for="rdvStatut">Statut</label><select class="input" id="rdvStatut">${statuts.map(([v, l]) => `<option value="${v}"${v === (r.statut || 'programmé') ? ' selected' : ''}>${l}</option>`).join('')}</select>${rdv ? '' : '<p class="field-hint">« Confirmé » prévient le patient par e-mail quand l’envoi est activé.</p>'}</div>
      </div>
      <div class="field"><label class="field-label" for="rdvNotes">Note <span class="muted">(facultatif)</span></label><textarea class="input" id="rdvNotes" rows="2">${escA(r.notes)}</textarea></div>
      <label class="check"><input type="checkbox" id="rdvUrgent"${r.urgent ? ' checked' : ''}><span>Rendez-vous urgent</span></label>
      <div class="modal-footer">
        <button type="button" class="btn" onclick="requestCloseModal('modalRdv')">Annuler</button>
        <button type="submit" class="btn btn-primary" id="rdvSubmit">${rdv ? 'Enregistrer' : 'Créer le rendez-vous'}</button>
      </div>
    </form>`;
  const form = document.getElementById('rdvForm');
  form.onsubmit = e => { e.preventDefault(); submitRdv(); };
  ['rdvDate', 'rdvHeure'].forEach(id => { document.getElementById(id).oninput = _rdvCheckSlot; });
  if (document.getElementById('rdvPatSearch')) _combo('rdvPatSearch', 'rdvPatList',
    q => matchPatients(window._sidebarPatients || [], q).slice(0, 8).map(x => ({ id: x.id, label: _ptName(x), sub: x.ddn ? fmtDate(x.ddn) : x.id })),
    it => { document.getElementById('rdvPid').value = it ? it.id : ''; document.getElementById('rdvPatField').classList.remove('has-error'); });
  openModal('modalRdv');
  _rdvCheckSlot();
}

/** Champ de recherche avec liste : flèches, Entrée, Échap. source(q) → [{id, label, sub}]. */
function _combo(inputId, listId, source, onPick) {
  const input = document.getElementById(inputId), list = document.getElementById(listId);
  let items = [], at = -1;
  const show = open => { list.hidden = !open; input.setAttribute('aria-expanded', open); if (!open) input.removeAttribute('aria-activedescendant'); };
  const mark = i => { at = i; [...list.children].forEach((o, k) => o.setAttribute?.('aria-selected', k === i)); if (items[i]) { input.setAttribute('aria-activedescendant', `${listId}-${i}`); list.children[i].scrollIntoView({ block: 'nearest' }); } };
  const pick = i => { if (!items[i]) return; input.value = items[i].label; onPick(items[i]); show(false); };
  const draw = () => {
    items = source(input.value.trim());
    list.innerHTML = items.map((it, i) => `<div class="combo-item" role="option" id="${listId}-${i}" data-i="${i}"><span>${escH(it.label)}</span><span class="muted">${escH(it.sub)}</span></div>`).join('') || '<div class="combo-none">Aucun patient trouvé</div>';
    show(true); mark(items.length ? 0 : -1);
  };
  input.addEventListener('input', () => { onPick(null); draw(); });
  input.addEventListener('click', () => { if (list.hidden) draw(); });
  input.addEventListener('blur', () => setTimeout(() => show(false), 120));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) draw(); else if (items.length) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); }
    else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); pick(at); }
    else if (e.key === 'Tab' && !list.hidden && input.value) pick(at);
  });
  // Échap ferme d'abord la liste, pas le dialogue.
  window.addEventListener('keydown', function esc(e) { if (!input.isConnected) { window.removeEventListener('keydown', esc, true); return; } if (e.key === 'Escape' && !list.hidden) { e.stopImmediatePropagation(); e.preventDefault(); show(false); } }, true);
  list.addEventListener('mousedown', e => { const o = e.target.closest('[data-i]'); if (o) { e.preventDefault(); pick(+o.dataset.i); } });
}

/** Rendez-vous déjà pris à moins de `gap` minutes (sans compter `except`). La base ne connaît pas la durée d'un rendez-vous. */
function rdvsAround(date, heure, except, gap = 10) {
  const m = _toMin(heure);
  return m === null ? [] : (window._frameRdvs || []).filter(x => x.date === date && x.id !== except && x.statut !== 'annulé' && x.statut !== 'refusé' && _toMin(x.heure) !== null && Math.abs(_toMin(x.heure) - m) < gap).sort(_byHour);
}
function _nextFree(date, heure, except) {
  for (let m = _toMin(heure) + 5; m <= 20 * 60; m += 5) if (!rdvsAround(date, _toHM(m), except, 15).length) return _toHM(m);
  return null;
}
/** Première heure libre à proposer : à partir de maintenant aujourd'hui, sinon de 09:00. */
function _firstFree(date) {
  const from = date === todayISO() ? Math.min(19 * 60, Math.max(8 * 60, Math.ceil(_nowMin() / 10) * 10)) : 9 * 60;
  return rdvsAround(date, _toHM(from), null, 15).length ? _nextFree(date, _toHM(from)) || _toHM(from) : _toHM(from);
}
/** Prévient sans bloquer : un médecin peut vouloir deux patients à la même heure. */
function _rdvCheckSlot(serverMsg) {
  const box = document.getElementById('rdvConflict');
  if (!box) return;
  const date = document.getElementById('rdvDate').value, heure = document.getElementById('rdvHeure').value, except = document.getElementById('rdvId').value;
  const near = rdvsAround(date, heure, except), msg = typeof serverMsg === 'string' ? serverMsg : '';
  if (!near.length && !msg) { box.innerHTML = ''; return; }
  const free = _nextFree(date, heure, except);
  box.innerHTML = `<div class="notice ${msg ? 'notice-alert' : 'notice-warn'}">${icon('alert')}<div>${msg ? `<strong>${escH(msg)}</strong> Choisissez une autre heure.`
    : `Vous recevez déjà ${near.map(x => `${escH(_rdvName(x))} à ${escH(x.heure)}`).join(' et ')}.`}</div>${free ? `<button type="button" class="btn btn-sm" id="rdvFree">Prendre ${free}</button>` : ''}</div>`;
  if (free) document.getElementById('rdvFree').onclick = () => { const h = document.getElementById('rdvHeure'); h.value = free; h.focus(); _rdvCheckSlot(); };
}

async function submitRdv() {
  const val = id => document.getElementById(id).value.trim(), id = val('rdvId');
  const checks = [['rdvPatField', val('rdvPid'), 'rdvPatSearch'], ['rdvTypeField', val('rdvType'), 'rdvType'], ['rdvDateField', val('rdvDate'), 'rdvDate'], ['rdvHeureField', val('rdvHeure'), 'rdvHeure']];
  checks.forEach(([f, ok]) => document.getElementById(f).classList.toggle('has-error', !ok));
  const bad = checks.find(x => !x[1]);
  if (bad) { document.getElementById(bad[2])?.focus(); return; }
  const btn = document.getElementById('rdvSubmit');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const body = { type: val('rdvType'), date: val('rdvDate'), heure: val('rdvHeure'), medecin: val('rdvMedecin') || USER.nom, statut: val('rdvStatut'), notes: val('rdvNotes'), urgent: document.getElementById('rdvUrgent').checked };
  const res = id ? await api(`/api/rdv/${id}`, 'PUT', body) : await api('/api/rdv', 'POST', { ...body, patient_id: val('rdvPid') });
  btn.removeAttribute('aria-busy');
  if (!res.ok) { if (res.conflict) _rdvCheckSlot(res.error); else toast(res.error || "Le rendez-vous n'a pas pu être enregistré", 'error'); return; }
  closeModal('modalRdv');
  await refreshFrame();
  _rdvReload();
  loadNotifications();
  if (res.date_changed) _showRdvChangedDialog(id, res);
  else toast(id ? 'Rendez-vous modifié' : `Rendez-vous créé, ${fmtDate(body.date)} à ${body.heure}${_mailNote(res.email)}`);
}
/** Recharge l'écran ouvert. Le dossier patient se recharge avec ses données. */
function _rdvReload() { if (currentView === 'patient-profile' && currentPatientId) loadPatient(currentPatientId); else showView(currentView); }

// ─── AJOUTER UN PATIENT ───────────────────────────────────────────────────────
function openAddPatient() {
  const f = (id, label, attrs = '', err = '') => `<div class="field" id="${id}Field"><label class="field-label" for="${id}">${label}</label><input class="input" id="${id}" autocomplete="off" ${attrs}>${err ? `<p class="field-error">${icon('alert', 14)}${err}</p>` : ''}</div>`;
  document.getElementById('modalAddPatientContent').innerHTML = `
    <form id="addPatientForm" novalidate>
      <div class="field-grid">
        ${f('pNom', 'Nom', '', 'Entrez le nom.')}${f('pPrenom', 'Prénom', '', 'Entrez le prénom.')}
        ${f('pDdn', 'Date de naissance', `type="date" max="${todayISO()}"`)}
        <div class="field"><label class="field-label" for="pSexe">Sexe</label><select class="input" id="pSexe"><option value="">Non renseigné</option><option value="M">Masculin</option><option value="F">Féminin</option></select></div>
        ${f('pEmail', 'E-mail', 'type="email"', 'Entrez une adresse e-mail valide.')}${f('pTel', 'Téléphone', 'type="tel"')}
        <div class="field field-wide"><label class="field-label" for="pAnt">Antécédents <span class="muted">(séparés par une virgule)</span></label><input class="input" id="pAnt" autocomplete="off"></div>
        <div class="field field-wide"><label class="field-label" for="pAllerg">Allergies <span class="muted">(séparées par une virgule)</span></label><input class="input" id="pAllerg" autocomplete="off"></div>
        <div class="field field-wide"><label class="field-label" for="pMedecinId">Médecin référent</label><select class="input" id="pMedecinId">${(MEDECINS.length ? MEDECINS : [USER]).map(m => `<option value="${escA(m.id)}"${m.id === USER.id ? ' selected' : ''}>Dr ${escH(`${m.prenom || ''} ${m.nom || ''}`.trim())}</option>`).join('')}</select></div>
      </div>
      <label class="check"><input type="checkbox" id="pSendEmail" checked><span>Envoyer au patient ses identifiants par e-mail</span></label>
      <div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('modalAddPatient')">Annuler</button><button type="submit" class="btn btn-primary" id="addPatientBtn">Ajouter le patient</button></div>
    </form>`;
  document.getElementById('addPatientForm').onsubmit = e => { e.preventDefault(); submitAddPatient(); };
  openModal('modalAddPatient');
}

async function submitAddPatient() {
  const val = id => document.getElementById(id).value.trim(), list = id => val(id).split(',').map(s => s.trim()).filter(Boolean);
  const checks = [['pNom', val('pNom')], ['pPrenom', val('pPrenom')], ['pEmail', /^\S+@\S+\.\S+$/.test(val('pEmail'))]];
  checks.forEach(([id, ok]) => document.getElementById(`${id}Field`).classList.toggle('has-error', !ok));
  const bad = checks.find(x => !x[1]);
  if (bad) { document.getElementById(bad[0]).focus(); return; }
  const btn = document.getElementById('addPatientBtn');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const payload = { nom: val('pNom'), prenom: val('pPrenom'), email: val('pEmail'), ddn: val('pDdn'), sexe: val('pSexe'), telephone: val('pTel'), antecedents: list('pAnt'), allergies: list('pAllerg'), medecin_id: val('pMedecinId') || USER.id, send_email: document.getElementById('pSendEmail').checked };
  const res = await api('/api/patients', 'POST', payload);
  btn.removeAttribute('aria-busy');
  if (!res.ok) { toast(res.error || "Le patient n'a pas pu être ajouté", 'error'); return; }
  closeModal('modalAddPatient');
  loadPatientsSidebar();
  if (res.credentials) _showCredentialsModal(`${payload.prenom} ${payload.nom}`, res.credentials, res.id);
  else toast(`${payload.prenom} ${payload.nom} ajouté à vos patients`);
}

// ─── IMPORTER UNE LISTE ───────────────────────────────────────────────────────
function openImport() {
  document.getElementById('modalImportContent').innerHTML = `
    <p class="field-hint">Choisissez un fichier Excel, CSV ou PDF, ou collez la liste ci-dessous. L'IA range les colonnes : vérifiez le résultat après l'import.</p>
    <div class="field rdv-gap"><label class="field-label" for="importFile">Fichier</label><input class="input" type="file" id="importFile" accept=".csv,.txt,.xlsx,.xls,.pdf" onchange="loadCsvFile(this)"></div>
    <div class="field" id="csvField"><label class="field-label" for="csvContent">Liste des patients</label><textarea class="input" id="csvContent" rows="8" placeholder="nom,prenom,ddn,telephone&#10;Dupont,Marie,1975-03-15,06 12 34 56 78"></textarea><p class="field-error">${icon('alert', 14)}Choisissez un fichier ou collez une liste.</p></div>
    <div id="importResult" aria-live="polite"></div>
    <div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('modalImport')">Fermer</button><button type="button" class="btn btn-primary" id="importBtn" onclick="submitImportCsv()">Importer</button></div>`;
  openModal('modalImport');
}

async function loadCsvFile(input) {
  const file = input.files[0], out = document.getElementById('importResult'), area = document.getElementById('csvContent');
  if (!file) return;
  out.innerHTML = '<p class="muted">Lecture du fichier…</p>';
  const ext = file.name.split('.').pop().toLowerCase();
  try {
    if (ext === 'pdf') {
      await loadLib('pdfjs');
      const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      let text = '';
      for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map(s => s.str).join(' ') + '\n';
      area.value = text.trim();
    } else if (ext === 'xlsx' || ext === 'xls') {
      await loadLib('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      area.value = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
    } else area.value = await file.text();
    out.innerHTML = '';
    document.getElementById('csvField').classList.remove('has-error');
  } catch (err) {
    console.error(err);
    out.innerHTML = `<div class="notice notice-alert">${icon('alert')}<div>Ce fichier n'a pas pu être lu. Essayez un autre format, ou collez la liste.</div></div>`;
  }
}

async function submitImportCsv() {
  const content = document.getElementById('csvContent').value.trim(), out = document.getElementById('importResult'), btn = document.getElementById('importBtn');
  document.getElementById('csvField').classList.toggle('has-error', !content);
  if (!content || btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  out.innerHTML = '<p class="muted">Import en cours. Cela peut prendre une minute.</p>';
  const res = await api('/api/import/csv', 'POST', { content });
  btn.removeAttribute('aria-busy');
  if (!res.ok) { out.innerHTML = `<div class="notice notice-alert">${icon('alert')}<div><strong>L'import n'a pas marché.</strong> ${escH(res.error || '')}</div></div>`; return; }
  out.innerHTML = `<div class="notice notice-ok">${icon('check')}<div><strong>${_pl(res.count, 'patient importé', 'patients importés')}.</strong> Notez les mots de passe : ils ne seront plus affichés.</div></div>
    <div class="table-wrap"><table class="table table-plain table-stack"><thead><tr><th scope="col">Patient</th><th scope="col">Identifiant</th><th scope="col">Mot de passe</th><th scope="col">E-mail</th></tr></thead>
    <tbody>${res.added.map(p => `<tr><td data-label="Patient">${escH(`${p.prenom} ${p.nom}`)}</td><td data-label="Identifiant">${escH(p.credentials?.username || '–')}</td><td data-label="Mot de passe">${escH(p.credentials?.password || '–')}</td><td data-label="E-mail">${p.credentials?.email_sent ? 'Envoyé' : 'Non envoyé'}</td></tr>`).join('')}</tbody></table></div>`;
  delete document.getElementById('modalImport').dataset.dirty;
  loadPatientsSidebar();
}

// ─── QUESTIONS (dossier patient et boîte de réception) ────────────────────────
async function softDeleteQuestion(pid, qid, btn) {
  if (btn) btn.disabled = true;
  const res = await api(`/api/patients/${pid}/questions/${qid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "La question n'a pas pu être archivée", 'error'); if (btn) btn.disabled = false; return false; }
  toast('Question archivée');
  if (currentView === 'questions-medecin') showView(currentView);
  else btn?.closest('[data-qid], .question-card, .qa, article')?.remove();
  return true;
}

/** Envoie la réponse écrite (champ rep-ID) et/ou l'enregistrement vocal en cours. */
function sendReponse(pid, qid) { return once(`rep-${qid}`, () => _sendReponse(pid, qid)); }
async function _sendReponse(pid, qid) {
  const el = document.getElementById(`rep-${qid}`), text = (el?.value || '').trim();
  if (!text && !_recorder.blob && _recorder.media?.state !== 'recording') { if (el && document.getElementById(`rep-${qid}Field`)) _composerError(`rep-${qid}`, 'Écrivez une réponse, ou enregistrez votre voix.'); else toast('Écrivez une réponse, ou enregistrez-la.', 'error'); return false; }
  const url = `/api/patients/${pid}/questions/${qid}/repondre`;
  const res = await sendWithAudio(url, 'reponse', text);
  if (!res.ok) { toast(res.error || "La réponse n'a pas pu être envoyée", 'error'); return false; }
  _resetRecorder();
  toast('Réponse envoyée au patient');
  if (currentView === 'patient-profile') { window._pendingTab = 'qst'; loadPatient(pid); } else showView(currentView);
}

// ─── SUIVI POST-OPÉRATOIRE ────────────────────────────────────────────────────
// Anciens codes de la base, aussi dans le motif des rendez-vous (« Suivi post-op J2Mois »).
const _SUIVI_LEGACY = { 'J2': 'Jour 2', 'J7': 'Jour 7', 'J30': '1 mois', 'J2Mois': '2 mois', 'J3Mois': '3 mois', 'J6Mois': '6 mois', 'J12M': '1 an', 'J12Mois': '1 an', 'J18Mois': '18 mois', 'A2': '2 ans' };
function _suiviLabel(etape) { return (_SUIVI_LEGACY[etape] || String(etape || '')).replace(/ (Mois|Ans?)$/, m => m.toLowerCase()); }
function _normRdvType(type) {
  return (type || '').replace(/(Suivi|Contrôle) post-op (.+)$/, (_, a, code) => `${a} post-opératoire, ${_suiviLabel(code).toLowerCase()}`).replace(/(Suivi|Contrôle) post-op$/, '$1 post-opératoire');
}

const _suivi = {};   // étapes affichées, par identifiant : rien d'autre que l'id dans le HTML
function _suiviReload(pid) {
  if (currentView === 'patient-profile') { window._pendingTab = 'suivi'; loadPatient(pid); } else showView(currentView);
}

/** « Demain », « Dans 12 jours », puis en mois : « Dans 512 jours » ne parle à personne. */
const _dansHTML = d => (d === 1 ? 'Demain' : d <= 60 ? `Dans ${d} jours` : `Dans ${Math.round(d / 30.44)} mois`);
function renderSuiviTab(suivi, patient, pid) {
  if (!patient.date_chirurgie) {
    return `<div class="empty"><h2 class="empty-title">Aucune opération enregistrée</h2><p class="empty-text">Indiquez la date et le type d'opération : les contrôles post-opératoires sont alors planifiés.</p><button type="button" class="btn" onclick="setDateChirurgie('${escA(pid)}')">Enregistrer une opération</button></div>`;
  }
  const today = todayISO(), steps = [...(suivi || [])].sort((a, b) => a.date_prevue.localeCompare(b.date_prevue));
  const late = s => s.statut === 'a_faire' && s.date_prevue < today;
  const done = steps.filter(s => s.statut === 'fait').length, nbLate = steps.filter(late).length;
  const next = steps.find(s => s.statut === 'a_faire');
  const state = s => {
    if (s.statut === 'fait') return `<span class="status status-ok">${icon('check', 14)}Fait</span>${s.date_reelle ? `<div class="cell-sub">le ${fmtDate(s.date_reelle)}</div>` : ''}`;
    if (s.statut === 'manque') return '<span class="status status-alert">Manqué</span>';
    if (s.statut === 'reporte') return '<span class="status status-off">Reporté</span>';
    if (s.statut === 'annulé') return '<span class="status status-off">Annulé</span>';
    const d = Math.round((_isoDate(s.date_prevue) - _isoDate(today)) / 86400000);
    return d < 0 ? `<span class="status status-alert">${_pl(-d, 'jour')} de retard</span>` : `<span class="status status-off">${d === 0 ? "Aujourd'hui" : _dansHTML(d)}</span>`;
  };
  steps.forEach(s => { _suivi[s.id] = { ...s, pid }; });
  return `
    <div class="section-head"><h2 class="section-title">${escH(patient.type_chirurgie || 'Opération')}</h2><button type="button" class="btn btn-sm" onclick="modifierOperation()">Modifier l'opération</button></div>
    <p class="muted rdv-gap">Opéré le ${fmtDateLong(patient.date_chirurgie)}. ${done} contrôle${done > 1 ? 's' : ''} fait${done > 1 ? 's' : ''} sur ${steps.length}${nbLate ? `, <span class="alert-text">${nbLate} en retard</span>` : ''}.</p>
    ${steps.length ? `<div class="table-wrap"><table class="table suivi-table">
      <thead><tr><th scope="col">Contrôle</th><th scope="col">Prévu le</th><th scope="col">État</th><th scope="col">Agenda</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${steps.map(s => `<tr data-suivi="${escA(s.id)}">
        <td class="sv-name"><div class="cell-title">${escH(_suiviLabel(s.etape))}</div>${s.notes ? `<div class="cell-sub">${escH(s.notes)}</div>` : ''}</td>
        <td class="num sv-date">${fmtDate(s.date_prevue)}</td>
        <td class="sv-state">${state(s)}</td>
        <td class="sv-rdv">${s.rdv_id ? `Rendez-vous pris${s.heure ? `, ${escH(s.heure)}` : ''}` : s.statut === 'a_faire' ? `<button type="button" class="btn btn-sm" data-suivi-act="book">Planifier</button>` : _none}</td>
        <td class="cell-actions">${s.statut === 'a_faire' && (late(s) || s === next) ? '<button type="button" class="btn btn-sm sv-done" data-suivi-act="done">Fait</button> ' : ''}<details class="menu"><summary class="btn btn-icon btn-sm btn-quiet" aria-label="Autres actions, ${escA(_suiviLabel(s.etape))}">${icon('dots', 15)}</summary><div class="menu-list">
          ${s.statut !== 'fait' ? `<button type="button" class="menu-item" data-suivi-act="done">${icon('check')}Marquer comme fait</button>` : ''}
          <button type="button" class="menu-item" data-suivi-act="edit">${icon('calendar')}Changer la date</button>
          ${!['manque', 'fait'].includes(s.statut) ? `<button type="button" class="menu-item" data-suivi-act="missed">${icon('x')}Marquer comme manqué</button>` : ''}
          ${s.statut !== 'a_faire' ? `<button type="button" class="menu-item" data-suivi-act="reset">${icon('undo')}Remettre à faire</button>` : ''}
          <hr><button type="button" class="menu-item danger" data-suivi-act="delete">${icon('trash')}Supprimer</button></div></details></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Aucun contrôle prévu. Enregistrez de nouveau l\'opération pour les créer.</p>'}`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-suivi-act]'), s = b && _suivi[b.closest('[data-suivi]')?.dataset.suivi];
  if (!s) return;
  const act = b.dataset.suiviAct;
  if (act === 'book') bookSuiviRdv(s.id, s.pid, _suiviLabel(s.etape), s.date_prevue < todayISO() ? todayISO() : s.date_prevue, s.heure || '09:00');
  if (act === 'done') markSuiviDone(s.id, s.pid, s.etape);
  if (act === 'edit') editSuivi(s.id, s.pid, s.etape, s.date_prevue, s.heure);
  if (act === 'missed') markSuiviStatut(s.id, s.pid, 'manque');
  if (act === 'reset') markSuiviStatut(s.id, s.pid, 'reset');
  if (act === 'delete') deleteSuivi(s.id, s.pid, s.etape);
});

const _dateHeureHTML = (idD, date, idH, heure) => `<div class="field-grid">
  <div class="field" id="${idD}Field"><label class="field-label" for="${idD}">Date</label><input type="date" class="input" id="${idD}" value="${escA(date)}"><p class="field-error">${icon('alert', 14)}Choisissez une date.</p></div>
  <div class="field"><label class="field-label" for="${idH}">Heure</label><input type="time" class="input" id="${idH}" value="${escA(heure || '09:00')}"></div></div>`;
/** Valeur d'un champ obligatoire, ou null après avoir montré l'erreur. */
function _need(id) { const v = document.getElementById(id).value.trim(); document.getElementById(`${id}Field`).classList.toggle('has-error', !v); if (!v) document.getElementById(id).focus(); return v || null; }

async function bookSuiviRdv(sid, pid, lbl, datePrevue, heure) {
  showModal(`Planifier le contrôle ${_suiviLabel(lbl).toLowerCase()}`, `
    ${_dateHeureHTML('bookRdvDate', datePrevue, 'bookRdvHeure', heure)}<p class="field-hint">Un rendez-vous « Contrôle post-opératoire » est ajouté à l'agenda.</p>`, async () => {
    const date = _need('bookRdvDate');
    if (!date) return;
    const res = await api(`/api/patients/${pid}/suivi/${sid}/book-rdv`, 'POST', { date, heure: document.getElementById('bookRdvHeure').value || '09:00' });
    if (!res.ok) { toast(res.error || "Le rendez-vous n'a pas pu être créé", 'error'); return; }
    // L'étape suit la date choisie, sinon elle resterait « en retard » alors qu'elle est planifiée.
    if (!res.already_exists) await api(`/api/patients/${pid}/suivi/${sid}`, 'PUT', { date_prevue: date });
    closeModal();
    toast(res.already_exists ? `Ce contrôle est déjà prévu le ${fmtDate(res.date)} à ${res.heure}` : `Contrôle prévu le ${fmtDate(res.date)} à ${res.heure}`);
    _suiviReload(pid);
  }, { confirmLabel: 'Ajouter à l\'agenda' });
}

async function markSuiviDone(sid, pid, etape) {
  showModal(`Contrôle ${_suiviLabel(etape).toLowerCase()} fait`, `
    <div class="field" id="suiviDateField"><label class="field-label" for="suiviDate">Fait le</label><input type="date" class="input" id="suiviDate" value="${todayISO()}" max="${todayISO()}"><p class="field-error">${icon('alert', 14)}Choisissez une date.</p></div>
    <div class="field"><label class="field-label" for="suiviNotes">Note <span class="muted">(facultatif)</span></label><textarea class="input" id="suiviNotes" rows="3">${escA(_suivi[sid]?.notes)}</textarea></div>`, async () => {
    const date = _need('suiviDate');
    if (!date) return;
    const res = await api(`/api/patients/${pid}/suivi/${sid}`, 'PUT', { statut: 'fait', date_reelle: date, notes: document.getElementById('suiviNotes').value.trim() });
    if (!res.ok) { toast(res.error || "Le contrôle n'a pas pu être modifié", 'error'); return; }
    closeModal();
    toast('Contrôle marqué comme fait');
    _suiviReload(pid);
  });
}

async function markSuiviStatut(sid, pid, statut) {
  const res = statut === 'reset' ? await api(`/api/patients/${pid}/suivi/${sid}/reset`, 'POST') : await api(`/api/patients/${pid}/suivi/${sid}`, 'PUT', { statut, date_reelle: '' });
  if (!res.ok) { toast(res.error || "Le contrôle n'a pas pu être modifié", 'error'); return; }
  toast(statut === 'reset' ? 'Contrôle remis à faire' : 'Contrôle marqué comme manqué');
  _suiviReload(pid);
}

async function editSuivi(sid, pid, etape, datePrevue, heure) {
  showModal(`Changer la date du contrôle ${_suiviLabel(etape).toLowerCase()}`, `${_dateHeureHTML('suiviNewDate', datePrevue, 'suiviNewHeure', heure)}<p class="field-hint">Le rendez-vous lié dans l'agenda est déplacé aussi.</p>`, async () => {
    const date = _need('suiviNewDate');
    if (!date) return;
    const res = await api(`/api/patients/${pid}/suivi/${sid}`, 'PUT', { date_prevue: date, heure: document.getElementById('suiviNewHeure').value || '09:00' });
    if (!res.ok) { toast(res.error || "La date n'a pas pu être changée", 'error'); return; }
    closeModal();
    toast(`Contrôle déplacé au ${fmtDate(date)}`);
    _suiviReload(pid);
  });
}

async function deleteSuivi(sid, pid, etape) {
  if (!await confirmDialog({ title: `Supprimer le contrôle ${_suiviLabel(etape).toLowerCase()} ?`, body: "Son rendez-vous dans l'agenda est supprimé aussi. Cette action est définitive.", confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${pid}/suivi/${sid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le contrôle n'a pas pu être supprimé", 'error'); return; }
  toast('Contrôle supprimé');
  _suiviReload(pid);
}

/** Repères J7 à J247 et consultations depuis l'opération (onglet Consultations du dossier). */
function renderPostOpTimeline(patient) {
  const today = todayISO(), consults = (patient.historique || []).filter(h => h.date >= patient.date_chirurgie);
  const gap = (a, b) => Math.round((_isoDate(a) - _isoDate(b)) / 86400000);
  const rows = [7, 14, 21, 30, 60, 90, 120, 180, 247].map(j => {
    const date = _isoPlus(patient.date_chirurgie, j), days = gap(date, today);
    const done = consults.find(h => Math.abs(gap(h.date, date)) <= 5);
    const state = done ? `<span class="status status-ok">${icon('check', 14)}Consultation du ${fmtDate(done.date)}</span>` : days < 0 ? '<span class="status status-off">Pas de consultation à cette date</span>' : `<span class="status status-off">${days === 0 ? "Aujourd'hui" : _dansHTML(days)}</span>`;
    return `<tr><td data-label="Jour">J${j}</td><td class="num" data-label="Date">${fmtDate(date)}</td><td data-label="État">${state}</td></tr>`;
  }).join('');
  return `
    <p class="muted rdv-gap">${escH(patient.type_chirurgie || 'Opération')}, le ${fmtDate(patient.date_chirurgie)}. Aujourd'hui : J${gap(today, patient.date_chirurgie)}.</p>
    <div class="table-wrap"><table class="table table-plain table-stack"><thead><tr><th scope="col">Jour</th><th scope="col">Date</th><th scope="col">État</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3 class="section-title rdv-top">Consultations depuis l'opération</h3>
    ${consults.length ? `<ul class="list">${consults.map(h => `<li class="list-row"><div class="list-main"><div class="list-title">${escH(h.motif || 'Consultation')}</div>
      <div>${escH(h.diagnostic)}</div>${h.traitement ? `<div class="list-sub">${escH(h.traitement)}</div>` : ''}
      <div class="list-sub">${[h.acuite_od || h.acuite_og ? `Acuité OD ${escH(h.acuite_od || '–')}, OG ${escH(h.acuite_og || '–')}` : '', h.tension_od || h.tension_og ? `Tonus OD ${_iopHTML(h.tension_od) || '–'}, OG ${_iopHTML(h.tension_og) || '–'} mmHg` : ''].filter(Boolean).join('. ')}</div>${h.notes ? `<div class="list-sub">${escH(h.notes)}</div>` : ''}</div>
      <div class="list-end muted">${fmtDate(h.date)}, J${gap(h.date, patient.date_chirurgie)}</div></li>`).join('')}</ul>` : '<p class="muted">Aucune consultation depuis l\'opération.</p>'}`;
}

// ─── OPÉRATION ────────────────────────────────────────────────────────────────
const CHIRURGIE_TYPES = [
  'Cataracte (phacoémulsification)',
  'Cataracte + implant torique',
  'Cataracte + implant multifocal',
  'Greffe de cornée (kératoplastie lamellaire, DSAEK)',
  'Greffe de cornée (kératoplastie transfixiante, PK)',
  'Chirurgie réfractive, LASIK',
  'Chirurgie réfractive, PKR',
  'Chirurgie réfractive, SMILE',
  'Implant phaque de chambre postérieure (ICL)',
  'Trabéculectomie (glaucome)',
  'Implant de drainage (glaucome)',
  'Décollement de rétine (vitrectomie)',
  'Décollement de rétine (indentation sclérale)',
  'Membrane épirétinienne (vitrectomie)',
  'Chirurgie du strabisme',
  'Ptérygion',
  'Dacryocystorhinostomie (DCR)',
  'Ptose palpébrale',
  'Autre',
];

function _openChirurgieModal(pid, currentDate, currentType) {
  document.getElementById('modalChirurgieTitle').textContent = currentDate ? "Modifier l'opération" : 'Enregistrer une opération';
  const other = !!currentType && !CHIRURGIE_TYPES.slice(0, -1).includes(currentType), selected = other ? 'Autre' : currentType || '';
  document.getElementById('modalChirurgieContent').innerHTML = `
    <form id="chirForm" novalidate>
      <div class="field" id="chirDateField"><label class="field-label" for="chirDate">Date de l'opération</label><input class="input" type="date" id="chirDate" value="${escA(currentDate || todayISO())}"><p class="field-error">${icon('alert', 14)}Choisissez une date.</p></div>
      <div class="field" id="chirTypeField"><label class="field-label" for="chirType">Type d'opération</label><select class="input" id="chirType" onchange="onChirTypeChange()"><option value="">Choisir</option>${CHIRURGIE_TYPES.map(x => `<option value="${escA(x)}"${x === selected ? ' selected' : ''}>${escH(x)}</option>`).join('')}</select><p class="field-error">${icon('alert', 14)}Choisissez un type d'opération.</p></div>
      <div class="field" id="chirAutreField"${selected === 'Autre' ? '' : ' hidden'}><label class="field-label" for="chirAutre">Précisez l'opération</label><input class="input" id="chirAutre" value="${other ? escA(currentType) : ''}"><p class="field-error">${icon('alert', 14)}Indiquez le nom de l'opération.</p></div>
      ${currentDate ? '<p class="field-hint rdv-gap">Si la date change, les contrôles encore à faire et leurs rendez-vous sont déplacés. Ceux déjà faits ne bougent pas.</p>' : ''}
      <label class="check"${currentDate ? ' hidden' : ''}><input type="checkbox" id="chirAddAgenda"${currentDate ? '' : ' checked'}><span>Ajouter les contrôles post-opératoires à l'agenda<br><span class="muted">Jour 2, jour 7, 1 mois, 2 mois, 3 mois, puis jusqu'à 2 ans. Vous pourrez les déplacer.</span></span></label>
      <div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('modalChirurgie')">Annuler</button><button type="submit" class="btn btn-primary" id="chirBtn">Enregistrer</button></div>
    </form>`;
  document.getElementById('chirForm').onsubmit = e => { e.preventDefault(); submitChirurgie(pid); };
  openModal('modalChirurgie');
}
function onChirTypeChange() { document.getElementById('chirAutreField').hidden = document.getElementById('chirType').value !== 'Autre'; }

async function submitChirurgie(pid) {
  const date = _need('chirDate'), choice = _need('chirType');
  if (!date || !choice) return;
  const type = choice === 'Autre' ? _need('chirAutre') : choice;
  if (!type) return;
  const btn = document.getElementById('chirBtn');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const res = await api(`/api/patients/${pid}/chirurgie`, 'POST', { date_chirurgie: date, type_chirurgie: type, add_to_agenda: document.getElementById('chirAddAgenda').checked });
  btn.removeAttribute('aria-busy');
  if (!res.ok) { toast(res.error || "L'opération n'a pas pu être enregistrée", 'error'); return; }
  closeModal('modalChirurgie');
  _suiviReload(pid);
  toast(res.suivi_moved ? `Opération modifiée, ${_pl(res.suivi_moved, 'contrôle déplacé', 'contrôles déplacés')}. Prévenez le patient si des rendez-vous étaient pris.` : res.agenda_added ? `Opération enregistrée, ${_pl(res.suivi_created, 'contrôle ajouté', 'contrôles ajoutés')} à l'agenda` : res.suivi_created ? `Opération enregistrée, ${_pl(res.suivi_created, 'contrôle')} à planifier` : 'Opération enregistrée');
}
function setDateChirurgie(pid) { _openChirurgieModal(pid, '', ''); }
function editChirurgie(pid, currentDate, currentType) { _openChirurgieModal(pid, currentDate, currentType); }

async function deleteChirurgie(pid) {
  if (!await confirmDialog({ title: "Supprimer l'opération ?", body: "Les contrôles post-opératoires et leurs rendez-vous dans l'agenda sont supprimés aussi. Cette action est définitive.", confirmLabel: "Supprimer l'opération", danger: true })) return;
  const res = await api(`/api/patients/${pid}/chirurgie`, 'DELETE');
  if (!res.ok) { toast(res.error || "L'opération n'a pas pu être supprimée", 'error'); return; }
  toast('Opération supprimée');
  loadPatient(pid);
}

// ─── ACTIONS SUR LE DOSSIER ───────────────────────────────────────────────────
function copyPatientPortalLink(username, patientName) {
  const text = username
    ? `Espace patient OphtalmoScan\nAdresse : ${location.origin}\nIdentifiant : ${username}\n\nUtilisez votre mot de passe habituel.`
    : `Espace patient OphtalmoScan\nAdresse : ${location.origin}\n\nCréez votre compte avec le lien reçu par e-mail.`;
  navigator.clipboard.writeText(text)
    .then(() => toast(`Lien de l'espace patient copié pour ${patientName}`))
    .catch(() => toast("Le lien n'a pas pu être copié", 'error'));
}

async function deletePatient(pid, name) {
  if (!await confirmDialog({ title: 'Supprimer ce patient ?', body: `${name}\n\nSon dossier sera masqué et ses prochains rendez-vous retirés de l'agenda. Vous pourrez annuler juste après.`, confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${pid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le patient n'a pas pu être supprimé", 'error'); return; }
  if (aiContextPid === pid) { aiContext = ''; aiContextPid = ''; }
  currentPatientId = null;
  showView('patients');
  showUndoToast(`${name} supprimé`, async () => {
    const r = await api(`/api/patients/${pid}/restore`, 'POST');
    if (!r.ok) { toast(r.error || "Le patient n'a pas pu être restauré", 'error'); return; }
    toast('Patient restauré');
    loadPatient(pid);
  });
}

async function exportPatientAnon(pid) {
  const res = await api(`/api/patients/${pid}/export`);
  if (!res || res.error) { toast(res?.error || "L'export n'a pas marché", 'error'); return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `patient_anonyme_${res.code}_${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
