'use strict';

const ledgerAccountsKey = 'homeledger-accounts-v1';
const ledgerSessionKey = 'homeledger-session-v1';
const serverBootstrap = document.getElementById('server-account');
const serverAccount = JSON.parse(serverBootstrap?.textContent ?? 'null');
const adminSignIn = new URLSearchParams(location.search).get('super-admin') === '1';

function readLedgerAccounts() {
  return JSON.parse(localStorage.getItem(ledgerAccountsKey) ?? '[]');
}

function browserLedgerAccount(identity) {
  const accounts = readLedgerAccounts();
  const linkedId = localStorage.getItem('homeledger-browser-link:' + identity.id);
  const existing = accounts.find(account => account.email === identity.email
    && (account.id === linkedId || account.id === identity.id));
  if (existing) return existing;
  const account = { ...identity, usesExistingLedger: accounts.length === 0 };
  localStorage.setItem(ledgerAccountsKey, JSON.stringify([...accounts, account]));
  return account;
}

async function hashLedgerPassword(password, salt) {
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: Uint8Array.from(salt), iterations: 600000, hash: 'SHA-256' },
    material, 256
  );
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
}

const ledgerAccount = serverAccount ? browserLedgerAccount(serverAccount) : undefined;
const ledgerStorageSuffix = ledgerAccount && !ledgerAccount.usesExistingLedger ? ':' + ledgerAccount.id : '';
const authPage = document.getElementById('auth-page');
const authForm = document.getElementById('auth-form');
const authTitle = document.getElementById('auth-title');
const authSubmit = document.getElementById('auth-submit');
const authError = document.getElementById('auth-error');
const authModes = document.querySelectorAll('[data-auth-mode]');
const authPassword = authForm.elements.password;
const browserPassword = authForm.elements.browserPassword;
const signupFields = document.getElementById('signup-fields');
const ledgerApp = document.getElementById('ledger-app');
const sessionStatus = document.getElementById('session-status');
let signingUp = false;

const openingScreen = document.getElementById('opening-screen');
const showOpening = !ledgerAccount && !adminSignIn && !location.search;
authPage.hidden = Boolean(ledgerAccount) || showOpening;
ledgerApp.hidden = !ledgerAccount;
if (!serverBootstrap) {
  authPage.hidden = true;
  openingScreen.hidden = false;
  const localSignIn = 'http://127.0.0.1:8000/';
  if (location.origin === new URL(localSignIn).origin) {
    openingScreen.textContent = t('HomeLedger sign-in is unavailable.');
  } else {
    location.replace(localSignIn);
  }
} else if (showOpening) {
  const revealSignIn = () => {
    if (!authPage.hidden) return;
    openingScreen.hidden = true;
    authPage.classList.add('auth-page-reveal');
    authPage.hidden = false;
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    revealSignIn();
  } else {
    openingScreen.classList.add('opening-screen-animated');
    openingScreen.addEventListener('animationend', event => {
      if (event.target === openingScreen && event.animationName === 'opening-exit') revealSignIn();
    });
    openingScreen.hidden = false;
    setTimeout(revealSignIn, 1300);
  }
}
if (adminSignIn) {
  authTitle.textContent = t('Super Admin sign in');
  document.title = t('Super Admin sign in') + ' | HomeLedger';
  document.querySelector('.auth-modes').hidden = true;
  document.querySelector('#other-sign-in a').textContent = t('Customer sign in');
  document.querySelector('.auth-note').textContent = t('Use the Super Admin account created during server setup.');
  const emailHint = new URLSearchParams(location.hash.slice(1)).get('email');
  if (emailHint && emailHint.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailHint)) {
    authForm.elements.email.value = emailHint;
    authForm.elements.email.readOnly = true;
    authPassword.focus();
  }
}

if (serverBootstrap) {
  document.querySelector('.auth-modes').hidden = adminSignIn;
  document.querySelector('.auth-note').hidden = false;
  authForm.hidden = false;
  document.getElementById('other-sign-in').hidden = !adminSignIn;
  if (!adminSignIn) {
    const canOpenAdminSignIn = () => !authPage.hidden && !signingUp;
    const openAdminSignIn = () => location.assign('/?super-admin=1');
    document.addEventListener('keydown', event => {
      if (!canOpenAdminSignIn() || event.defaultPrevented || event.repeat
          || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey
          || event.key.toLowerCase() !== 'a') return;
      event.preventDefault();
      openAdminSignIn();
    });
    const logo = authPage.querySelector('.auth-header .brand');
    let touch;
    let holdTimer;
    function cancelHold() {
      clearTimeout(holdTimer);
      touch = undefined;
    }
    logo.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch' || !event.isPrimary || !canOpenAdminSignIn()) return;
      cancelHold();
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      holdTimer = setTimeout(() => {
        cancelHold();
        if (!document.hidden && canOpenAdminSignIn()) openAdminSignIn();
      }, 2000);
    });
    logo.addEventListener('pointermove', event => {
      if (touch?.id === event.pointerId
          && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 12) cancelHold();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      logo.addEventListener(type, event => {
        if (touch?.id === event.pointerId) cancelHold();
      });
    }
    logo.addEventListener('contextmenu', event => {
      if (touch) event.preventDefault();
    });
  }
}

function showAuthError(message) {
  authError.textContent = t(message);
  authError.hidden = false;
}

if (new URLSearchParams(location.search).get('session') === 'ended') {
  showAuthError('Your session ended. Sign in again to continue.');
}

function updateLegacyField() {
  const email = authForm.elements.email.value.trim().toLowerCase();
  let legacy = false;
  try {
    legacy = readLedgerAccounts().some(record => record.email === email && record.passwordHash);
  } catch {
    // The submit handler reports unreadable browser storage.
  }
  document.getElementById('legacy-unlock').hidden = adminSignIn || signingUp || !legacy;
}

authForm.elements.email.addEventListener('input', updateLegacyField);

document.addEventListener('ledgerlanguagechange', () => {
  authTitle.textContent = t(adminSignIn ? 'Super Admin sign in' : signingUp ? 'Sign up' : 'Sign in');
  authSubmit.textContent = authSubmit.disabled
    ? t(signingUp ? 'Creating account…' : 'Signing in…')
    : authTitle.textContent;
  authError.hidden = true;
});

for (const button of authModes) {
  button.addEventListener('click', () => {
    signingUp = button.dataset.authMode === 'signup';
    for (const option of authModes) option.setAttribute('aria-pressed', String(option === button));
    authTitle.textContent = authSubmit.textContent = t(signingUp ? 'Sign up' : 'Sign in');
    authPassword.autocomplete = signingUp ? 'new-password' : 'current-password';
    authPassword.minLength = signingUp ? 8 : 0;
    authPassword.value = browserPassword.value = '';
    signupFields.hidden = signupFields.disabled = !signingUp;
    updateLegacyField();
    authError.hidden = true;
  });
}

async function accountRequest(path, payload) {
  const headers = serverAccount ? { 'X-HomeLedger-Account': encodeURIComponent(serverAccount.email) } : {};
  const options = { headers };
  if (payload !== undefined) {
    options.method = 'POST';
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  const response = await fetch('/api/' + path, options);
  const result = await response.json().catch(() => null);
  if (!result || typeof result !== 'object') {
    throw new Error('HomeLedger returned an incomplete response. Reload this page from the HomeLedger server and try again.');
  }
  if (!response.ok) {
    throw Object.assign(new Error(result.error || 'Could not complete the account request.'), { status: response.status });
  }
  return result;
}

authForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!serverBootstrap || authSubmit.disabled) return;
  authError.hidden = true;
  if (!window.crypto?.subtle) {
    showAuthError('Open HomeLedger on HTTPS or localhost to use accounts.');
    return;
  }

  const email = authForm.elements.email.value.trim().toLowerCase();
  const password = authPassword.value;
  if (signingUp && password.length < 8) {
    showAuthError('Use at least 8 characters for your password.');
    authPassword.focus();
    return;
  }

  authSubmit.disabled = true;
  authSubmit.textContent = t(signingUp ? 'Creating account…' : 'Signing in…');
  for (const button of authModes) button.disabled = true;

  try {
    const legacy = !adminSignIn && readLedgerAccounts().find(record => record.email === email && record.passwordHash);
    const oldPassword = signingUp ? '' : browserPassword.value;
    const legacyMatch = legacy && await hashLedgerPassword(oldPassword || password, legacy.salt) === legacy.passwordHash;
    if (legacy && oldPassword && !legacyMatch) throw new Error('The old browser password is incorrect.');
    let result;
    if (signingUp) {
      if (legacy) throw new Error('An account already exists for this email. Sign in to continue.');
      result = await accountRequest('signup', {
        email, password, name: authForm.elements.displayName.value, workspace: authForm.elements.workspaceName.value,
      });
    } else {
      try {
        result = await accountRequest('signin', { email, password, ...(adminSignIn && { mode: 'super-admin' }) });
      } catch (error) {
        if (error.status !== 401 || !legacyMatch || oldPassword) throw error;
        result = await accountRequest('signup', { email, password });
      }
    }
    if (result.destination === '/app' && legacyMatch) {
      localStorage.setItem('homeledger-browser-link:' + result.workspaceId, legacy.id);
    } else if (result.destination === '/app' && legacy
        && localStorage.getItem('homeledger-browser-link:' + result.workspaceId) !== legacy.id) {
      await accountRequest('signout', {});
      throw new Error('Enter your old browser password to keep access to your saved ledgers.');
    }
    location.replace(result.destination + (result.destination === '/app' ? location.hash : ''));
  } catch (error) {
    showAuthError(error.message || 'Could not sign in. Please try again.');
    return;
  } finally {
    authSubmit.disabled = false;
    authSubmit.textContent = t(signingUp ? 'Sign up' : 'Sign in');
    for (const button of authModes) button.disabled = false;
  }
});

let checkingSession = false;
async function verifyLedgerSession() {
  if (!serverAccount || checkingSession) return;
  checkingSession = true;
  try {
    const response = await fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (response.status === 401 || response.status === 403) {
      ledgerApp.hidden = true;
      for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
      location.replace('/?session=ended');
      return;
    }
    if (!response.ok) throw new Error();
    const identity = await response.json();
    if (identity.workspaceId !== serverAccount.id || identity.role !== 'customer') {
      ledgerApp.hidden = true;
      for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
      location.replace('/');
      return;
    }
    sessionStatus.hidden = true;
    ledgerApp.hidden = false;
  } catch {
    ledgerApp.hidden = true;
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    sessionStatus.textContent = t('Cannot verify your session. Reconnecting…');
    sessionStatus.hidden = false;
  } finally {
    checkingSession = false;
  }
}

function readAccountImage(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG or WebP image.');
  }
  if (file.size > 5 * 1024 * 1024) throw new Error('Image must be 5 MB or smaller.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result), { once: true });
    reader.addEventListener('error', () => reject(new Error('The image could not be read.')), { once: true });
    reader.readAsDataURL(file);
  });
}

if (serverAccount) {
  window.addEventListener('focus', verifyLedgerSession);
  window.addEventListener('pageshow', verifyLedgerSession);
  window.addEventListener('pagehide', () => { ledgerApp.hidden = true; });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) verifyLedgerSession();
  });
  window.setInterval(verifyLedgerSession, 4000);
}

document.getElementById('sign-out').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await accountRequest('signout', {});
    sessionStorage.removeItem(ledgerSessionKey);
    location.replace('/');
  } catch {
    button.disabled = false;
    sessionStatus.textContent = t('Could not sign out. Please try again.');
    sessionStatus.hidden = false;
  }
});

if (serverAccount) {
  const editor = document.getElementById('customer-profile-editor');
  const form = document.getElementById('customer-profile-form');
  const errorLine = document.getElementById('customer-profile-error');
  const save = form.querySelector('[type="submit"]');
  const avatar = document.getElementById('customer-avatar');
  const preview = document.getElementById('customer-avatar-preview');
  const avatarPath = '/api/customer-profile/avatar';
  for (const image of [avatar, preview]) {
    image.addEventListener('load', () => { image.hidden = false; });
    image.addEventListener('error', () => { image.hidden = true; });
  }
  avatar.src = avatarPath;

  function showProfileError(error) {
    if ([401, 403].includes(error.status)) verifyLedgerSession();
    errorLine.textContent = t(error.message);
    errorLine.hidden = false;
  }

  document.getElementById('customer-profile-open').addEventListener('click', async () => {
    form.reset();
    preview.hidden = avatar.hidden;
    preview.src = avatar.src;
    errorLine.hidden = true;
    save.disabled = true;
    editor.showModal();
    try {
      const profile = await accountRequest('customer-profile');
      form.elements.displayName.value = profile.name ?? '';
      form.elements.workspaceName.value = profile.workspace ?? '';
      save.disabled = false;
    } catch (error) {
      showProfileError(error);
    }
  });
  document.getElementById('customer-profile-cancel').addEventListener('click', () => editor.close());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    errorLine.hidden = true;
    try {
      const file = form.elements.avatar.files[0];
      await accountRequest('customer-profile', {
        name: form.elements.displayName.value, workspace: form.elements.workspaceName.value,
        ...(file && { avatar: await readAccountImage(file) }),
      });
      if (file) avatar.src = avatarPath + '?v=' + Date.now();
      editor.close();
    } catch (error) {
      showProfileError(error);
    } finally {
      save.disabled = false;
    }
  });
}
