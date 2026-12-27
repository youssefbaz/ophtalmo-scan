// ─── I18N ─────────────────────────────────────────────────────────────────────
// Clé = texte français. t('Agenda') rend la clé telle quelle si la traduction manque.
const TRANSLATIONS = {
  fr: {},
  en: {
    'Navigation principale': 'Main navigation',
    'Journée': 'Today',
    'Salle d\'attente': 'Waiting room',
    'Patients': 'Patients',
    'Agenda': 'Calendar',
    'Questions': 'Questions',
    'Assistant': 'Assistant',
    'Statistiques': 'Statistics',
    'Patients sans médecin': 'Patients without a doctor',
    'Dossier patient': 'Patient file',
    'Liste des patients': 'Patient list',
    'Accueil': 'Home',
    'Mes rendez-vous': 'My appointments',
    'Rendez-vous': 'Appointments',
    'Mes documents': 'My documents',
    'Questions au médecin': 'Questions to the doctor',
    'Messages': 'Messages',
    'Tableau de bord': 'Dashboard',
    'Comptes en attente': 'Pending accounts',
    'En attente': 'Pending',
    'Utilisateurs': 'Users',
    'Créer un médecin': 'Create a doctor',
    'Créer un patient': 'Create a patient',
    'Corbeille': 'Trash',
    'Sécurité': 'Security',
    'Paramètres': 'Settings',
    'Se déconnecter': 'Log out',
    'Menu': 'Menu',
    'Aucun rendez-vous': 'No appointments',
    'Autres actions': 'More actions',
    'Importer une liste': 'Import a list',
    'Exporter en CSV': 'Export as CSV',
    'Ajouter un patient': 'Add a patient',
    'Rechercher un patient': 'Search for a patient',
    'Nom ou numéro de dossier': 'Name or file number',
    'Filtrer': 'Filter',
    'Mes patients': 'My patients',
    'Tous': 'All',
    'Ouvrir': 'Open',
    'Modifier': 'Edit',
    'Envoyer un message': 'Send a message',
    'Supprimer': 'Delete',
    'Annuler la sélection': 'Clear selection',
    'patients sélectionnés': 'patients selected',
    'Tout sélectionner': 'Select all',
    'Sélectionner': 'Select',
    'Nom': 'Name',
    'Âge': 'Age',
    'Antécédents': 'Conditions',
    'Dernière visite': 'Last visit',
    'Acuité': 'Acuity',
    'Tonus': 'IOP',
    'Prochain rendez-vous': 'Next appointment',
    'élevé': 'high',
    'ans': 'years',
    'vu le': 'seen on',
    'jamais vu': 'never seen',
    'Aujourd\'hui': 'Today',
    'Suivi partagé': 'Shared care',
    'et': 'and', 'autre': 'other', 'autres': 'others',
    'Demande urgente à traiter': 'Urgent request to handle',
    'Aucun patient trouvé': 'No patient found',
    'Aucun nom ni numéro de dossier ne contient': 'No name or file number contains',
    'Effacer la recherche': 'Clear search',
    'Aucun patient pour le moment': 'No patients yet',
    'Ajoutez votre premier patient, ou importez une liste existante.': 'Add your first patient, or import an existing list.',
    'La liste n\'a pas pu être chargée': 'The list could not be loaded',
    'Vérifiez votre connexion, puis réessayez.': 'Check your connection, then try again.',
    'Réessayer': 'Try again',
    "Ce dossier n'est pas accessible": 'This file is not accessible',
    'Il a été supprimé, ou il est suivi par un autre médecin.': 'It was deleted, or another doctor follows this patient.',
    'Voir les patients': 'See patients',
    'Cette page n\'a pas pu s\'afficher': 'This page could not be displayed',
    'Afficher plus': 'Show more',
  },
  ar: {
    'Navigation principale': 'التنقل الرئيسي',
    'Journée': 'اليوم',
    'Salle d\'attente': 'غرفة الانتظار',
    'Patients': 'المرضى',
    'Agenda': 'المواعيد',
    'Questions': 'الأسئلة',
    'Assistant': 'المساعد',
    'Statistiques': 'الإحصائيات',
    'Patients sans médecin': 'مرضى بدون طبيب',
    'Dossier patient': 'ملف المريض',
    'Liste des patients': 'قائمة المرضى',
    'Accueil': 'الرئيسية',
    'Mes rendez-vous': 'مواعيدي',
    'Rendez-vous': 'المواعيد',
    'Mes documents': 'وثائقي',
    'Questions au médecin': 'أسئلة للطبيب',
    'Messages': 'الرسائل',
    'Tableau de bord': 'لوحة التحكم',
    'Comptes en attente': 'حسابات معلقة',
    'En attente': 'معلقة',
    'Utilisateurs': 'المستخدمون',
    'Créer un médecin': 'إنشاء طبيب',
    'Créer un patient': 'إنشاء مريض',
    'Corbeille': 'سلة المحذوفات',
    'Sécurité': 'الأمان',
    'Paramètres': 'الإعدادات',
    'Se déconnecter': 'تسجيل الخروج',
    'Menu': 'القائمة',
    'Aucun rendez-vous': 'لا توجد مواعيد',
    'Autres actions': 'إجراءات أخرى',
    'Importer une liste': 'استيراد قائمة',
    'Exporter en CSV': 'تصدير CSV',
    'Ajouter un patient': 'إضافة مريض',
    'Rechercher un patient': 'البحث عن مريض',
    'Nom ou numéro de dossier': 'الاسم أو رقم الملف',
    'Filtrer': 'تصفية',
    'Mes patients': 'مرضاي',
    'Tous': 'الكل',
    'Ouvrir': 'فتح',
    'Modifier': 'تعديل',
    'Envoyer un message': 'إرسال رسالة',
    'Supprimer': 'حذف',
    'Annuler la sélection': 'إلغاء التحديد',
    'patients sélectionnés': 'مرضى محددون',
    'Tout sélectionner': 'تحديد الكل',
    'Sélectionner': 'تحديد',
    'Nom': 'الاسم',
    'Âge': 'العمر',
    'Antécédents': 'السوابق المرضية',
    'Dernière visite': 'آخر زيارة',
    'Acuité': 'حدة البصر',
    'Tonus': 'ضغط العين',
    'Prochain rendez-vous': 'الموعد القادم',
    'élevé': 'مرتفع',
    'ans': 'سنة',
    'vu le': 'آخر زيارة في',
    'jamais vu': 'لم يُفحص بعد',
    'Aujourd\'hui': 'اليوم',
    'Suivi partagé': 'متابعة مشتركة',
    'et': 'و', 'autre': 'أخرى', 'autres': 'أخرى',
    'Demande urgente à traiter': 'طلب عاجل للمعالجة',
    'Aucun patient trouvé': 'لم يتم العثور على مريض',
    'Aucun nom ni numéro de dossier ne contient': 'لا يوجد اسم أو رقم ملف يحتوي على',
    'Effacer la recherche': 'مسح البحث',
    'Aucun patient pour le moment': 'لا يوجد مرضى حاليا',
    'Ajoutez votre premier patient, ou importez une liste existante.': 'أضف مريضك الأول أو استورد قائمة موجودة.',
    'La liste n\'a pas pu être chargée': 'تعذر تحميل القائمة',
    'Vérifiez votre connexion, puis réessayez.': 'تحقق من الاتصال ثم أعد المحاولة.',
    'Réessayer': 'إعادة المحاولة',
    "Ce dossier n'est pas accessible": 'لا يمكن فتح هذا الملف',
    'Il a été supprimé, ou il est suivi par un autre médecin.': 'تم حذفه أو يتابعه طبيب آخر.',
    'Voir les patients': 'عرض المرضى',
    'Cette page n\'a pas pu s\'afficher': 'تعذر عرض هذه الصفحة',
    'Afficher plus': 'عرض المزيد',
  },
};
let _currentLang = localStorage.getItem('ophtalmo_lang') || 'fr';

function applyLang(lang) {
  _currentLang = lang;
  localStorage.setItem('ophtalmo_lang', lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.getElementById('userMenuSettings').textContent = t('Paramètres');
  document.getElementById('userMenuLogout').textContent = t('Se déconnecter');
  const gs = document.getElementById('globalSearchInput');
  gs.placeholder = t('Rechercher un patient');
  gs.setAttribute('aria-label', gs.placeholder);
  if (!USER || !currentView) return;
  buildSidebar();
  // Seuls ces écrans sont traduits en entier : on les redessine.
  if (['settings', 'patients'].includes(currentView)) showView(currentView);
  else if (currentView !== 'patient-profile') setViewTitle();
}

function t(key) {
  if (_currentLang === 'fr' || !TRANSLATIONS[_currentLang]) return key;
  return TRANSLATIONS[_currentLang][key] || key;
}

// saveToServer must be true ONLY when the user explicitly picks a theme in settings.
// All other callers (page-load, login, programmatic) must omit it or pass false.
// 'light' et l'ancien 'clinical' donnent le même thème clair. 'minuit' = ancien nom de 'dark'.
function applyTheme(theme, saveToServer = false) {
  if (theme === 'minuit') theme = 'dark';
  if (!['light', 'clinical', 'dark', 'contrast'].includes(theme)) theme = 'light';
  document.body.classList.remove('theme-dark', 'theme-light', 'theme-clinical', 'theme-contrast', 'theme-minuit');
  if (theme === 'dark' || theme === 'contrast') document.body.classList.add('theme-' + theme);
  localStorage.setItem('ophtalmo_theme', theme);
  document.querySelector('meta[name="theme-color"]').content = { dark: '#141518', contrast: '#000000' }[theme] || '#ffffff';
  // Persist across devices — fire-and-forget when user explicitly changes theme
  if (saveToServer && typeof api !== 'undefined' && typeof USER !== 'undefined' && USER?.authenticated) {
    api('/api/settings/profile', 'PUT', { theme }).catch(() => {});
  }
}

// ─── PAGE LOAD: check for password reset token in URL ─────────────────────────
(async function checkResetToken() {
  initPasswordToggles(); // wire up eye-toggles on all static auth panels

  applyLang(_currentLang);
  applyTheme(localStorage.getItem('ophtalmo_theme') || 'light');

  const params      = new URLSearchParams(window.location.search);
  const token       = params.get('token');
  const inviteToken = params.get('invite');
  if (token) {
    document.getElementById('resetToken').value = token;
    showAuthPanel('reset');
    return; // don't attempt auto-login
  }
  if (inviteToken) {
    showAuthPanel('register');
    setRegRole('patient');
    setPatientRegMethod('invite');
    setTimeout(() => {
      const el = document.getElementById('regInviteToken');
      if (el) { el.value = inviteToken; debounceCheckInvite(inviteToken); }
    }, 50);
    window.history.replaceState({}, '', '/');
    return;
  }
  // Session encore ouverte : même chemin qu'une connexion (mot de passe provisoire, consentements).
  const me = await api('/me');
  if (me && me.authenticated) await startSession(me);
})();
