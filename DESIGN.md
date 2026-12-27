# OphtalmoScan : règles d'interface

Tout écran suit ce fichier. Composants : `static/css/ui.css`. Icônes : `static/js/icons.js`. Fonctions : `static/js/ui.js`.
`app.css` n'est qu'une remise à zéro. Écran de référence : Patients (`static/js/patients-list.js`).

## 1. Règles

1. Pages blanches. La structure vient des filets et de l'espace, pas de cartes. Pas de grille de cartes, pas de rangée de chiffres clés.
2. **Un seul bouton bleu par vue.** Dans une liste, les boutons de ligne sont des `.btn .btn-sm` ordinaires.
3. Bleu = action principale, sélection, focus. Rouge = alerte clinique, retard, suppression. Rien d'autre n'est coloré, sauf le point d'un statut.
4. **OD à gauche, OG à droite, toujours écrits.** Tableau, images ou courbes des deux yeux : ajouter `class="eyes"` (reste en place en arabe). Pas de couleur par œil ; sur une courbe, l'œil suivi est en `--accent-ink`, l'autre en `--off`.
5. Tonus supérieur à 21 mmHg : `<span class="is-high">25 élevé</span>`. Ne jamais écrire « mieux », « stable » : montrer la valeur précédente.
6. Texte de l'IA : toujours dans `.ai-note`, avec « Brouillon à vérifier par le médecin ».
7. Interdits : emoji et symboles en guise d'icône (✓ ✕ → ⚠), dégradés, pastilles à fond teinté, majuscules espacées, bordure gauche colorée, police à chasse fixe, ombre forte, `style=` dans du nouveau code, couleur en dur, `alert()`, `confirm()`, `prompt()`.
8. Chaque écran prévoit : chargement, vide, erreur, texte très long, 390 px de large.
9. Toute valeur de la base passe par `escH()` (texte) ou `escA()` (attribut, `<textarea>`). **Jamais un nom de patient dans un `onclick`** : mettre l'identifiant, puis retrouver le nom en JS.

Mots : phrases courtes, pas de majuscule à chaque mot. Un bouton dit ce qu'il fait (« Enregistrer », « Envoyer l'e-mail »). « Rendez-vous », pas « RDV ». « E-mail ». Dates `26/12/2026`, heures `09:10`. Pas de « · » ni de « — » pour coller des informations : une virgule ou deux lignes.

## 2. Tokens

Utiliser seulement ces variables.

| Variable | Clair | Usage |
|---|---|---|
| `--surface` | #ffffff | page, bouton |
| `--raised` | #ffffff | menu, dialogue |
| `--fill` | #f7f8f9 | zone discrète |
| `--hover` / `--sel` | #f3f4f6 / #e4e7ec | survol / élément actif |
| `--ink` / `--ink-2` / `--ink-3` | #17191d / #454a54 / #59606b | texte / texte adouci / texte secondaire |
| `--line` / `--line-2` / `--line-3` | #e2e4e9 / #d3d6dc / #bfc3cb | filet / bord de contrôle / bord au survol |
| `--accent` + `--on-accent` | #2350c9 + blanc | fond plein et son texte |
| `--accent-ink` / `--accent-soft` | #2350c9 / #e6ecfa | texte ou trait bleu / fond sélectionné |
| `--alert` / `--ok` / `--warn` / `--off` | rouge / vert / brun / gris | `--off` : points et traits, jamais du texte |
| `--r-control` / `--r-panel` | 7px / 10px | rayons, rien d'autre |
| `--h-control` / `--h-small` | 34 / 28px (44 / 36 sur téléphone) | hauteurs |
| `--page-x` / `--page-y` | 24 / 20px (16 / 16) | marges de page |

Thèmes : clair (`light` et l'ancien `clinical`, identiques, par défaut), sombre `body.theme-dark`, contraste `body.theme-contrast`. Avec les variables, il n'y a rien à faire de plus. Pour un graphique Chart.js, lire les valeurs avec `getComputedStyle(document.body).getPropertyValue('--accent-ink')`.

Texte : Geist, 13,5px. Titre de page 21/600, titre de section 14,5/600, dialogue 15/600, mesure 25/600, petite note 13. Graisses 400, 500, 600 seulement.
Espaces : 4, 8, 12, 14, 18, 24px. Points de rupture : 900px (menu en tiroir), 600px (téléphone).

## 3. Squelette d'une page

`showView('vue')` donne à chaque écran un conteneur neuf avec un squelette, et déjà les marges : ne pas en remettre. Écrire dans le `c` reçu, pas dans `#mainContent`. Pour recharger : `showView(currentView)` (garde le défilement).
Chaque page a **un seul `h1.page-title`**. Tant qu'il manque, le cadre affiche un titre de secours.

```html
<header class="page-head">
  <div class="page-head-row">
    <div class="page-head-text">
      <h1 class="page-title">Agenda</h1>
      <p class="page-meta">Une ligne d'informations, si elle est utile.</p>
    </div>
    <div class="page-actions">
      <button type="button" class="btn">${icon('print', 15)}Imprimer</button>
      <button type="button" class="btn btn-primary">${icon('plus', 15)}Nouveau rendez-vous</button>
    </div>
  </div>
  <!-- facultatif : <nav class="tabs">, voir Onglets -->
</header>

<section class="section">
  <div class="section-head"><h2 class="section-title">Demain</h2><button type="button" class="btn btn-sm">Voir l'agenda</button></div>
  …
</section>
```

Deux colonnes, juste après `.page-head` (l'une sous l'autre quand la place manque) :
```html
<div class="split"><div class="split-main">…</div><aside class="split-side">…</aside></div>
```
Formulaire ou réglages : entourer de `<div class="page-narrow">` (720px). Barre de recherche et de filtres : `<div class="toolbar">… <div class="toolbar-end">…</div></div>`.

## 4. Composants

**Boutons**
```html
<button type="button" class="btn">Modifier</button>
<button type="button" class="btn btn-primary">${icon('plus', 15)}Nouvelle consultation</button>
<button type="button" class="btn btn-danger">Supprimer</button>
<button type="button" class="btn btn-quiet">Action discrète</button>
<button type="button" class="btn btn-sm">Petit, dans une ligne</button>
<button type="button" class="btn btn-icon" aria-label="Imprimer" title="Imprimer">${icon('print', 15)}</button>
<div class="btn-group">plusieurs boutons</div>
```
`.btn-danger-fill` seulement dans une confirmation (`confirmDialog` s'en charge). `.btn-block` = pleine largeur. En cours : `aria-busy="true"`. `.link` = bouton d'aspect lien. `.icon-btn` = icône nue 32px (barres).

**Choix unique, 2 à 4 options**
```html
<div class="seg" role="group" aria-label="Période">
  <button type="button" aria-pressed="true">Jour</button><button type="button" aria-pressed="false">Semaine</button>
</div>
```

**Menu « Plus »** : se place, se ferme et se parcourt au clavier tout seul, même dans un tableau. Suppression en dernier.
```html
<details class="menu">
  <summary class="btn btn-icon" aria-label="Autres actions">${icon('dots', 15)}</summary>
  <div class="menu-list">
    <button type="button" class="menu-item">${icon('download')}Exporter en PDF</button>
    <hr>
    <button type="button" class="menu-item danger">${icon('trash')}Supprimer</button>
  </div>
</details>
```
`.menu-start` aligne le menu sur la gauche du bouton.

**Champs** : l'étiquette est toujours visible. Erreur : ajouter `has-error` sur `.field`.
```html
<div class="field-grid">                      <!-- 2 colonnes, 1 sur téléphone -->
  <div class="field">
    <label class="field-label" for="x">Nom <span class="muted">(facultatif)</span></label>
    <input class="input" id="x">
    <p class="field-hint">Aide courte.</p>
    <p class="field-error">${icon('alert', 14)}Entrez un nom.</p>
  </div>
  <div class="field field-wide">… <select class="input"> ou <textarea class="input"> …</div>
</div>
<label class="check"><input type="checkbox"><span>Envoyer un rappel</span></label>
<label class="search">${icon('search', 15)}<span class="sr-only">Rechercher</span><input class="input" type="search" placeholder="Nom"></label>
```

**Tableau**
```html
<div class="table-wrap"><table class="table table-stack">
  <thead><tr><th scope="col">Date</th><th scope="col">Motif</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
  <tbody><tr>
    <td class="num" data-label="Date">26/12/2026</td>
    <td data-label="Motif"><div class="cell-title">Contrôle</div><div class="cell-sub">Dr Martin</div></td>
    <td class="cell-actions"><button type="button" class="btn btn-sm">Ouvrir</button></td>
  </tr></tbody>
</table></div>
```
`.table-stack` + `data-label` : une fiche par ligne sur téléphone. `.table-plain` : pas de survol. Tri : `aria-sort` sur le `th`, avec `<button class="th-sort">Nom${icon('chevron-down', 13)}</button>`. Ligne choisie : `aria-selected="true"`. Tableau OD/OG : `class="table eyes"`. Valeur absente : `<span class="muted">–</span>`.

**Liste de lignes** : toute la ligne s'ouvre avec `.is-link` + `.row-open` ; les boutons de `.list-end` restent cliquables.
```html
<ul class="list">
  <li class="list-row is-link" data-pid="P002">
    <span class="list-time">09:10</span>
    <div class="list-main"><button type="button" class="row-open">Jean-Paul Bernard</button><div class="list-sub">IVT anti-VEGF n° 6</div></div>
    <div class="list-end">${statusHTML(r.statut)}<button type="button" class="btn btn-sm">Arrivé</button></div>
  </li>
</ul>
```
Un seul écouteur sur la liste lit `closest('[data-pid]').dataset.pid`.

**Onglets** : dans `.page-head` (dernier enfant) ou dans la page. L'écran redessine son contenu au clic.
```html
<nav class="tabs" aria-label="Sections du dossier">
  <button type="button" class="tab-btn active" data-tab="exam">Examen</button>
  <button type="button" class="tab-btn" data-tab="consult">Consultations<span class="tab-count">6</span></button>
</nav>
```

**Statut** : un point ou une icône, et un mot. Jamais de pastille.
```html
<span class="status status-ok">Confirmé</span>              <!-- ok, warn, info, alert, off -->
<span class="status status-ok">${icon('check', 14)}Confirmé</span>   <!-- l'icône remplace le point -->
```
Rendez-vous : `statusHTML(statut)` ; mots dans `RDV_STATUTS`. `status-alert` écrit aussi le texte en rouge : retards et alertes seulement.

**Message dans la page** : `notice` + `notice-alert`, `notice-warn`, `notice-ok` ou rien.
```html
<div class="notice notice-warn">${icon('alert')}<div><strong>Contrôle J30 en retard de 5 jours.</strong> Prévu le 21/12/2026.</div><button type="button" class="btn btn-sm">Planifier</button></div>
<div class="ai-note"><div class="ai-note-label">${icon('sparkle', 15)}Brouillon à vérifier par le médecin</div>…</div>
```

**Vide, chargement, erreur**
```html
<div class="empty"><h2 class="empty-title">Aucune ordonnance</h2><p class="empty-text">Les ordonnances créées ici restent dans le dossier.</p><button type="button" class="btn">Créer une ordonnance</button></div>
${skeletonHTML(6)}
<div class="empty"><h2 class="empty-title">Les images n'ont pas pu être chargées</h2><p class="empty-text">Vérifiez votre connexion, puis réessayez.</p><button type="button" class="btn">${icon('refresh', 15)}Réessayer</button></div>
```
Dans une colonne latérale, un simple `<p class="muted">Aucune note.</p>` suffit.

**Définitions** : `.dl` empilé (colonne latérale), `.dl.dl-row` sur deux colonnes.
```html
<dl class="dl"><div><dt>Diagnostic</dt><dd>DMLA exsudative OG</dd></div></dl>
```

**Mesures OD/OG**
```html
<div class="measures">
  <dl class="measures-eye">
    <div class="measure"><dt>Acuité OD</dt><dd>9/10<span class="prev">avant 8/10</span></dd></div>
    <div class="measure"><dt>Tonus OD</dt><dd>13 <span class="unit">mmHg</span></dd></div>
    <div class="measure"><dt>Réfraction OD</dt><dd class="measure-text">+0,75 (−0,50 à 85°)</dd></div>
  </dl>
  <dl class="measures-eye">… OG …</dl>
</div>
```

**Visionneuse** : noire dans tous les thèmes. Une seule image : ne pas mettre `.viewer-eyes`.
```html
<section class="viewer" aria-label="Images des deux yeux">
  <div class="viewer-bar"><span>Examen du <strong>05/02/2026</strong></span>
    <div class="viewer-tools"><button type="button" class="viewer-btn" aria-pressed="true">Les deux</button><button type="button" class="viewer-btn" aria-pressed="false">OCT</button></div></div>
  <div class="viewer-eyes">
    <div class="viewer-eye"><span class="viewer-label">OD</span><img src="…" alt="Rétinographie, œil droit, 05/02/2026"></div>
    <div class="viewer-eye"><span class="viewer-label">OG</span><div class="viewer-empty">Pas d'image OG à cette date</div></div>
  </div>
</section>
```

## 5. Fonctions (`ui.js`, `init.js`, `icons.js`)

```js
icon(name, size = 16)                       // chaîne SVG, aria-hidden. 15 dans un bouton, 14 dans un petit
toast(message, type = 'success', { duration, action: { label, onClick } })  // success | error | warning | info. Texte brut
showUndoToast(message, onUndo)              // après une suppression réversible
await confirmDialog({ title, body, confirmLabel, cancelLabel, danger })      // → true / false
await promptDialog({ title, label, value, type, body, hint, confirmLabel, required })  // → texte, ou null si annulé
showModal(title, bodyHTML, onConfirm, { confirmLabel = 'Enregistrer', cancelLabel, danger, size: 'sm'|'md'|'lg', footer: false })
closeModal()                                // ferme showModal ; à appeler soi-même dans onConfirm après succès
openModal(id) / closeModal(id)              // dialogues de index.html (modalRdv, modalConsultation…)
requestCloseModal(id)                       // pour « Annuler » : demande avant de perdre une saisie
const live = navToken('messages')           // l'ordre des réponses, voir ci-dessous
await once('rdv-' + id, async () => {…})    // un double clic n'envoie qu'une fois. Renvoyer false si rien n'est parti
await loadLib('xlsx' | 'pdfjs')             // avant d'utiliser XLSX ou pdfjsLib
await checkSession()                        // après un fetch ou un XHR à soi qui répond 401 ou 403
measuresNote(p)                             // « Mesures du 21/12/2025 » si elles ne datent pas de la dernière visite
parseDate(v)                                // jamais new Date('AAAA-MM-JJ') : la veille aux Antilles
skeletonHTML(rows = 5)
statusHTML(statut)                          // statut de rendez-vous
notifItemHTML(n)                            // une notification cliquable
escH(v)  escA(v)  stripEmoji(v)             // stripEmoji : textes anciens venus du serveur
fmtDate(d)  fmtDateLong(d)  fmtWhen(d)  todayISO()   // jamais new Date().toISOString() pour « aujourd'hui »
showView(view)  loadPatient(pid)  setNavCount(view, n)  refreshFrame()  matchPatients(list, q)
```
- `confirmDialog` : titre en question, bouton avec le verbe. Suppression : `danger: true`.
- Sans `onConfirm`, `showModal` n'a qu'un bouton « Fermer ». Le bouton principal est bloqué tant que la promesse de `onConfirm` tourne.
- Focus, Échap, clic à côté, retour du focus : gérés. Échap demande confirmation si un champ a changé.
- Dialogues écrits dans `index.html` : finir le contenu par
```html
<div class="modal-footer"><button type="button" class="btn" onclick="requestCloseModal('modalRdv')">Annuler</button><button type="button" class="btn btn-primary">Enregistrer</button></div>
```
- **Réponses lentes.** Le patient peut avoir changé pendant un `await`. Avant d'ouvrir un dialogue ou d'écrire à l'écran :
```js
const live = navToken('messages');            // clé = ce qu'on ouvre ; sans clé, suit seulement la page
const res = await api(`/api/patients/${pid}/conversations`);
if (!live()) return;                          // autre page, autre patient, ou demande plus récente
```
  Écrire dans le `c` reçu suffit pour un écran. Dans un dialogue, l'identifiant du patient vient de l'argument, jamais d'une variable globale relue après l'`await`. Ouvrir le dialogue tout de suite avec `skeletonHTML(3)`, puis le remplir.
- **Session finie.** `api()` affiche la connexion seul et renvoie `{ error, expired: true }`, jamais une liste vide. Le même utilisateur retrouve sa saisie : ne pas vider un formulaire quand l'enregistrement échoue. Une liste se teste avec `Array.isArray(res)`, sinon écran d'erreur.
- **Appel lancé par une minuterie** : `api(url, 'GET', null, { background: true })`, sinon l'écran ne se verrouille jamais.
- `api()` met à jour le menu et ses compteurs après chaque écriture : rien à appeler.
- Fichier choisi, message de succès : `toast`. Erreur de saisie : `.field-error` sous le champ, pas un toast.

## 6. Icônes

activity, alert, archive, arrow-left, arrow-right, bell, calendar, chart, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons, clock, copy, dots, download, edit, external, eye, eye-off, file, filter, folder, glasses, home, image, info, link, lock, logout, mail, menu, message, mic, minus, moon, pause, phone, pill, play, plus, print, refresh, scissors, search, send, settings, shield, sparkle, stop, sun, syringe, trash, undo, upload, user, user-plus, users, waiting, x, zoom-in, zoom-out

`sparkle` = IA uniquement. En HTML statique : `<span data-icon="lock"></span>` (`data-size="18"` au besoin). Une icône accompagne un mot ; seule, elle a un `aria-label`. Une icône n'est pas un décor : si le mot suffit, pas d'icône.

## 7. Avant de dire « fini »

Regarder l'écran à 1440, 1024 et 390px, en clair et en sombre, avec Marie-Antoinette de La Rochefoucauld-Montbéliard, Hugo N'Guyen (dossier vide) et Claude Perrin (tonus 25). Aucune erreur en console, aucun défilement horizontal, tout au clavier.
