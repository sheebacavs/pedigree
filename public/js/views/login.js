// Sign-in screens: sign in, forgot password, accept an invitation, set a new password.
import * as auth from '../auth.js';
import { esc } from '../format.js';
import { setBusy } from '../ui.js';

const MIN_PASSWORD = 8;

function shell(inner) {
  return `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="brand-mark">Pedigree</div>
        ${inner}
      </div>
    </div>`;
}

function bind(root, onSubmit) {
  const form = root.querySelector('form');
  const err = root.querySelector('.form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true);
    try {
      await onSubmit(new FormData(form));
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      setBusy(btn, false);
    }
  });
  form.querySelector('input')?.focus();
}

function checkPasswords(fd) {
  const p1 = String(fd.get('password') || '');
  const p2 = String(fd.get('password2') || '');
  if (p1.length < MIN_PASSWORD) throw new Error(`Please use at least ${MIN_PASSWORD} characters.`);
  if (p1 !== p2) throw new Error('The two passwords don\'t match.');
  return p1;
}

const passwordFields = `
  <div class="field">
    <label for="pw1">New password</label>
    <input id="pw1" name="password" type="password" autocomplete="new-password" required minlength="${MIN_PASSWORD}">
    <span class="muted small">At least ${MIN_PASSWORD} characters.</span>
  </div>
  <div class="field">
    <label for="pw2">Type it again</label>
    <input id="pw2" name="password2" type="password" autocomplete="new-password" required>
  </div>`;

export function showLogin(root, { onSignedIn, message = '' } = {}) {
  document.title = 'Sign in – Pedigree';
  root.innerHTML = shell(`
    <h1>Sign in</h1>
    ${message ? `<p class="notice">${esc(message)}</p>` : ''}
    <form novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required value="${esc(auth.sessionEmail() || '')}">
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required>
      </div>
      <button type="submit" class="btn primary block">Sign in</button>
    </form>
    <p class="auth-links"><button type="button" class="link-btn" data-forgot>Forgot your password?</button></p>
    <p class="muted small">This area is private. Accounts are by invitation only.</p>`);
  bind(root, async (fd) => {
    const email = String(fd.get('email') || '').trim();
    const pw = String(fd.get('password') || '');
    if (!email || !pw) throw new Error('Please enter your email and password.');
    await auth.login(email, pw);
    onSignedIn();
  });
  root.querySelector('[data-forgot]').addEventListener('click', () => showForgot(root, { onSignedIn }));
}

export function showForgot(root, { onSignedIn }) {
  document.title = 'Reset password – Pedigree';
  root.innerHTML = shell(`
    <h1>Reset your password</h1>
    <p>Enter your email and we'll send you a link to choose a new password.</p>
    <form novalidate>
      <div class="form-error" role="alert" hidden></div>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required>
      </div>
      <button type="submit" class="btn primary block">Send the link</button>
    </form>
    <p class="auth-links"><button type="button" class="link-btn" data-back>Back to sign in</button></p>`);
  bind(root, async (fd) => {
    const email = String(fd.get('email') || '').trim();
    if (!email) throw new Error('Please enter your email.');
    await auth.requestRecovery(email);
    root.querySelector('.auth-card').innerHTML = `
      <div class="brand-mark">Pedigree</div>
      <h1>Check your email</h1>
      <p>If <b>${esc(email)}</b> has an account, a reset link is on its way. It comes from Netlify, so check your spam folder too.</p>
      <p class="auth-links"><button type="button" class="link-btn" data-back>Back to sign in</button></p>`;
    root.querySelector('[data-back]').addEventListener('click', () => showLogin(root, { onSignedIn }));
  });
  root.querySelector('[data-back]').addEventListener('click', () => showLogin(root, { onSignedIn }));
}

/** Links from emails: invitation, password reset, or an error from the sign-in service. */
export function showAuthLink(root, link, { onSignedIn }) {
  auth.clearAuthLink();
  if (link.type === 'invite' || link.type === 'recovery') {
    const invite = link.type === 'invite';
    document.title = `${invite ? 'Welcome' : 'New password'} – Pedigree`;
    root.innerHTML = shell(`
      <h1>${invite ? 'Welcome!' : 'Choose a new password'}</h1>
      ${invite ? '<p>You\'ve been invited to the pedigree database. Choose a password to finish setting up your account.</p>' : ''}
      <form novalidate>
        <div class="form-error" role="alert" hidden></div>
        ${passwordFields}
        <button type="submit" class="btn primary block">${invite ? 'Create my account' : 'Save new password'}</button>
      </form>`);
    bind(root, async (fd) => {
      const pw = checkPasswords(fd);
      if (invite) await auth.acceptInvite(link.token, pw);
      else await auth.completeRecovery(link.token, pw);
      onSignedIn();
    });
    return;
  }
  if (link.type === 'confirmation') {
    auth.confirmEmail(link.token).then(onSignedIn, (err) => showLogin(root, { onSignedIn, message: err.message }));
    return;
  }
  showLogin(root, { onSignedIn, message: link.message || 'That link didn\'t work. It may have expired.' });
}

export function showChangePassword(root, { onDone }) {
  document.title = 'Change password – Pedigree';
  root.innerHTML = `
    <div class="auth-wrap inline">
      <div class="auth-card">
        <h1>Change your password</h1>
        <form novalidate>
          <div class="form-error" role="alert" hidden></div>
          ${passwordFields}
          <div class="row-gap"><button type="submit" class="btn primary">Save</button><a class="btn" href="#/dogs">Cancel</a></div>
        </form>
      </div>
    </div>`;
  bind(root, async (fd) => {
    await auth.changePassword(checkPasswords(fd));
    onDone();
  });
}
