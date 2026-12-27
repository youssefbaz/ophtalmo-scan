// ─── DOSSIER PATIENT : EN-TÊTE ET ONGLET « EXAMEN » ───────────────────────────
// Règles visuelles : DESIGN.md. OD toujours à gauche, OG toujours à droite.
// _dp garde l'état du dossier ouvert : un rechargement après une écriture revient
// au même onglet et à la même visite.

const TONUS_ELEVE = 21; // mmHg
const DP_EYES = ['OD', 'OG'];
const DP_EYE_NAMES = { OD: 'œil droit', OG: 'œil gauche', ODG: 'les deux yeux' };
const DP_KINDS = { fundus: 'Rétinographie', oct: 'OCT', autre: 'Autres examens' };
let _dp = null;

// ── Lecture et mise en forme ──────────────────────────────────────────────────
function parseAV(s) {
  const v = String(s ?? '').replace(/,/g, '.');
  const m = v.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+)/);
  if (m) return +m[2] ? parseFloat(m[1]) / parseFloat(m[2]) : null;
  const n = /^\s*\d/.test(v) ? parseFloat(v) : NaN;
  return isNaN(n) ? null : n;
}
function parseIOP(s) {
  const n = parseFloat(String(s ?? '').replace(',', '.'));
  return isNaN(n) ? null : n;
}
const dpDay = d => new Date(`${String(d || '').slice(0, 10)}T00:00:00`);
const dpDate = d => { const x = dpDay(d); return isNaN(x) ? '' : x.toLocaleDateString('fr-FR'); };
/** Date à venir, sur une ligne : l'année n'est écrite que si elle peut prêter à confusion. */
function dpDateLong(d) {
  const far = dpDays(todayISO(), d) > 300;
  const s = dpDay(d).toLocaleDateString('fr-FR', { weekday: far ? 'short' : 'long', day: 'numeric', month: far ? 'short' : 'long', ...(far ? { year: 'numeric' } : {}) });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const dpDays = (a, b) => Math.round((dpDay(b) - dpDay(a)) / 86400000);
const dpPlural = (n, word, many) => `${n} ${n > 1 ? (many || `${word}s`) : word}`;
/** Le nom du médecin est enregistré « Martin », « Dr. Martin » ou « Jean Martin ». */
function dpDoctor(name) { const n = String(name || '').replace(/^dr\.?\s*/i, '').trim(); return n ? `Dr ${n}` : ''; }
/** Virgule décimale et vrai signe moins : « -0.50 » devient « −0,50 ». */
const dpNum = v => String(v ?? '').trim().replace(/(\d)\.(\d)/g, '$1,$2').replace(/^-/, '−');
const dpName = (p = window._currentPatient || {}) => `${p.prenom || ''} ${p.nom || ''}`.trim();
const dpNone = '<span class="muted" aria-label="Non mesuré">–</span>';

function dpRefraction(h, eye) {
  const r = k => h[`refraction_${eye.toLowerCase()}_${k}`];
  if (!r('sph') && !r('cyl')) return '';
  const cyl = r('cyl') ? `${dpNum(r('cyl'))}${r('axe') ? ` à ${dpNum(r('axe'))}°` : ''}` : '';
  return r('sph') ? dpNum(r('sph')) + (cyl ? ` (${cyl})` : '') : `(${cyl})`;
}
const dpIop = v => (parseIOP(v) > TONUS_ELEVE ? `<span class="is-high">${escH(dpNum(v))} élevé</span>` : escH(dpNum(v)));

const dpBorn = p => `${{ F: 'née', M: 'né' }[p.sexe] || 'né(e)'} le ${dpDate(p.ddn)}`;
/** Prochain rendez-vous encore à venir, à l'heure près. */
function dpNextRdv() {
  const n = new Date(), now = `${todayISO()} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`, at = r => `${r.date} ${r.heure || '23:59'}`;
  return _dp.patient.rdv.filter(r => !['annulé', 'refusé', 'terminé'].includes(r.statut) && at(r) >= now).sort((a, b) => at(a).localeCompare(at(b)))[0];
}
/** Injections du jour que le texte du traitement ne dit pas déjà (médicament et œil). */
const dpIvtText = v => _dp.ivt.filter(i => i.date === v.date && !(_norm(v.traitement).includes(_norm(i.medicament)) && new RegExp(`\\b${i.oeil}\\b`).test(v.traitement)))
  .map(i => `${i.medicament} ${dpDose(i.dose)}, ${i.oeil} n° ${i.numero}`).join('\n');

/** _dp.visits : de la plus ancienne à la plus récente ; le même jour, dans l'ordre de saisie. */
const dpVisit = () => _dp.visits.find(v => v.id === _dp.visit) || _dp.visits[_dp.visits.length - 1] || null;

// ── Images ────────────────────────────────────────────────────────────────────
const dpImgUrl = id => `/api/patients/${encodeURIComponent(_dp.pid)}/documents/${encodeURIComponent(id)}/image`;
function dpKind(doc) {
  const t = _norm(doc.type);
  return /\boct\b/.test(t) ? 'oct' : /retino|fond d|angio|autofluo|fundus/.test(t) ? 'fundus' : 'autre';
}
/** Affichable dans une balise img. Les fichiers anciens n'ont pas de type : on se fie au nom. */
function dpIsPicture(doc) {
  return !!doc.has_image && (doc.mime ? doc.mime.startsWith('image/') : !/\.(pdf|dcm)$/i.test(doc.description || ''));
}
const dpHasEye = (doc, eye) => doc.oeil === eye || doc.oeil === 'ODG';
const dpEyeLabel = doc => (doc.oeil === 'ODG' ? 'OD et OG' : doc.oeil || '');
/** Images utilisables dans l'examen : œil connu, et validées si le patient les a envoyées. */
function _dpExamImages() {
  return [..._dp.patient.imagerie, ..._dp.docs.filter(d => d.valide)]
    .filter(d => dpIsPicture(d) && d.oeil).map(d => ({ ...d, kind: dpKind(d) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
/**
 * Image d'un œil pour la visite choisie : celle du jour, sinon la plus proche avant.
 * Pour la dernière visite sans image du jour, une image plus récente est prise aussi. La date
 * est toujours écrite sur l'image quand ce n'est pas celle de la visite.
 */
function _dpPick(kind, eye) {
  const v = dpVisit(), last = !v || v === _dp.visits[_dp.visits.length - 1];
  const list = _dp.images.filter(d => d.kind === kind && dpHasEye(d, eye) && (last || d.date <= v.date));
  if (!list.length) return null;
  const same = v && list.filter(d => d.date === v.date);
  const img = same?.length ? same[same.length - 1] : list[list.length - 1];
  return { img, others: list.filter(d => d.date === img.date).length - 1 };
}

/** Image faite après la dernière visite et pas encore affichée : on la signale. */
function _dpNewerImage() {
  const v = dpVisit(), last = _dp.images[_dp.images.length - 1];
  if (!v || v !== _dp.visits[_dp.visits.length - 1] || !last || last.date <= v.date) return '';
  if (DP_EYES.some(e => _dpPick(last.kind, e)?.img.date === last.date)) return '';
  return `<p class="dp-pad dp-note">Image plus récente : ${escH(last.type)} ${dpEyeLabel(last)} du ${dpDate(last.date)}. <button type="button" class="link" data-do="view" data-id="${escA(last.id)}">Voir</button></p>`;
}

// ── En-tête ───────────────────────────────────────────────────────────────────
function _dpHeader() {
  const p = _dp.patient, age = _ptAge(p.ddn), join = v => (Array.isArray(v) ? v : []).filter(Boolean).map(escH).join(', ');
  const doctor = MEDECINS.find(m => m.id === p.medecin_id);
  const facts = [
    p.ddn ? `${age !== null ? `${age} ans, ` : ''}${dpBorn(p)}` : 'Date de naissance non renseignée',
    `Dossier ${escH(p.id)}`,
    join(p.antecedents) || 'Aucun antécédent renseigné',
    p.date_chirurgie ? `${escH(p.type_chirurgie || 'Opération')}, ${p.sexe === 'F' ? 'opérée' : 'opéré'} le ${dpDate(p.date_chirurgie)}` : '',
    doctor && doctor.id !== USER.id ? `Suivi par ${escH(dpDoctor(doctor.nom))}` : '',
  ].filter(Boolean).join('. ');
  const allergies = join(p.allergies);
  const counts = {
    hist: p.historique_total ?? p.historique.length, ivt: _dp.ivt.length, media: p.imagerie.length + _dp.docs.length,
    ordo: p.ordonnances.length, rdvp: p.rdv.length, qst: _dp.questions.filter(q => q.statut === 'en_attente').length,
  };
  const late = _dpLateSteps().length;
  const tabs = [['exam', 'Examen'], ['hist', 'Consultations'], ['ivt', 'Injections'], ['media', 'Imagerie'], ['ordo', 'Ordonnances'], ['rdvp', 'Rendez-vous'], ['suivi', 'Post-opératoire'], ['qst', 'Questions']];
  // Au téléphone, Ordonnance et Rendez-vous passent dans le menu : une seule rangée de boutons.
  const item = (ic, label, act, cls = '') => `<button type="button" class="menu-item ${cls}" data-do="${act}">${icon(ic)}${label}</button>`;
  return `
  <header class="page-head">
    <div class="page-head-row">
      <div class="page-head-text">
        <h1 class="page-title">${escH(dpName(p))}</h1>
        <p class="page-meta">${facts}. ${allergies ? `<strong class="alert-text">Allergie : ${allergies}.</strong>` : 'Aucune allergie renseignée.'}</p>
      </div>
      <div class="page-actions dp-actions">
        <button type="button" class="btn dp-desk" data-do="addOrdo">${icon('file', 15)}Ordonnance</button>
        <button type="button" class="btn dp-desk" data-do="addRdv">${icon('calendar', 15)}Rendez-vous</button>
        <details class="menu">
          <summary class="btn btn-icon" aria-label="Autres actions" title="Autres actions">${icon('dots', 15)}</summary>
          <div class="menu-list">
            ${item('file', 'Nouvelle ordonnance', 'addOrdo', 'dp-phone')}${item('calendar', 'Nouveau rendez-vous', 'addRdv', 'dp-phone')}
            ${item('image', 'Ajouter des images', 'addImages')}
            ${item('syringe', 'Ajouter une injection', 'addIvt')}
            ${item('mail', 'Envoyer un message', 'message')}
            ${item('sparkle', "Ouvrir l'assistant", 'assistant')}
            <hr>
            ${item('edit', 'Modifier la fiche', 'editPatient')}
            ${item('user', 'Changer de médecin', 'assign')}
            ${p.date_chirurgie ? item('scissors', "Modifier l'opération", 'editSurgery') + item('x', "Retirer l'opération", 'removeSurgery') : item('scissors', 'Ajouter une opération', 'addSurgery')}
            <hr>
            ${item('download', 'Télécharger la fiche PDF', 'pdf')}
            ${item('print', 'Imprimer le résumé', 'printSummary')}
            ${item('external', 'Exporter sans le nom (JSON)', 'exportAnon')}
            <hr>
            ${_dp.account.has_account ? item('link', 'Copier le lien du portail', 'portalLink') : item('user-plus', 'Créer un compte patient', 'createAccount') + (p.email ? item('send', 'Envoyer une invitation', 'invite') : '')}
            <hr>
            ${item('trash', 'Supprimer le patient', 'deletePatient', 'danger')}
          </div>
        </details>
        <button type="button" class="btn btn-primary" data-do="addConsult">${icon('plus', 15)}Nouvelle consultation</button>
      </div>
    </div>
    <nav class="tabs" aria-label="Sections du dossier">
      ${tabs.map(([id, label]) => `<button type="button" class="tab-btn${id === _dp.tab ? ' active' : ''}" data-tab="${id}" data-do="tab" data-id="${id}"${id === _dp.tab ? ' aria-current="true"' : ''}>${label}${counts[id] ? `<span class="tab-count">${counts[id]}</span>` : ''}${id === 'suivi' && late ? `<span class="tab-count alert-text">${late} en retard</span>` : ''}</button>`).join('')}
    </nav>
  </header>`;
}

const _dpLateSteps = () => _dp.suivi.filter(s => s.statut === 'a_faire' && s.date_prevue < todayISO());

// ── Onglet Examen ─────────────────────────────────────────────────────────────
function _dpExamTab() {
  const v = dpVisit(), hasViewer = _dp.images.length > 0;
  if (!v && !hasViewer) return `<div class="split"><div class="split-main">${_dpFirstVisit()}</div><aside class="split-side">${_dpSide()}</aside></div>`;
  const metrics = hasViewer ? [_dp.metric] : ['acuite', 'tension'];
  return `<div class="split dp-exam">
    <div class="split-main">
      ${_dpLateNotice()}
      <div id="dpNow">${_dpNow()}</div>
      ${_dp.visits.length > 1 ? metrics.map((m, i) => _dpTrendSection(m, hasViewer, i)).join('') : ''}
      ${_dpSoloVisit() ? `<div class="dp-solo">${_dpVisitText(v)}</div>` : ''}
      ${_dp.visits.length === 1 ? '<p class="muted dp-pad dp-gap">Les courbes apparaissent à partir de la deuxième visite.</p>' : ''}
    </div>
    <aside class="split-side" id="dpSide">${_dpSide()}</aside>
  </div>`;
}

function _dpLateNotice() {
  const late = _dpLateSteps();
  if (!late.length) return '';
  const s = late[late.length - 1], days = dpDays(s.date_prevue, todayISO());
  return `<div class="notice notice-alert">${icon('alert')}<div><strong>${late.length > 1 ? `${late.length} contrôles post-opératoires en retard.` : 'Contrôle post-opératoire en retard.'}</strong> Dernier prévu : ${escH(_suiviLabel(s.etape))}, le ${dpDate(s.date_prevue)}, il y a ${dpPlural(days, 'jour')}.</div><button type="button" class="btn btn-sm" data-do="tab" data-id="suivi">Voir le suivi</button></div>`;
}

/** Images et mesures de la visite choisie. */
function _dpNow() {
  const v = dpVisit(), noEye = [..._dp.patient.imagerie, ..._dp.docs].filter(d => dpIsPicture(d) && !d.oeil).length;
  const toSort = noEye ? `<p class="muted dp-pad dp-note">${dpPlural(noEye, 'image')} sans œil indiqué. <button type="button" class="link" data-do="sortImages">Préciser l'œil</button></p>` : '';
  if (_dp.images.length) return _dpViewer(v) + _dpNewerImage() + toSort + (v ? _dpMeasures(v) : '<p class="muted dp-pad dp-gap">Aucune mesure : ce patient n\'a pas encore de consultation.</p>');
  return `
    <div class="section-head"><h2 class="section-title">Examen du ${dpDate(v.date)}</h2><button type="button" class="btn btn-quiet btn-sm" data-do="addImages">${icon('image', 14)}Ajouter des images</button></div>
    ${toSort}<div class="dp-lead">${_dpMeasures(v)}</div>`;
}

function _dpViewer(v) {
  const present = Object.keys(DP_KINDS).filter(k => _dp.images.some(d => d.kind === k));
  const modes = present.includes('fundus') && present.includes('oct') ? ['both', ...present] : present;
  const mode = modes.includes(_dp.mode) ? _dp.mode : modes[0];   // le choix du médecin n'est pas perdu si un type manque un moment
  const rows = (mode === 'both' ? ['fundus', 'oct'] : [mode]).map(k => [k, ...DP_EYES.map(e => _dpPick(k, e))]).filter(r => r[1] || r[2]);
  const newest = _dp.images[_dp.images.length - 1].date, day = v ? v.date : newest;

  // Une image des deux yeux dans la visionneuse : chaque rangée porte alors ses propres étiquettes.
  const every = rows.some(r => r.slice(1).some(x => x?.img.oeil === 'ODG'));
  const cell = (kind, pick, eye, first, wide) => {
    const name = pick ? dpEyeLabel(pick.img) : eye;
    const label = first || every ? `<span class="viewer-label">${name}</span>` : '';
    if (!pick) {
      const later = _dp.images.find(d => d.kind === kind && dpHasEye(d, eye));
      const what = kind === 'autre' ? "Pas d'autre examen" : kind === 'oct' ? "Pas d'OCT" : 'Pas de rétinographie';
      return `<div class="viewer-eye">${label}<div class="viewer-empty">${what} ${eye}${later ? ` à cette date.<br>Première image le ${dpDate(later.date)}.` : ''}</div></div>`;
    }
    const { img, others } = pick;
    const notes = [img.date !== day ? `Image du ${dpDate(img.date)}` : '', kind === 'autre' ? img.type : '', others ? `et ${dpPlural(others, 'autre')} ce jour-là` : ''].filter(Boolean).join(', ');
    return `<div class="viewer-eye${wide ? ' dp-wide' : ''}">${label}<button type="button" class="dp-open" data-do="view" data-id="${escA(img.id)}" aria-label="Voir l'image entière : ${escA(img.type)} ${name}, ${dpDate(img.date)}" title="Voir l'image entière"><img class="dp-img${kind === 'autre' ? '' : ' dp-crop'}" data-id="${escA(img.id)}" data-kind="${kind}" src="${dpImgUrl(img.id)}" alt="${escA(img.type)}, ${name}, ${dpDate(img.date)}"></button>${notes ? `<span class="dp-when">${escH(notes)}</span>` : ''}</div>`;
  };
  const body = rows.map(([kind, od, og], i) => `<div class="viewer-eyes dp-row dp-row-${kind}">${od && og && od.img.id === og.img.id ? cell(kind, od, 'OD', !i, true) : cell(kind, od, 'OD', !i) + cell(kind, og, 'OG', !i)}</div>`).join('')
    || `<div class="viewer-empty dp-before">Aucune image à cette date ni avant.<br>Première image le ${dpDate(_dp.images[0].date)}.</div>`;
  const names = { both: 'Les deux', ...DP_KINDS };
  return `
  <section class="viewer dp-viewer" data-mode="${mode}" aria-label="Images des deux yeux">
    <div class="viewer-bar"><span>${v ? 'Examen' : 'Images'} du <strong>${dpDate(day)}</strong></span>
      <div class="viewer-tools">
        ${modes.length > 1 ? modes.map(m => `<button type="button" class="viewer-btn" data-do="mode" data-id="${m}" aria-pressed="${m === mode}">${names[m]}</button>`).join('') : `<span class="dp-only">${names[modes[0]]}</span>`}
        <button type="button" class="viewer-btn" data-do="addImages" aria-label="Ajouter des images" title="Ajouter des images">${icon('plus', 15)}</button>
      </div></div>
    ${body}
  </section>`;
}

/** Dernière valeur connue avant une visite : { value, date, direct } ou null. */
function _dpBefore(v, read) {
  const i = _dp.visits.indexOf(v);
  for (let k = i - 1; k >= 0; k--) { const value = read(_dp.visits[k]); if (value) return { value, date: _dp.visits[k].date, direct: k === i - 1 }; }
  return null;
}

function _dpMeasures(v) {
  const block = eye => {
    const e = eye.toLowerCase();
    const one = (label, read, show, cls = '', before = escH) => {
      const value = read(v), prev = _dpBefore(v, read);
      const prevTxt = prev ? `<span class="prev">avant ${before(prev.value)}${prev.direct && value ? '' : `<br>le ${dpDate(prev.date)}`}</span>` : '';
      const long = !cls && String(value || '').length > 6 ? 'dp-long' : cls;
      return `<div class="measure"><dt>${label} ${eye}</dt><dd class="${long}">${value ? show(value) : dpNone}${prevTxt}</dd></div>`;
    };
    return `<dl class="measures-eye">
      ${one('Acuité', h => dpNum(h[`acuite_${e}`]), escH)}
      ${one('Tonus', h => dpNum(h[`tension_${e}`]), x => (parseIOP(x) > TONUS_ELEVE ? `<span class="is-high">${escH(x)} <span class="dp-high">élevé</span></span>` : `${escH(x)}${parseIOP(x) !== null ? ' <span class="unit">mmHg</span>' : ''}`), '', dpIop)}
      ${one('Réfraction', h => dpRefraction(h, eye), escH, 'measure-text')}
    </dl>`;
  };
  return `<section class="measures dp-measures" aria-label="Mesures">${DP_EYES.map(block).join('')}</section>`;
}

// ── Cadrage des images dans l'examen ──────────────────────────────────────────
// Un appareil laisse de larges bords noirs autour de la rétine. Ici on les retire pour
// que la rétine remplisse sa case. L'image entière reste à un clic, en plein écran.
// Champs visuels et autres examens, qui portent du texte, ne sont jamais recadrés.

/** Zone utile d'une image, en fractions de sa taille : { x, y, w, h }. */
function _dpContentBox(im) {
  const full = { x: 0, y: 0, w: 1, h: 1 }, W = 160, H = Math.max(1, Math.round(160 * im.naturalHeight / im.naturalWidth));
  try {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data, rows = new Float32Array(H), cols = new Float32Array(W);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, l = Math.max(px[i], px[i + 1], px[i + 2]); rows[y] += l / W; cols[x] += l / H; }
    const span = a => { const t = Math.max(...a) * .3; let i = 0, j = a.length - 1; while (i < j && a[i] < t) i++; while (j > i && a[j] < t) j--; return [i / a.length, (j - i + 1) / a.length]; };
    const [y, h] = span(rows), [x, w] = span(cols);
    return w < .3 || h < .3 ? full : { x, y, w, h };   // image très sombre ou inhabituelle : on n'y touche pas
  } catch { return full; }
}
function _dpFit(im) {
  const cell = im.parentElement, W = cell.clientWidth, H = cell.clientHeight;
  if (!W || !im.naturalWidth) return;
  const b = _dp.boxes[im.dataset.id] ||= _dpContentBox(im), iw = im.naturalWidth, ih = im.naturalHeight;
  const sx = W / (b.w * iw), sy = H / (b.h * ih);
  // Rétine ronde : elle peut dépasser de 8 % en haut et en bas. Coupe OCT : rien ne dépasse.
  let s = im.dataset.kind === 'fundus' ? Math.min(Math.max(sx, sy), Math.min(sx, sy) * 1.19) : Math.min(sx, sy);
  if (iw * s > W * .97 && iw * s < W) s = W / iw;   // pas de liseré d'un pixel
  // Centré sur la zone utile, sans laisser de vide tant que l'image a de quoi remplir la case.
  const at = (size, box, mid) => { const p = box / 2 - mid * size; return size >= box ? Math.min(0, Math.max(box - size, p)) : (box - size) / 2; };
  Object.assign(im.style, { width: `${iw * s}px`, height: `${ih * s}px`, left: `${at(iw * s, W, b.x + b.w / 2)}px`, top: `${at(ih * s, H, b.y + b.h / 2)}px` });
  im.classList.add('is-fit');
}
document.addEventListener('load', e => { if (e.target.matches?.('img.dp-crop')) _dpFit(e.target); }, true);
addEventListener('resize', () => document.querySelectorAll('img.dp-crop').forEach(im => im.complete && _dpFit(im)));

// ── Colonne de droite ─────────────────────────────────────────────────────────
/** Une seule visite et pas d'image : le texte de la visite prend la place des courbes. */
const _dpSoloVisit = () => _dp.visits.length === 1 && !_dp.images.length;
function _dpVisitText(v) {
  const row = (label, value) => (value ? `<div><dt>${label}</dt><dd>${escH(value)}</dd></div>` : '');
  const details = row('Diagnostic', v.diagnostic) + row('Traitement', v.traitement) + row('Injection', dpIvtText(v)) + row('Segment antérieur', v.segment_ant) + row('Notes', v.notes);
  return `<section class="section">
      <h2 class="section-title dp-side-title">${escH(v.motif || 'Consultation')}</h2>
      <p class="muted">${dpDate(v.date)}${v.medecin ? `, ${escH(dpDoctor(v.medecin))}` : ''}</p>
      ${details ? `<dl class="dl dp-gap">${details}</dl>` : '<p class="muted dp-gap">Ni diagnostic, ni traitement, ni note pour cette visite.</p>'}
      <div class="btn-group dp-gap">
        <button type="button" class="btn" data-do="editConsult" data-id="${escA(v.id)}">Modifier</button>
        <button type="button" class="btn" data-do="report" data-id="${escA(v.id)}">${icon('sparkle', 15)}Compte-rendu IA</button>
      </div>
    </section>`;
}
function _dpSide() {
  const p = _dp.patient, v = dpVisit(), today = todayISO(), next = dpNextRdv();
  return `
    ${v && !_dpSoloVisit() ? _dpVisitText(v) : ''}
    <section class="section">
      <h2 class="section-title">Prochain rendez-vous</h2>
      ${next ? `<p><span class="dp-line">${next.date === today ? "Aujourd'hui" : dpDateLong(next.date)} à ${escH(next.heure)}</span><br>${escH(_normRdvType(next.type))}</p>
        <p class="dp-tight">${statusHTML(next.statut)}${next.urgent ? ' <span class="status status-alert">Urgent</span>' : ''}</p>
        <button type="button" class="btn dp-act" data-do="editRdv" data-id="${escA(next.id)}">Déplacer</button>`
      : `<p class="muted">Aucun rendez-vous à venir.</p><button type="button" class="btn dp-act" data-do="addRdv">Planifier</button>`}
    </section>
    <section class="section">
      <h2 class="section-title">Contact</h2>
      ${p.telephone || p.email ? `<p>${[p.telephone ? `<a class="link" dir="ltr" href="tel:${escA(p.telephone.replace(/[^\d+]/g, ''))}">${escH(p.telephone)}</a>` : '', p.email ? `<a class="link dp-mail" title="${escA(p.email)}" href="mailto:${escA(p.email)}">${escH(p.email)}</a>` : ''].filter(Boolean).join('<br>')}</p>` : '<p class="muted">Ni téléphone ni e-mail.</p>'}
      <button type="button" class="btn dp-act" data-do="message">Envoyer un message</button>
    </section>`;
}
const dpDose = d => dpNum(d).replace(/(\d)\s*(mg|µg|ml)/i, '$1 $2');

// ── Première visite ───────────────────────────────────────────────────────────
function _dpFirstVisit() {
  const p = _dp.patient, r = p.rdv.find(x => x.date === todayISO() && !['annulé', 'terminé'].includes(x.statut));
  const list = v => (v || []).filter(Boolean).map(escH).join(', ');
  const line = (title, value, empty, act, verb) => `<li class="list-row"><div class="list-main"><div class="list-title">${title}</div><div class="list-sub">${value || empty}</div></div><div class="list-end"><button type="button" class="btn btn-sm" data-do="${act}">${value ? 'Modifier' : verb}</button></div></li>`;
  return `
    <h2 class="section-title dp-first-title">Première visite</h2>
    <p class="muted dp-first-text">${r ? `${escH(_normRdvType(r.type))} aujourd'hui à ${escH(r.heure)}. ` : ''}Ce dossier ne contient encore aucun examen. Les mesures des deux yeux, les images et les courbes s'afficheront ici après la première consultation.</p>
    <h3 class="section-title">À compléter avec le patient</h3>
    <ul class="list">
      ${line('Allergies', list(p.allergies), 'Non renseignées', 'editPatient', 'Compléter')}
      ${line('Antécédents', list(p.antecedents), 'Non renseignés', 'editPatient', 'Compléter')}
      ${line('Téléphone et e-mail', [p.telephone, p.email].filter(Boolean).map(escH).join(', '), 'Non renseignés', 'editPatient', 'Compléter')}
      ${line('Images et comptes-rendus apportés', _dp.patient.imagerie.length || _dp.docs.length ? dpPlural(_dp.patient.imagerie.length + _dp.docs.length, 'document') : '', 'Aucun document', _dp.patient.imagerie.length || _dp.docs.length ? 'sortImages' : 'addImages', 'Ajouter')}
    </ul>`;
}

// ── Courbes ───────────────────────────────────────────────────────────────────
const DP_METRICS = {
  acuite: { title: 'Acuité', parse: parseAV, ticks: () => [[0, '0'], [.5, '5/10'], [1, '10/10']], range: vals => [0, Math.max(1, ...vals)] },
  tension: { title: 'Tonus', parse: parseIOP, ticks: () => [[10, '10'], [TONUS_ELEVE, '21'], [30, '30']], range: vals => [Math.min(5, ...vals), Math.max(30, ...vals)] },
};

function _dpTrendSection(metric, withSwitch, i) {
  const eyes = DP_EYES.filter(e => _dp.ivt.some(x => x.oeil === e && x.date >= _dp.visits[0].date));
  const hint = _dp.images.length ? 'Choisir une visite pour revoir ses images.' : 'Choisir une visite pour la relire.';
  return `
  <section class="section dp-trend" data-metric="${metric}" aria-label="Évolution">
    <div class="section-head dp-pad">
      <h2 class="section-title">${withSwitch ? 'Évolution' : metric === 'tension' ? 'Tonus, en mmHg' : DP_METRICS[metric].title}</h2>
      <span class="muted dp-read" hidden></span>
      ${i ? '' : `<span class="muted dp-hint">${hint}${eyes.length ? ` <span class="dp-key"><i></i>Injection ${eyes.join(' et ')}</span>` : ''}</span>`}
      ${withSwitch ? `<div class="seg" role="group" aria-label="Mesure affichée">${Object.entries(DP_METRICS).map(([k, m]) => `<button type="button" data-do="metric" data-id="${k}" aria-pressed="${k === metric}">${m.title}</button>`).join('')}</div>` : ''}
    </div>
    <div class="dp-chart eyes">
      <svg class="dp-axis" aria-hidden="true"></svg>
      <div class="dp-scroll" tabindex="-1"><div class="dp-plot">
        <div class="dp-cols" role="group" aria-label="Visites">${_dpColumns(metric)}</div>
        <svg class="dp-lines" aria-hidden="true"></svg>
      </div></div>
      <svg class="dp-ends" aria-hidden="true"></svg>
    </div>
  </section>`;
}

function _dpColumns(metric) {
  const sel = dpVisit();
  return _dp.visits.map((v, i) => {
    const y = v.date.slice(0, 4), showYear = !i || _dp.visits[i - 1].date.slice(0, 4) !== y;
    const ivt = _dp.ivt.filter(x => x.date === v.date).map(x => x.oeil);
    const label = `Visite du ${dpDate(v.date)}, ${DP_METRICS[metric].title.toLowerCase()} OD ${v[`${metric}_od`] || 'non mesuré'}, OG ${v[`${metric}_og`] || 'non mesuré'}${ivt.length ? `, injection ${ivt.join(' et ')}` : ''}`;
    return `<button type="button" class="dp-col" data-do="visit" data-id="${escA(v.id)}" aria-pressed="${v === sel}" tabindex="${v === sel ? 0 : -1}" aria-label="${escA(label)}"><span>${dpDay(v.date).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</span><span class="dp-year">${showYear ? y : '\u00a0'}</span></button>`;
  }).join('');
}

/** Œil mis en avant : celui qui reçoit les injections, sinon celui nommé par le dernier diagnostic, sinon aucun choix clinique : OG. */
function _dpFollowedEye() {
  const n = e => _dp.ivt.filter(i => i.oeil === e).length;
  if (n('OD') !== n('OG')) return n('OD') > n('OG') ? 'OD' : 'OG';
  const txt = `${_dp.visits[_dp.visits.length - 1]?.diagnostic || ''} ${_dp.patient.type_chirurgie || ''}`;
  return /\bOD\b/.test(txt) && !/\bOG\b/.test(txt) ? 'OD' : 'OG';
}

/** Trace les courbes en pixels réels ; rappelé par ResizeObserver et à chaque choix de visite. */
function _dpDraw(section) {
  const M = DP_METRICS[section.dataset.metric], key = section.dataset.metric, cols = section.querySelector('.dp-cols'), W = cols.offsetWidth;
  if (!W) return;
  const H = section.querySelector('.dp-axis').clientHeight, top = 12, bottom = H - 12, n = _dp.visits.length, step = W / n, x = i => (i + .5) * step;
  const pts = Object.fromEntries(DP_EYES.map(e => [e, _dp.visits.map((v, i) => ({ i, v: M.parse(v[`${key}_${e.toLowerCase()}`]), raw: v[`${key}_${e.toLowerCase()}`] })).filter(p => p.v !== null)]));
  const [lo, hi] = M.range([...pts.OD, ...pts.OG].map(p => p.v)), y = v => bottom - (v - lo) / (hi - lo) * (bottom - top);
  const ticks = M.ticks(), main = _dpFollowedEye(), sel = _dp.visits.indexOf(dpVisit());
  const isLimit = v => key === 'tension' && v === TONUS_ELEVE;
  section.querySelector('.dp-axis').innerHTML = ticks.map(([v, l]) => `<text x="40" y="${y(v) + 4.5}" text-anchor="end"${isLimit(v) ? ' class="dp-limit-txt"' : ''}>${l}</text>`).join('');

  // Position d'une injection faite entre deux visites : entre leurs colonnes, selon la date.
  const at = d => {
    const V = _dp.visits, k = V.findIndex(v => v.date >= d);
    if (k === -1) return d === V[n - 1].date ? x(n - 1) : Math.min(W - 4, x(n - 1) + step * .3);
    if (!k || V[k].date === d) return V[k].date === d ? x(k) : null;
    return x(k - 1) + step * dpDays(V[k - 1].date, d) / Math.max(1, dpDays(V[k - 1].date, V[k].date));
  };
  const line = e => {
    const P = pts[e], cls = e === main ? 'dp-main' : 'dp-other';
    return `<g class="${cls}">${P.length > 1 ? `<path d="M${P.map(p => `${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('L')}"/>` : ''}${P.map(p => `<circle cx="${x(p.i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${p.i === sel ? 7 : 5}"${key === 'tension' && p.v > TONUS_ELEVE ? ' class="dp-over"' : ''}/>`).join('')}</g>`;
  };
  const svg = section.querySelector('.dp-lines');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `
    <path class="dp-grid" d="${ticks.filter(t => !isLimit(t[0])).map(([v]) => `M0 ${Math.round(y(v)) + .5}H${W}`).join('')}"/>
    ${key === 'tension' ? `<path class="dp-limit" d="M0 ${Math.round(y(TONUS_ELEVE)) + .5}H${W}"/>` : ''}
    ${_dp.ivt.map(i => at(i.date)).filter(v => v !== null).map(px => `<path class="dp-ivt" d="M${px.toFixed(1)} ${H - 7}V${H + 2}"/>`).join('')}
    ${line(main === 'OD' ? 'OG' : 'OD')}${line(main)}`;

  // Étiquettes en bout de courbe : écartées si les deux yeux ont presque la même valeur.
  const ends = DP_EYES.filter(e => pts[e].length).map(e => { const p = pts[e][pts[e].length - 1]; return { e, y: y(p.v), raw: dpNum(p.raw) }; }).sort((a, b) => a.y - b.y);
  if (ends.length === 2 && ends[1].y - ends[0].y < 18) { const mid = Math.min(bottom - 6, Math.max(top + 9, (ends[0].y + ends[1].y) / 2)); ends[0].y = mid - 9; ends[1].y = mid + 9; }
  section.querySelector('.dp-ends').innerHTML = ends.map(d => `<text x="8" y="${d.y + 4.5}" class="${d.e === main ? 'dp-main-txt' : ''}">${d.e} ${escH(d.raw.length > 6 ? `${d.raw.slice(0, 6)}…` : d.raw)}</text>`).join('');
}

function _dpWatchTrends(root) {
  _dp.ro?.disconnect();
  const sections = [...root.querySelectorAll('.dp-trend')];
  if (!sections.length) return;
  _dp.ro = new ResizeObserver(() => sections.forEach(s => s.isConnected && _dpDraw(s)));
  sections.forEach(s => {
    _dp.ro.observe(s.querySelector('.dp-cols'));
    _dpDraw(s);
    const box = s.querySelector('.dp-scroll'), on = s.querySelector('.dp-col[aria-pressed=true]');
    if (on && box.scrollWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - box.clientWidth + on.offsetWidth * 1.5;
    // Valeurs de la visite survolée : écrites à la place de l'aide, rien ne recouvre les mesures.
    const read = s.querySelector('.dp-read'), hint = s.querySelector('.dp-hint');
    const swap = on => { read.hidden = !on; if (hint) hint.hidden = on; };
    const show = e => {
      const b = e.target.closest('.dp-col');
      if (!b) return;
      const v = _dp.visits.find(x => x.id === b.dataset.id), k = s.dataset.metric, ivt = _dp.ivt.filter(i => i.date === v.date);
      read.innerHTML = `<strong>${dpDate(v.date)}</strong> ${DP_EYES.map(o => `${o} ${escH(dpNum(v[`${k}_${o.toLowerCase()}`])) || '–'}`).join(', ')}${ivt.length ? `. Injection ${ivt.map(i => `${escH(i.oeil)} n° ${i.numero}`).join(', ')}` : ''}`;
      swap(true);
    };
    const hide = () => swap(false);
    const area = s.querySelector('.dp-cols');
    area.addEventListener('mouseover', show); area.addEventListener('mouseleave', hide);
    area.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) show(e); }); area.addEventListener('focusout', hide);
  });
}

/** Change de visite : images, mesures, texte. Les courbes restent en place, le focus aussi. */
function dpSelectVisit(id) {
  _dp.visit = id;
  if (_dp.tab !== 'exam') return;
  document.getElementById('dpNow').innerHTML = _dpNow();
  document.getElementById('dpSide').innerHTML = _dpSide();
  document.querySelectorAll('.dp-col').forEach(b => { const on = b.dataset.id === id; b.setAttribute('aria-pressed', on); b.tabIndex = on ? 0 : -1; });
  document.querySelectorAll('.dp-trend').forEach(_dpDraw);
  _dpPreload();
}
/** Garde en mémoire les images des visites voisines : le passage d'une visite à l'autre est immédiat. */
function _dpPreload() {
  if (!_dp.images.length) return;
  const keep = _dp.visit, i = _dp.visits.indexOf(dpVisit()), ids = new Set();
  [i - 1, i + 1].forEach(k => {
    if (!_dp.visits[k]) return;
    _dp.visit = _dp.visits[k].id;
    ['fundus', 'oct'].forEach(kind => DP_EYES.forEach(e => { const p = _dpPick(kind, e); if (p) ids.add(p.img.id); }));
  });
  _dp.visit = keep;
  ids.forEach(id => { if (!_dp.cache[id]) (_dp.cache[id] = new Image()).src = dpImgUrl(id); });
}

document.addEventListener('keydown', e => {
  const b = e.target.closest?.('.dp-col');
  if (!b || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const all = [...b.parentElement.children], i = all.indexOf(b);
  const next = all[{ ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: all.length - 1 }[e.key]];
  if (!next) return;
  dpSelectVisit(next.dataset.id);
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
