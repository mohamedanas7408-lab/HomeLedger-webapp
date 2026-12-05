'use strict';

const ledgerAccountsKey = 'homeledger-accounts-v1';
const ledgerSessionKey = 'homeledger-session-v1';

function readLedgerAccounts() {
  return JSON.parse(localStorage.getItem(ledgerAccountsKey) ?? '[]');
}

function currentLedgerAccount() {
  try {
    const id = sessionStorage.getItem(ledgerSessionKey);
    return id ? readLedgerAccounts().find(account => account.id === id) : undefined;
  } catch {
    return undefined;
  }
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

const ledgerAccount = currentLedgerAccount();
const ledgerStorageSuffix = ledgerAccount && !ledgerAccount.usesExistingLedger ? ':' + ledgerAccount.id : '';
const authPage = document.getElementById('auth-page');
const authForm = document.getElementById('auth-form');
const authTitle = document.getElementById('auth-title');
const authSubmit = document.getElementById('auth-submit');
const authError = document.getElementById('auth-error');
const authModes = document.querySelectorAll('[data-auth-mode]');
const authPassword = authForm.elements.password;
let signingUp = false;

authPage.hidden = Boolean(ledgerAccount);
document.getElementById('ledger-app').hidden = !ledgerAccount;

function showAuthError(message) {
  authError.textContent = t(message);
  authError.hidden = false;
}

document.addEventListener('ledgerlanguagechange', () => {
  authTitle.textContent = t(signingUp ? 'Sign up' : 'Sign in');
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
    authPassword.value = '';
    authError.hidden = true;
  });
}

authForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (authSubmit.disabled) return;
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
    let account = readLedgerAccounts().find(record => record.email === email);
    if (signingUp) {
      if (account) {
        showAuthError('An account already exists for this email. Sign in to continue.');
        return;
      }
      const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
      const passwordHash = await hashLedgerPassword(password, salt);
      const accounts = readLedgerAccounts();
      if (accounts.some(record => record.email === email)) {
        showAuthError('An account already exists for this email. Sign in to continue.');
        return;
      }
      account = { id: crypto.randomUUID(), email, salt, passwordHash, usesExistingLedger: accounts.length === 0 };
      localStorage.setItem(ledgerAccountsKey, JSON.stringify([...accounts, account]));
    } else if (!account || await hashLedgerPassword(password, account.salt) !== account.passwordHash) {
      showAuthError('Email or password is incorrect.');
      return;
    }

    sessionStorage.setItem(ledgerSessionKey, account.id);
  } catch {
    showAuthError('Could not access your account. Check that browser storage is available and try again.');
    return;
  } finally {
    authSubmit.disabled = false;
    authSubmit.textContent = t(signingUp ? 'Sign up' : 'Sign in');
    for (const button of authModes) button.disabled = false;
  }
  window.location.reload();
});

document.getElementById('sign-out').addEventListener('click', () => {
  sessionStorage.removeItem(ledgerSessionKey);
  history.replaceState(null, '', location.pathname + location.search);
  window.location.reload();
});
