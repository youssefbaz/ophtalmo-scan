// ─── COMPTES PATIENTS : accès, invitation, identifiants, rappels ──────────────

async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch {   // presse-papiers indisponible hors HTTPS
    const ta = document.createElement('textarea');
    ta.value = text; ta.className = 'sr-only';
    (btn?.closest('.modal') || document.body).appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) { toast('La copie a échoué. Sélectionnez le texte à la main.', 'error'); return false; }
  }
  if (btn) {
    const before = btn.innerHTML;
    btn.innerHTML = `${icon('check', 14)}Copié`;
    setTimeout(() => { if (btn.isConnected) btn.innerHTML = before; }, 1800);
  }
  return true;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-copy]');
  if (b) copyText(b.dataset.copy, b);
});

/** Identifiant et mot de passe à transmettre, avec un bouton Copier par ligne. */
function credentialsHTML(username, password) {
  const row = (label, v) => `<dt>${label}</dt><dd>${escH(v)}</dd><button type="button" class="btn btn-sm" data-copy="${escA(v)}" aria-label="Copier : ${label.toLowerCase()}">${icon('copy', 14)}Copier</button>`;
  return `<dl class="cred">${row('Identifiant', username)}${row('Mot de passe', password)}</dl>`;
}

function _showCredentialsModal(fullName, creds, pid) {
  showModal('Accès créé', `
    <p>${escH(fullName)} peut maintenant se connecter.</p>
    ${credentialsHTML(creds.username, creds.password)}
    ${creds.email_sent
      ? `<div class="notice notice-ok">${icon('mail')}<div>Ces identifiants ont été envoyés au patient par e-mail.</div></div>`
      : `<div class="notice notice-warn">${icon('alert')}<div><strong>Aucun e-mail n'est parti.</strong> Donnez ces identifiants au patient. Le mot de passe ne sera plus affiché.</div></div>`}`,
    () => { closeModal(); if (pid) loadPatient(pid); }, { confirmLabel: pid ? 'Ouvrir le dossier' : 'Terminer', cancelLabel: 'Fermer' });
}

async function sendPatientInvite(pid) {
  const res = await api(`/api/patients/${pid}/send-invite`, 'POST');
  if (!res.ok) { toast(res.error || "L'invitation n'a pas pu être envoyée.", 'error'); return; }
  if (res.email_sent) { toast('Invitation envoyée par e-mail. Le lien est valable 72 heures.'); return; }
  showModal("L'e-mail n'est pas parti", `<p class="help-lead">Donnez ce lien au patient. Il est valable 72 heures et sert une seule fois.</p>
    <div class="field"><label class="field-label" for="inviteUrl">Lien d'inscription</label><input class="input" id="inviteUrl" readonly value="${escA(res.invite_url)}"></div><button type="button" class="btn" data-copy="${escA(res.invite_url)}">${icon('copy', 15)}Copier le lien</button>`);
}

/** Mot de passe provisoire conforme aux règles du serveur, sans caractères ambigus. */
function generatePassword() {
  const sets = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '!?-@'];
  const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
  const out = sets.map(s => s[rnd(s.length)]);
  while (out.length < 14) { const s = sets[rnd(3)]; out.push(s[rnd(s.length)]); }
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

function openCreateAccount(pid, fullName, patientEmail) {
  const slug = _norm(fullName).replace(/[^a-z0-9 ]/g, '').trim().replace(/ +/g, '.');
  showModal('Créer un accès patient', `
    <p class="help-lead">${escH(fullName)} pourra voir ses rendez-vous et ses documents, et vous écrire.</p>
    <div class="field" id="accEmailField"><label class="field-label" for="acc-email">E-mail du patient</label><input class="input" id="acc-email" type="email" value="${escA(patientEmail)}"><p class="field-hint">Les identifiants partent à cette adresse.</p><p class="field-error">${icon('alert', 14)}Entrez une adresse e-mail valide.</p></div>
    <div class="field" id="accUserField"><label class="field-label" for="acc-user">Identifiant</label><input class="input" id="acc-user" value="${escA('patient.' + slug)}" autocomplete="off" autocapitalize="none" spellcheck="false"><p class="field-error">${icon('alert', 14)}3 caractères au moins.</p></div>
    <div class="field"><label class="field-label" for="acc-pass">Mot de passe</label><input class="input" id="acc-pass" value="${escA(generatePassword())}" autocomplete="off" data-pw-rules="accPwHint"><p class="field-hint" id="accPwHint"></p></div>`,
  async () => {
    const email = _byId('acc-email').value.trim(), username = _byId('acc-user').value.trim(), password = _byId('acc-pass').value.trim();
    const badMail = !/^\S+@\S+\.\S+$/.test(email), badUser = username.length < 3;
    _byId('accEmailField').classList.toggle('has-error', badMail);
    _byId('accUserField').classList.toggle('has-error', badUser);
    if (badMail || badUser) { _byId(badMail ? 'acc-email' : 'acc-user').focus(); return; }
    if (_pwMissing(password).length) { _byId('acc-pass').focus(); return; }
    const res = await api(`/api/patients/${pid}/create-account`, 'POST', { username, password, email });
    if (!res.ok) { toast(res.error || "L'accès n'a pas pu être créé.", 'error'); return; }
    closeModal();
    _showCredentialsModal(fullName, res, pid);
  }, { confirmLabel: "Créer l'accès" });
  _drawPwHint(_byId('acc-pass'));
}

async function triggerEmailReminders() {
  if (!await confirmDialog({ title: 'Envoyer les rappels de demain ?', body: "Chaque patient attendu demain reçoit un e-mail avec la date et l'heure. Ceux qui l'ont déjà reçu n'en reçoivent pas un deuxième.", confirmLabel: 'Envoyer les rappels' })) return;
  const res = await api('/api/email/send-reminders', 'POST');
  if (!res.ok) { toast(res.error || "Les rappels n'ont pas pu être envoyés.", 'error'); return; }
  const n = k => `${k} rappel${k > 1 ? 's' : ''}`;
  if (res.failed) toast(`${n(res.failed)} non envoyé${res.failed > 1 ? 's' : ''}${res.sent ? `, ${n(res.sent)} envoyé${res.sent > 1 ? 's' : ''}` : ''}. Réessayez plus tard.`, 'error');
  else toast(res.sent ? `${n(res.sent)} envoyé${res.sent > 1 ? 's' : ''}` : 'Aucun rappel à envoyer pour demain', res.sent ? 'success' : 'info');
}
