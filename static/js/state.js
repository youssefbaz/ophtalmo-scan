// ─── STATE ────────────────────────────────────────────────────────────────────
let USER = null;
let MEDECINS = [];
let currentPatientId = null;
let currentView = null;
let _viewHistory = [];   // plus utilisé : l'historique est celui du navigateur (init.js)
let aiContext = '';
let aiContextPid = '';
let notifOpen = false;

