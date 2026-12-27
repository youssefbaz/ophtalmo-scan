// ─── ICÔNES ───────────────────────────────────────────────────────────────────
// Un seul jeu, au trait, sur une grille de 24. Toujours aria-hidden : le bouton
// porte le texte ou un aria-label. Usage en JS : icon('plus') ou icon('plus', 15).
// Usage en HTML statique : <span data-icon="plus"></span> (rempli au chargement).
const ICONS = {
  'activity':      '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  'alert':         '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  'archive':       '<path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4"/>',
  'arrow-left':    '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'arrow-right':   '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'bell':          '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9M10 20a2.200 2.200 0 0 0 4 0"/>',
  'calendar':      '<rect x="3" y="4.500" width="18" height="16.500" rx="2.500"/><path d="M3 10h18M8 2.500v4M16 2.500v4"/>',
  'chart':         '<path d="M4 20v-6M12 20V4M20 20V10"/>',
  'check':         '<path d="m4.500 12.500 5 5 10-11"/>',
  'chevron-down':  '<path d="m6 9 6 6 6-6"/>',
  'chevron-left':  '<path d="m15 6-6 6 6 6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'chevron-up':    '<path d="m6 15 6-6 6 6"/>',
  'chevrons':      '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  'clock':         '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>',
  'copy':          '<rect x="8.500" y="8.500" width="12" height="12" rx="2"/><path d="M15.500 8.500v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
  'dots':          '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/></g>',
  'download':      '<path d="M12 3.500v12M7 11l5 5 5-5M4 20.500h16"/>',
  'edit':          '<path d="M4 20h4L19.500 8.500a2.800 2.800 0 0 0-4-4L4 16zM13.500 6.500l4 4"/>',
  'external':      '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 4 19V8a1.500 1.500 0 0 1 1.500-1.500H10"/>',
  'eye':           '<path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off':       '<path d="M9.500 5.300A9 9 0 0 1 12 5c6.500 0 10 7 10 7a17 17 0 0 1-3 3.900M6.200 6.700A16.500 16.500 0 0 0 2 12s3.500 7 10 7a9.500 9.500 0 0 0 5-1.400M10 10a3 3 0 0 0 4.200 4.200M3 3l18 18"/>',
  'file':          '<path d="M14 3H6.500A1.500 1.500 0 0 0 5 4.500v15A1.500 1.500 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500V8zM14 3v5h5M9 13h6M9 17h6"/>',
  'filter':        '<path d="M4 6h16M7 12h10M10 18h4"/>',
  'folder':        '<path d="M3 7a2 2 0 0 1 2-2h4l2.500 3H19a2 2 0 0 1 2 2v7.500a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  'glasses':       '<circle cx="6.500" cy="14.500" r="3.800"/><circle cx="17.500" cy="14.500" r="3.800"/><path d="M10.300 14a2 2 0 0 1 3.400 0M2.700 14 5 6.500M21.300 14 19 6.500"/>',
  'home':          '<path d="m3.500 11 8.500-7.500 8.500 7.500M6 9v11h12V9M10 20v-6h4v6"/>',
  'image':         '<rect x="3" y="4" width="18" height="16" rx="2.500"/><circle cx="8.500" cy="9.500" r="1.600"/><path d="m4 18 5.500-5 3.500 3 3-2.500 4.500 4"/>',
  'info':          '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  'link':          '<path d="M10 14a4.500 4.500 0 0 0 6.400 0l3-3A4.500 4.500 0 0 0 13 4.600l-1 1M14 10a4.500 4.500 0 0 0-6.400 0l-3 3A4.500 4.500 0 0 0 11 19.400l1-1"/>',
  'lock':          '<rect x="4.500" y="10.500" width="15" height="10" rx="2"/><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3"/>',
  'logout':        '<path d="M9 20.500H5.500A1.500 1.500 0 0 1 4 19V5a1.500 1.500 0 0 1 1.500-1.500H9M15.500 16.500 20 12l-4.500-4.500M20 12H9.500"/>',
  'mail':          '<rect x="3" y="5" width="18" height="14" rx="2.500"/><path d="m4 7.500 8 6 8-6"/>',
  'menu':          '<path d="M4 7h16M4 12h16M4 17h16"/>',
  'message':       '<path d="M4.500 4.500h15A1.500 1.500 0 0 1 21 6v10a1.500 1.500 0 0 1-1.500 1.500H11L6.500 21v-3.500h-2A1.500 1.500 0 0 1 3 16V6a1.500 1.500 0 0 1 1.500-1.500z"/>',
  'mic':           '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  'minus':         '<path d="M5 12h14"/>',
  'moon':          '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z"/>',
  'pause':         '<path d="M8.500 5v14M15.500 5v14"/>',
  'phone':         '<path d="M8.500 3.500h-3A2 2 0 0 0 3.500 5.700 16.500 16.500 0 0 0 18.300 20.500a2 2 0 0 0 2.200-2v-3l-4.500-1.800-2 2a13 13 0 0 1-5.700-5.700l2-2z"/>',
  'pill':          '<rect x="2.500" y="7.500" width="19" height="9" rx="4.500" transform="rotate(-45 12 12)"/><path d="m9 9 6 6"/>',
  'play':          '<path d="M7 4.500v15l12-7.500z"/>',
  'plus':          '<path d="M12 5v14M5 12h14"/>',
  'print':         '<path d="M7 8.500V3.500h10v5M7 17H5a2 2 0 0 1-2-2v-4.500a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-2M7 14h10v6.500H7z"/>',
  'refresh':       '<path d="M20 11.500A8 8 0 0 0 5.500 7L4 8.500M4 4v4.500h4.500M4 12.500A8 8 0 0 0 18.500 17l1.500-1.500M20 20v-4.500h-4.500"/>',
  'scissors':      '<circle cx="6" cy="6.500" r="2.700"/><circle cx="6" cy="17.500" r="2.700"/><path d="M20 5 8.200 15.800M14.500 14.500 20 19M8.200 8.200 11.500 11.200"/>',
  'search':        '<circle cx="11" cy="11" r="7"/><path d="m20.500 20.500-4.500-4.500"/>',
  'send':          '<path d="M21 3 3 10l7 4 4 7zM21 3 10 14"/>',
  'settings':      '<path d="M4 7h9M17.500 7H20M4 17h2.500M11 17h9"/><circle cx="15.200" cy="7" r="2.300"/><circle cx="8.800" cy="17" r="2.300"/>',
  'shield':        '<path d="M12 3 4.500 6v5.500c0 4.500 3 7.800 7.500 9.500 4.500-1.700 7.500-5 7.500-9.500V6z"/><path d="m9 12 2.200 2.200L15.200 10"/>',
  'sparkle':       '<path d="M11 4c.8 4.600 2.400 6.200 7 7-4.600.8-6.200 2.400-7 7-.8-4.600-2.400-6.200-7-7 4.600-.8 6.200-2.400 7-7zM19 16v4M17 18h4"/>',
  'stop':          '<rect x="6" y="6" width="12" height="12" rx="1.500"/>',
  'sun':           '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>',
  'syringe':       '<path d="m17.500 2.500 4 4M19.500 4.500l-3.500 3.500M13 5l6 6M14.500 6.500 6 15v3h3l8.500-8.500M6 18l-3.500 3.500M10 11l2 2"/>',
  'trash':         '<path d="M4 6.500h16M9 6.500V4h6v2.500M6 6.500 7 20.500h10l1-14M10 11v5.500M14 11v5.500"/>',
  'undo':          '<path d="M8.500 5 4 9.500 8.500 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-4"/>',
  'upload':        '<path d="M12 16V4M7 8.500l5-5 5 5M4 20.500h16"/>',
  'user':          '<circle cx="12" cy="8" r="4.200"/><path d="M4 20.500c.7-4.200 3.900-6.500 8-6.500s7.300 2.300 8 6.500"/>',
  'user-plus':     '<circle cx="10" cy="8" r="4.200"/><path d="M2.500 20.500c.7-4.200 3.600-6.500 7.500-6.500 1.700 0 3.200.4 4.500 1.200M18.500 14v7M15 17.500h7"/>',
  'users':         '<circle cx="9" cy="8" r="3.800"/><path d="M2 20c.6-3.900 3.400-6 7-6s6.400 2.100 7 6M15.500 4.500a3.800 3.800 0 0 1 0 7M18 14.500c2.200.8 3.600 2.700 4 5.500"/>',
  'waiting':       '<path d="M6 11V5.500A1.500 1.500 0 0 1 7.500 4h9A1.500 1.500 0 0 1 18 5.500V11M4.500 11A1.500 1.500 0 0 1 6 12.500V15h12v-2.500a1.500 1.500 0 0 1 3 0V18H3v-5.500A1.500 1.500 0 0 1 4.500 11zM6 18v2.500M18 18v2.500"/>',
  'x':             '<path d="m6 6 12 12M18 6 6 18"/>',
  'zoom-in':       '<circle cx="11" cy="11" r="7"/><path d="m20.500 20.500-4.500-4.500M11 8v6M8 11h6"/>',
  'zoom-out':      '<circle cx="11" cy="11" r="7"/><path d="m20.500 20.500-4.500-4.500M8 11h6"/>',
};

/** icon(name, size=16) → chaîne SVG. Nom inconnu : avertissement en console, chaîne vide. */
function icon(name, size = 16) {
  const p = ICONS[name];
  if (!p) { console.warn('icon(): nom inconnu', name); return ''; }
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
}

/** Remplit les <span data-icon="nom" data-size="16"> du HTML statique. */
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    if (!el.firstElementChild) el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 16);
  });
}
hydrateIcons();
