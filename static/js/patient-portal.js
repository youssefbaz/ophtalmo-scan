// ─── ESPACE PATIENT ───────────────────────────────────────────────────────────
// Lecteurs âgés ou malvoyants : grand texte, une action par étape, phrases courtes.
// Les tailles sont dans portail.css ; dialogues et rendez-vous passent par ui.js.

const _PP_EMERGENCY = [['15', 'Appeler le 15'], ['112', 'Appeler le 112']];
const _ppClosed = r => ['annulé', 'refusé', 'terminé'].includes(r.statut);
const _ppKey = r => `${r.date} ${r.heure || ''}`;

function _ppHead(title, meta, action = '') {
  return `<header class="page-head"><div class="page-head-row"><div class="page-head-text"><h1 class="page-title">${title}</h1>${meta ? `<p class="page-meta">${meta}</p>` : ''}</div>${action ? `<div class="page-actions">${action}</div>` : ''}</div></header>`;
}
function _ppError(what) {
  return `<div class="empty"><h2 class="empty-title">${what} n'ont pas pu être chargés</h2><p class="empty-text">Vérifiez votre connexion, puis réessayez.</p><button type="button" class="btn" onclick="showView(currentView)">${icon('refresh', 15)}Réessayer</button></div>`;
}
/** À venir : pas fermé, et pas commencé depuis plus d'une heure (le patient peut être en salle d'attente). */
function _ppUpcoming(rdvs) {
  const d = new Date(Date.now() - 3600000), from = `${todayISO(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return rdvs.filter(r => !_ppClosed(r) && `${r.date} ${r.heure || '23:59'}` >= from).sort((a, b) => _ppKey(a).localeCompare(_ppKey(b)));
}
/** « jeudi 28 janvier », avec l'année si ce n'est pas l'année en cours. */
function _ppDay(date) {
  const d = new Date(date + 'T00:00:00');
  return isNaN(d) ? escH(date) : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
function _ppIn(date) {
  const n = Math.round((new Date(date + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000);
  return n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : `dans ${n} jours`;
}
const _ppDoctor = r => escH(drLabel(r.medecin));

// ── Urgence ──
function _ppUrgentHTML(withButton) {
  return `<section class="urgent" aria-labelledby="urgT">
    <h2 id="urgT">Votre vue a baissé d'un coup ?</h2>
    <p>Appelez tout de suite le 15 ou le 112, ou allez aux urgences. N'attendez pas une réponse ici. Faites de même en cas de :</p>
    <ul><li>douleur forte dans l'œil</li><li>choc, ou produit reçu dans l'œil</li><li>éclairs, ou voile noir devant l'œil</li></ul>
    <div class="btn-group">${_PP_EMERGENCY.map(([n, l]) => `<a class="btn" href="tel:${n}">${icon('phone', 18)}${l}</a>`).join('')}${withButton ? '<button type="button" class="btn" onclick="ppUrgentRdv()">Demander un rendez-vous rapide</button>' : ''}</div>
  </section>`;
}

// ── Accueil ──
async function renderDashboardPatient(c) {
  c.classList.add('portal');
  const pid = USER.patient_id;
  const [patient, rdvs, convs, questions] = await Promise.all([
    api(`/api/patients/${pid}`), api('/api/rdv'), api(`/api/patients/${pid}/conversations`), api(`/api/patients/${pid}/questions`)]);
  if (!Array.isArray(rdvs) || !patient?.id) { c.innerHTML = _ppHead('Accueil') + _ppError('Vos rendez-vous'); return; }

  const upcoming = _ppUpcoming(rdvs);
  const next = upcoming.find(r => r.statut !== 'en_attente') || upcoming[0];
  const unread = Array.isArray(convs) ? convs.reduce((n, x) => n + (x.unread || 0), 0) : 0;
  const asked = Array.isArray(questions) ? questions : [];
  const waiting = asked.filter(q => q.statut === 'en_attente').length;
  const visits = (patient.historique || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const go = (view, title, sub, strong) => `<li class="list-row is-link${strong ? ' is-unread' : ''}"><div class="list-main"><button type="button" class="row-open" onclick="showView('${view}')">${title}</button><div class="list-sub">${sub}</div></div><span class="go">${icon('chevron-right', 20)}</span></li>`;

  c.innerHTML = `
    ${_ppHead(`Bonjour ${escH(patient.prenom || USER.prenom)}`)}
    <div class="split"><div class="split-main">
    <section class="next-visit" aria-label="Prochain rendez-vous">
      ${next ? `
        <p class="next-label">${next.statut === 'en_attente' ? 'Rendez-vous demandé' : 'Votre prochain rendez-vous'}, ${_ppIn(next.date)}</p>
        <p class="next-date">${_ppDay(next.date)}${next.heure ? ` à ${escH(next.heure)}` : ''}</p>
        <p class="next-what">${escH(_normRdvType(next.type))}, avec ${_ppDoctor(next)}</p>
        <p class="next-status">${_ppStatus(next)}</p>
        <div class="btn-group">
          <button type="button" class="btn" onclick="ppRequestRdv()">Demander un autre rendez-vous</button>
          <button type="button" class="btn" onclick="ppMoveRdv('${escA(next.id)}')">Déplacer ou annuler</button>
        </div>`
      : `
        <p class="next-date">Aucun rendez-vous prévu</p>
        <p class="next-what muted">Choisissez une date. Le cabinet vous répond ensuite.</p>
        <div class="btn-group"><button type="button" class="btn btn-primary" onclick="ppRequestRdv()">Demander un rendez-vous</button></div>`}
    </section>
    <div class="notice notice-alert">${icon('alert', 20)}<div><strong>Votre vue baisse d'un coup, ou votre œil fait très mal ?</strong> Appelez le <a href="tel:15">15</a> ou le <a href="tel:112">112</a>.</div><button type="button" class="btn btn-sm" onclick="ppUrgentRdv()">Que faire</button></div>
    ${next ? `
    <section class="section"><h2 class="section-title">À apporter</h2>
      <ul class="prepare">
        <li>Vos lunettes, et vos lentilles dans leur étui</li>
        <li>La liste de vos gouttes et de vos médicaments</li>
        <li>Vos anciens examens et ordonnances</li>
        <li>Votre pièce d'identité et votre carte d'assuré</li>
      </ul>
      <p class="spaced">Prévoyez de ne pas conduire au retour : des gouttes peuvent troubler la vue pendant quelques heures.</p>
    </section>` : ''}
    <section class="section"><h2 class="section-title">Mon espace</h2>
      <ul class="list">
        ${go('mes-messages', 'Messages', unread ? `${unread} nouveau${unread > 1 ? 'x' : ''} message${unread > 1 ? 's' : ''}` : 'Écrire au cabinet ou lire ses réponses', unread)}
        ${go('mes-questions', 'Questions au médecin', waiting ? `${waiting} question${waiting > 1 ? 's' : ''} en attente de réponse` : 'Poser une question sur votre traitement')}
        ${go('mes-documents', 'Documents', 'Vos ordonnances, et les examens que vous envoyez')}
        ${go('mes-rdv', 'Rendez-vous', upcoming.length > 1 ? `${upcoming.length} rendez-vous à venir` : 'Les prochains et les anciens')}
      </ul>
    </section>
    </div>
    <aside class="split-side">
    ${visits.length ? `
    <section class="section"><h2 class="section-title">Dernières consultations</h2>
      <ul class="list">${visits.map(h => `<li class="list-row"><div class="list-main"><div class="list-title">${escH(h.motif || 'Consultation')}</div><div class="list-sub">${fmtDateLong(h.date)}${h.traitement ? `<br>Traitement : ${escH(h.traitement)}` : ''}</div></div></li>`).join('')}</ul>
    </section>` : '<section class="section"><h2 class="section-title">Dernières consultations</h2><p class="muted">Elles apparaîtront ici après votre première visite.</p></section>'}
    </aside></div>`;
}
function _ppStatus(r) {
  return r.statut === 'en_attente' ? '<span class="status status-warn">Le cabinet doit encore confirmer</span>' : statusHTML(r.statut);
}

// ── Rendez-vous ──
async function renderMesRdv(c) {
  c.classList.add('portal');
  const rdvs = await api('/api/rdv');
  const head = _ppHead('Mes rendez-vous', '', `<button type="button" class="btn btn-primary" onclick="ppRequestRdv()">${icon('plus', 18)}Demander un rendez-vous</button>`);
  if (!Array.isArray(rdvs)) { c.innerHTML = head + _ppError('Vos rendez-vous'); return; }
  const next = _ppUpcoming(rdvs);
  const past = rdvs.filter(r => !next.includes(r)).sort((a, b) => _ppKey(b).localeCompare(_ppKey(a)));
  const row = (r, isNext) => `<li class="list-row rdv-row">
    <div class="rdv-when"><strong>${_ppDay(r.date)}</strong>${r.heure ? `à ${escH(r.heure)}` : ''}</div>
    <div class="list-main"><div class="list-title">${escH(_normRdvType(r.type) || 'Consultation')}</div><div class="list-sub">${_ppDoctor(r)}${r.urgent ? ', demande urgente' : ''}</div>${isNext ? `<div>${_ppStatus(r)}</div>` : _ppClosed(r) && r.statut !== 'terminé' ? `<div>${statusHTML(r.statut)}</div>` : ''}</div>
    ${isNext ? `<div class="list-end"><button type="button" class="btn btn-sm" onclick="ppMoveRdv('${escA(r.id)}')">Déplacer ou annuler</button></div>` : ''}</li>`;
  c.innerHTML = `${head}
    <section class="section"><h2 class="section-title">À venir</h2>
      ${next.length ? `<ul class="list">${next.map(r => row(r, true)).join('')}</ul>` : '<div class="empty"><p class="empty-title">Aucun rendez-vous prévu</p><p class="empty-text">Demandez une date. Le cabinet vous répond ensuite.</p></div>'}
    </section>
    ${past.length ? `<section class="section"><h2 class="section-title">Passés</h2><ul class="list">${past.slice(0, 30).map(r => row(r, false)).join('')}</ul></section>` : ''}
    ${_ppUrgentHTML(true)}`;
}

/** Le cabinet déplace ou annule lui-même : on prépare le message à sa place. */
async function ppMoveRdv(id) {
  const live = navToken('pp-dialog'), rdvs = await api('/api/rdv');
  if (!live()) return;
  const r = Array.isArray(rdvs) && rdvs.find(x => x.id === id);
  if (!r) { toast('Rendez-vous introuvable', 'error'); return; }
  openPatientNewMessage(true, {
    title: 'Déplacer ou annuler',
    intro: 'Dites au cabinet ce que vous souhaitez. Le rendez-vous reste valable tant que vous n\'avez pas de réponse.',
    text: `Bonjour,\nje souhaite déplacer ou annuler mon rendez-vous du ${_ppDay(r.date)}${r.heure ? ` à ${r.heure}` : ''}.\n`,
  });
}

// Choix du médecin : ceux du patient d'abord, puis une recherche par nom.
async function _ppDoctorField() {
  const mine = await api('/api/my-doctors');
  const list = Array.isArray(mine) ? mine : [];
  return `<div class="field" id="ppDocField"><label class="field-label" for="ppDoc">Avec quel médecin ?</label>
    <select class="input" id="ppDoc">${list.map(d => { const n = drLabel(`${d.prenom || ''} ${d.nom || ''}`); return `<option value="${escA(d.id)}" data-name="${escA(d.nom)}">${escH(n)}${d.organisation ? `, ${escH(d.organisation)}` : ''}</option>`; }).join('')}<option value="">${list.length ? 'Un autre médecin' : 'Chercher un médecin'}</option></select>
    <div id="ppDocOther" ${list.length ? 'hidden' : ''}><label class="field-label spaced" for="ppDocSearch">Nom du médecin</label><input class="input" id="ppDocSearch" autocomplete="off"><div class="pick-list" id="ppDocResults" hidden></div></div>
    <p class="field-error">${icon('alert', 16)}Choisissez un médecin.</p></div>`;
}
let _ppDocTimer = null;
document.addEventListener('change', e => { if (e.target.id === 'ppDoc') _byId('ppDocOther').hidden = !!e.target.value; });
document.addEventListener('input', e => {
  if (e.target.id !== 'ppDocSearch') return;
  clearTimeout(_ppDocTimer);
  const q = e.target.value.trim(), box = _byId('ppDocResults');
  if (q.length < 2) { box.hidden = true; return; }
  _ppDocTimer = setTimeout(async () => { const l = await api(`/api/doctors/search?q=${encodeURIComponent(q)}`); if (box.isConnected) { box.innerHTML = doctorOptionsHTML(l); box.hidden = false; } }, 300);
});
document.addEventListener('click', e => {
  const b = e.target.closest('#ppDocResults .pick-doctor');
  if (!b) return;
  const sel = _byId('ppDoc'), opt = new Option(b.dataset.name, b.dataset.id, true, true);
  opt.dataset.name = b.dataset.name.replace(/^Dr /, '');
  sel.prepend(opt);
  _byId('ppDocOther').hidden = true;
  sel.focus();
});

async function ppRequestRdv() { await _ppRdvForm(false); }
async function ppUrgentRdv() { await _ppRdvForm(true); }

async function _ppRdvForm(urgent) {
  const live = navToken('pp-dialog'), doctor = await _ppDoctorField(), today = todayISO();
  if (!live()) return;
  showModal(urgent ? 'Demander un rendez-vous rapide' : 'Demander un rendez-vous', `
    ${urgent ? _ppUrgentHTML(false) : ''}
    ${doctor}
    <div class="field" id="ppWhyField"><label class="field-label" for="ppWhy">${urgent ? 'Que se passe-t-il ?' : 'Pourquoi venez-vous ?'}</label><input class="input" id="ppWhy" maxlength="120"><p class="field-hint">${urgent ? 'Par exemple : œil rouge depuis hier.' : 'Par exemple : contrôle, vue qui baisse, nouvelles lunettes.'}</p><p class="field-error">${icon('alert', 16)}Écrivez quelques mots.</p></div>
    <div class="field-grid">
      <div class="field" id="ppDateField"><label class="field-label" for="ppDate">${urgent ? 'À partir du' : 'Jour souhaité'}</label><input class="input" type="date" id="ppDate" min="${today}" value="${urgent ? today : ''}"><p class="field-error">${icon('alert', 16)}Choisissez un jour à venir.</p></div>
      <div class="field"><label class="field-label" for="ppTime">${urgent ? 'À partir de' : 'Heure souhaitée'}</label><input class="input" type="time" id="ppTime" value="${urgent ? '08:00' : '09:00'}"></div>
    </div>
    <div class="field"><label class="field-label" for="ppNotes">${urgent ? 'Quel œil, depuis quand, avec quels signes ?' : 'Autre chose à dire ?'} <span class="muted">(facultatif)</span></label><textarea class="input" id="ppNotes" rows="3"></textarea></div>
    <p class="muted">Le cabinet reçoit votre demande et vous confirme la date et l'heure.</p>`,
  () => _ppSendRdv(urgent), { confirmLabel: urgent ? 'Envoyer la demande urgente' : 'Envoyer la demande' });
}
async function _ppSendRdv(urgent) {
  const opt = _byId('ppDoc').selectedOptions[0], date = _byId('ppDate').value, type = _byId('ppWhy').value.trim();
  const bad = [['ppDocField', !opt?.value, 'ppDoc'], ['ppWhyField', !type, 'ppWhy'], ['ppDateField', !date || date < todayISO(), 'ppDate']];
  bad.forEach(([f, b]) => _byId(f).classList.toggle('has-error', b));
  const first = bad.find(x => x[1]);
  if (first) { _byId(first[2]).focus(); return; }
  const res = await api('/api/rdv', 'POST', { patient_id: USER.patient_id, type, date, heure: _byId('ppTime').value, medecin: opt.dataset.name, medecin_id: opt.value, notes: _byId('ppNotes').value.trim(), urgent });
  if (!res.ok) { toast(res.error || "La demande n'a pas pu être envoyée.", 'error'); return; }
  closeModal();
  toast('Demande envoyée. Le cabinet va vous répondre.');
  showView(currentView);
}

// ── Documents ──
const _PP_DOC_TYPES = ['Radio ou scanner', 'OCT', "Fond d'œil", 'Ordonnance', "Résultats d'analyses", 'Autre'];
let _pendingUploadFile = null, _ppPreviewUrl = null;

async function renderMesDocuments(c) {
  c.classList.add('portal');
  const pid = USER.patient_id;
  const [docs, ordos, deleted] = await Promise.all([api(`/api/patients/${pid}/documents`), api(`/api/patients/${pid}/ordonnances`), api('/api/portal/documents/deleted')]);
  const head = _ppHead('Mes documents');
  if (!Array.isArray(docs)) { c.innerHTML = head + _ppError('Vos documents'); return; }
  _pendingUploadFile = null;
  c.innerHTML = `${head}
    <section class="section"><h2 class="section-title">Envoyer un document au médecin</h2>
      <div id="ppUpload">${_ppDropHTML()}</div>
    </section>
    <section class="section"><h2 class="section-title">Documents envoyés</h2>
      ${docs.length ? `<ul class="list" id="ppDocs">${docs.map(d => `
        <li class="list-row rdv-row" data-doc="${escA(d.id)}">
          <div class="list-main"><div class="list-title">${escH(stripEmoji(d.type))}</div><div class="list-sub">Envoyé le ${fmtDate(d.date)}${d.description ? `<br>${escH(d.description)}` : ''}</div><div>${d.valide ? `<span class="status status-ok">${icon('check', 16)}Vu par le médecin</span>` : '<span class="status">Pas encore vu par le médecin</span>'}</div></div>
          <div class="list-end">${d.has_image ? '<button type="button" class="btn btn-sm" data-act="view">Voir</button>' : ''}${d.uploaded_by === 'patient' ? '<button type="button" class="btn btn-sm btn-danger" data-act="del">Supprimer</button>' : ''}</div>
        </li>`).join('')}</ul>`
      : '<div class="empty"><p class="empty-title">Aucun document envoyé</p><p class="empty-text">Vos anciens examens aident le médecin à comparer.</p></div>'}
    </section>
    <section class="section"><h2 class="section-title">Mes ordonnances</h2>
      ${Array.isArray(ordos) && ordos.length ? ordos.map(_ppOrdoHTML).join('') : '<p class="muted">Aucune ordonnance pour le moment.</p>'}
    </section>
    ${Array.isArray(deleted) && deleted.length ? `
    <section class="section"><h2 class="section-title">Documents supprimés</h2>
      <ul class="list" id="ppDeleted">${deleted.map(d => `<li class="list-row rdv-row" data-doc="${escA(d.id)}"><div class="list-main"><div class="list-title">${escH(stripEmoji(d.type))}</div><div class="list-sub">${d.deleted_at ? `Supprimé le ${fmtDate(d.deleted_at)}` : ''}</div></div><div class="list-end"><button type="button" class="btn btn-sm" data-act="restore">Remettre</button></div></li>`).join('')}</ul>
    </section>` : ''}`;
  c.querySelector('#ppDocs')?.addEventListener('click', _ppDocClick);
  c.querySelector('#ppDeleted')?.addEventListener('click', _ppDocClick);
}
function _ppOrdoHTML(o) {
  const k = o.contenu || {}, v = x => escH(x ? String(x).replace('.', ',') : '–'), deg = x => x ? `${v(x)}°` : '–';
  const eye = p => `<td class="num">${v(k[p + '_sph'])}</td><td class="num">${v(k[p + '_cyl'])}</td><td class="num">${deg(k[p + '_axe'])}</td><td class="num">${v(k[p + '_add'] || k.addition)}</td>`;
  const body = o.type === 'lunettes'
    ? `<div class="table-wrap"><table class="table table-plain eyes"><thead><tr><th scope="col"><span class="sr-only">Œil</span></th><th scope="col">Sphère</th><th scope="col">Cylindre</th><th scope="col">Axe</th><th scope="col">Addition</th></tr></thead><tbody><tr><th scope="row">OD (droit)</th>${eye('od')}</tr><tr><th scope="row">OG (gauche)</th>${eye('og')}</tr></tbody></table></div>${k.type_verre ? `<p class="spaced">Verres : ${escH(k.type_verre)}</p>` : ''}`
    : `<ul class="prepare">${[...(k.medicaments || []).map(m => `<li><strong>${escH(m.nom)}</strong>${[m.posologie, m.duree].filter(Boolean).map(x => `, ${escH(x)}`).join('')}</li>`), ...(k.examens || []).map(e => `<li>${escH(e)}</li>`)].join('')}</ul>`;
  const title = { medicaments: 'Médicaments', lunettes: 'Lunettes', bilan: 'Examens à faire' }[o.type] || o.type;
  return `<article class="qa"><div class="qa-head"><strong>${escH(title)}</strong><span>${fmtDateLong(o.date)}</span></div><div class="spaced">${body}</div>${o.notes ? `<p>${escH(o.notes)}</p>` : ''}</article>`;
}

function _ppDropHTML() {
  return `<div class="drop" id="ppDrop"><button type="button" class="btn btn-primary" onclick="_byId('ppFile').click()">${icon('upload', 18)}Choisir un fichier</button><p>Photo, image ou PDF. Sur un téléphone, vous pouvez prendre la feuille en photo.</p><input type="file" id="ppFile" accept="image/*,application/pdf,.pdf,.dcm,application/dicom" hidden></div>`;
}
document.addEventListener('change', e => { if (e.target.id === 'ppFile' && e.target.files[0]) _ppPick(e.target.files[0]); });
['dragover', 'dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => {
  const d = e.target.closest?.('#ppDrop');
  if (!d) return;
  e.preventDefault();
  d.classList.toggle('drag', ev === 'dragover');
  if (ev === 'drop' && e.dataTransfer.files[0]) _ppPick(e.dataTransfer.files[0]);
}));

async function _ppPick(file) {
  const doctors = await api('/api/my-doctors');
  const box = _byId('ppUpload');
  if (!box) return;
  if (!Array.isArray(doctors) || !doctors.length) {
    box.innerHTML = `<div class="notice notice-warn">${icon('alert', 18)}<div><strong>Aucun médecin n'est lié à votre compte.</strong> Demandez d'abord un rendez-vous, puis revenez ici.</div><button type="button" class="btn btn-sm" onclick="ppRequestRdv()">Demander</button></div>${_ppDropHTML()}`;
    return;
  }
  _pendingUploadFile = file;
  if (_ppPreviewUrl) URL.revokeObjectURL(_ppPreviewUrl);
  _ppPreviewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
  box.innerHTML = `
    <div class="upload-file">${_ppPreviewUrl ? `<img src="${_ppPreviewUrl}" alt="Aperçu du fichier choisi">` : icon('file', 32)}<div><strong>${escH(file.name)}</strong><div class="muted">${(file.size / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} Mo</div></div></div>
    <div class="field"><label class="field-label" for="ppDocType">Qu'est-ce que c'est ?</label><select class="input" id="ppDocType">${_PP_DOC_TYPES.map(x => `<option>${x}</option>`).join('')}</select></div>
    <div class="field" id="ppCustomField" hidden><label class="field-label" for="ppDocCustom">Précisez</label><input class="input" id="ppDocCustom" maxlength="60"></div>
    <div class="field"><label class="field-label" for="ppDocFor">Pour quel médecin ?</label><select class="input" id="ppDocFor">${doctors.map(d => `<option value="${escA(d.id)}">${escH(drLabel(`${d.prenom || ''} ${d.nom || ''}`))}</option>`).join('')}</select></div>
    <div id="ppProgress" hidden><p id="ppProgressText" role="status">Envoi en cours</p><progress id="ppBar" max="100" value="0"></progress></div>
    <div class="btn-group" id="ppUploadBtns"><button type="button" class="btn btn-primary" onclick="ppSendDoc()">Envoyer au médecin</button><button type="button" class="btn" onclick="ppCancelDoc()">Annuler</button></div>`;
  _byId('ppDocType').onchange = e => { _byId('ppCustomField').hidden = e.target.value !== 'Autre'; };
  _byId('ppDocType').focus();
}
function ppCancelDoc() { _pendingUploadFile = null; _byId('ppUpload').innerHTML = _ppDropHTML(); }

/** Réduit les grandes photos avant l'envoi. PDF, DICOM et petites images partent tels quels. */
async function _ppShrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1048576) return file;
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  const g = cv.getContext('2d');
  g.fillStyle = 'white'; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0, cv.width, cv.height);
  return await new Promise(ok => cv.toBlob(b => ok(b || file), 'image/jpeg', .82));
}
async function ppSendDoc() {
  const file = _pendingUploadFile;
  if (!file) return;
  const pick = _byId('ppDocType').value, type = pick === 'Autre' ? (_byId('ppDocCustom').value.trim() || 'Autre') : pick;
  const btns = _byId('ppUploadBtns');
  btns.hidden = true;
  _byId('ppProgress').hidden = false;
  const fail = m => { toast(m, 'error'); if (btns.isConnected) { btns.hidden = false; _byId('ppProgress').hidden = true; } };
  let blob;
  try { blob = await _ppShrink(file); } catch { fail("Ce fichier ne s'ouvre pas. Essayez une autre photo."); return; }
  const fd = new FormData();
  fd.append('file', blob, blob === file ? file.name : file.name.replace(/\.\w+$/, '') + '.jpg');
  fd.append('type', type);
  fd.append('description', file.name);
  fd.append('medecin_id', _byId('ppDocFor').value);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/patients/${USER.patient_id}/upload`);
  xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
  xhr.timeout = 300000;   // un gros examen sur une connexion lente
  xhr.upload.onprogress = e => { const b = _byId('ppBar'); if (b && e.lengthComputable) b.value = Math.round(e.loaded / e.total * 100); };
  xhr.upload.onload = () => { const s = _byId('ppProgressText'); if (s) s.textContent = 'Enregistrement'; };
  xhr.onload = async () => {
    let res = null;
    try { res = JSON.parse(xhr.responseText); } catch { /* réponse vide */ }
    if (xhr.status < 300 && res?.ok) { _pendingUploadFile = null; toast('Document envoyé à votre médecin'); if (currentView === 'mes-documents') showView('mes-documents'); return; }
    if ([401, 403].includes(xhr.status) && !await checkSession()) { fail('Votre session a expiré. Reconnectez-vous, puis renvoyez le document.'); return; }
    fail(res?.error || (xhr.status === 413 ? 'Ce fichier est trop gros.' : xhr.status === 429 ? 'Trop de documents envoyés. Réessayez plus tard.' : "Le document n'a pas pu être envoyé."));
  };
  xhr.onerror = () => fail('Connexion coupée. Le document n\'est pas parti.');
  xhr.ontimeout = () => fail("L'envoi a pris trop de temps. Réessayez avec une meilleure connexion.");
  xhr.send(fd);
}

async function _ppDocClick(e) {
  const btn = e.target.closest('[data-act]'), id = btn?.closest('[data-doc]').dataset.doc;
  if (!btn) return;
  if (btn.dataset.act === 'view') return ppViewDoc(id);
  if (btn.dataset.act === 'del') return deletePatientDoc(id);
  const res = await api(`/api/portal/documents/${id}/restore`, 'POST');
  if (res.ok) { toast('Document remis dans la liste'); showView('mes-documents'); } else toast(res.error || "Le document n'a pas pu être remis.", 'error');
}
async function deletePatientDoc(id) {
  if (!await confirmDialog({ title: 'Supprimer ce document ?', body: 'Votre médecin ne le verra plus. Vous pourrez le remettre depuis « Documents supprimés ».', confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${USER.patient_id}/documents/${id}`, 'DELETE');
  if (!res.ok) { toast(res.error || "Le document n'a pas pu être supprimé.", 'error'); return; }
  showView('mes-documents');
  showUndoToast('Document supprimé', async () => { await api(`/api/portal/documents/${id}/restore`, 'POST'); showView('mes-documents'); });
}
async function ppViewDoc(id) {
  const live = navToken('pp-dialog'), d = await api(`/api/patients/${USER.patient_id}/documents/${id}`);
  if (!live()) return;
  const b64 = (d?.image_b64 || '').replace(/^data:[^,]*,/, '');
  if (!b64) { toast(d?.error || "Ce document ne s'ouvre pas.", 'error'); return; }
  const mime = [['JVBER', 'application/pdf'], ['iVBOR', 'image/png'], ['R0lG', 'image/gif'], ['UklG', 'image/webp'], ['/9j', 'image/jpeg']].find(([h]) => b64.startsWith(h))?.[1];
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), x => x.charCodeAt(0))], { type: mime || 'application/octet-stream' }));
  const name = d.description || `document-${id}`;
  showModal(stripEmoji(d.type) || 'Document', mime?.startsWith('image/')
    ? `<img class="doc-full" src="${url}" alt="${escA(stripEmoji(d.type))}, envoyé le ${fmtDate(d.date)}">`
    : `<p class="help-lead">${escH(name)}</p><div class="btn-group">${mime ? `<a class="btn" href="${url}" target="_blank" rel="noopener">${icon('external', 18)}Ouvrir</a>` : ''}<a class="btn" href="${url}" download="${escA(name)}">${icon('download', 18)}Télécharger</a></div>`, null, { size: 'lg' });
  setTimeout(() => URL.revokeObjectURL(url), 600000);
}

// ── Questions ──
async function renderMesQuestions(c) {
  c.classList.add('portal');
  _resetRecorder();
  const questions = await api(`/api/patients/${USER.patient_id}/questions`);
  const head = _ppHead('Questions au médecin', 'Une question sur votre traitement ou votre opération ? Écrivez-la, ou dites-la avec le micro.');
  if (!Array.isArray(questions)) { c.innerHTML = head + _ppError('Vos questions'); return; }
  c.innerHTML = `${head}
    <section class="section">
      ${composerHTML({ id: 'newQuestion', label: 'Votre question', rows: 3, placeholder: 'Par exemple : dois-je continuer mes gouttes ?' })}
      <div class="set-actions spaced"><button type="button" class="btn btn-primary" id="ppAskBtn" onclick="ppAsk()">Envoyer ma question</button></div>
      <p class="muted spaced">Ce n'est pas un service d'urgence. Si votre vue baisse d'un coup, appelez le 15 ou le 112.</p>
    </section>
    <section class="section"><h2 class="section-title">Mes questions</h2>
      <div id="questionsListPatient">${questions.map(_patientQuestionCard).join('') || '<p class="muted">Vous n\'avez pas encore posé de question.</p>'}</div>
    </section>`;
  keepDraft('newQuestion', 'question');
}
function _patientQuestionCard(q) {
  const audio = (has, kind, label) => has ? `<audio controls preload="none" src="/api/questions/${escA(q.id)}/audio/${kind}" aria-label="${label}"></audio>` : '';
  return `<article class="qa" id="qcard-${escA(q.id)}">
    <div class="qa-head"><span>${escH(fmtWhen(q.date))}</span>${q.statut === 'en_attente' ? '<span class="status status-warn">En attente de réponse</span>' : `<span class="status status-ok">${icon('check', 16)}Le médecin a répondu</span>`}</div>
    ${q.question ? `<p class="qa-q">${escH(q.question)}</p>` : ''}${audio(q.has_question_audio, 'question', 'Écouter ma question')}
    ${q.statut === 'répondu' ? `<div class="qa-a"><h3>Réponse${q.repondu_par ? ` de ${escH(drLabel(q.repondu_par))}` : ' du médecin'}</h3>${q.reponse ? `<p>${escH(q.reponse)}</p>` : ''}${audio(q.has_reponse_audio, 'reponse', 'Écouter la réponse')}</div>` : ''}
    ${q.statut === 'en_attente' ? `<button type="button" class="btn btn-sm btn-danger" onclick="deletePatientQuestion('${escA(q.id)}')">Supprimer ma question</button>` : ''}
  </article>`;
}
async function ppAsk() {
  const text = _composerText('newQuestion'), btn = _byId('ppAskBtn');
  if (text === null) return;
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  const res = await sendWithAudio(`/api/patients/${USER.patient_id}/questions`, 'question', text);
  btn.removeAttribute('aria-busy');
  if (!res.ok) { toast(res.error || "Votre question n'a pas pu être envoyée.", 'error'); return; }
  clearDraft('question');
  toast('Question envoyée à votre médecin');
  if (btn.isConnected) showView('mes-questions');
}
async function deletePatientQuestion(qid) {
  if (!await confirmDialog({ title: 'Supprimer cette question ?', body: "Le médecin n'y a pas encore répondu.", confirmLabel: 'Supprimer', danger: true })) return;
  const res = await api(`/api/patients/${USER.patient_id}/questions/${qid}`, 'DELETE');
  if (!res.ok) { toast(res.error || "La question n'a pas pu être supprimée.", 'error'); return; }
  toast('Question supprimée');
  showView('mes-questions');
}
