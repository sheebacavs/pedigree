// Sign-in with Netlify Identity, using its standard REST endpoints at
// /.netlify/identity. The session is kept in this browser's local storage.

const BASE = `${location.origin}/.netlify/identity`;
const KEY = 'pedigree.session.v1';

let session = load();
let refreshing = null;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

function save(next) {
  session = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* private browsing: session lasts until the tab closes */
  }
}

function fromTokens(t, email) {
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + (Number(t.expires_in) || 3600) * 1000,
    email: email || session?.email || null,
  };
}

function friendly(message, status) {
  const m = String(message || '');
  if (/invalid_grant|No user found|invalid login|Invalid Password/i.test(m)) return 'That email and password don\'t match. Please try again.';
  if (/Email not confirmed/i.test(m)) return 'This account hasn\'t been set up yet. Use the link in your invitation email first.';
  if (/expired|invalid.*token|not found/i.test(m) && status !== 500) return 'This link has expired or was already used. Ask for a new one.';
  if (/password.*(short|length|least)/i.test(m)) return 'Please choose a longer password.';
  if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  return m || `Sign-in service error (${status}).`;
}

async function request(path, { method = 'GET', body, form, token } = {}) {
  const headers = {};
  let payload;
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    payload = new URLSearchParams(form).toString();
  } else if (body) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload });
  } catch {
    throw new Error('Could not reach the sign-in service. Check your internet connection.');
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 404 && !data) throw new Error('Sign-in isn\'t turned on for this site yet (Netlify Identity).');
    throw new Error(friendly(data && (data.error_description || data.msg || data.message || data.error), res.status));
  }
  return data;
}

export function hasSession() {
  return !!session;
}

export function sessionEmail() {
  return session?.email || null;
}

export async function login(email, password) {
  const t = await request('/token', { method: 'POST', form: { grant_type: 'password', username: email.trim(), password } });
  save(fromTokens(t, email.trim().toLowerCase()));
}

async function loadEmail() {
  try {
    const u = await request('/user', { token: session.access_token });
    save({ ...session, email: u.email });
  } catch {
    /* not essential */
  }
}

/** Finish an invitation: set the password and sign in. */
export async function acceptInvite(token, password) {
  const t = await request('/verify', { method: 'POST', body: { token, password, type: 'signup' } });
  save(fromTokens(t));
  await loadEmail();
}

/** Email confirmation link (only used if someone signs up while sign-ups are open). */
export async function confirmEmail(token) {
  const t = await request('/verify', { method: 'POST', body: { token, type: 'signup' } });
  save(fromTokens(t));
  await loadEmail();
}

export async function requestRecovery(email) {
  await request('/recover', { method: 'POST', body: { email: email.trim() } });
}

/** Finish a "forgot password" link: sign in with the link, then set the new password. */
export async function completeRecovery(token, password) {
  const t = await request('/verify', { method: 'POST', body: { token, type: 'recovery' } });
  save(fromTokens(t));
  await request('/user', { method: 'PUT', token: t.access_token, body: { password } });
  await loadEmail();
}

export async function changePassword(password) {
  const token = await getToken();
  if (!token) throw new Error('Please sign in again.');
  await request('/user', { method: 'PUT', token, body: { password } });
}

export async function logout() {
  const token = session?.access_token;
  save(null);
  if (token) {
    try {
      await request('/logout', { method: 'POST', token });
    } catch {
      /* already signed out locally */
    }
  }
}

export async function refresh() {
  if (!session?.refresh_token) {
    save(null);
    return null;
  }
  if (!refreshing) {
    refreshing = request('/token', { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: session.refresh_token } })
      .then((t) => {
        save(fromTokens(t));
        return session.access_token;
      })
      .catch(() => {
        save(null);
        return null;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function getToken() {
  if (!session) return null;
  if (Date.now() < session.expires_at - 60_000) return session.access_token;
  return refresh();
}

/** Tokens arrive in the link from an email: #invite_token=..., #recovery_token=..., #confirmation_token=... */
export function readAuthLink() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (!hash.includes('=')) return null;
  const p = new URLSearchParams(hash);
  for (const type of ['invite', 'recovery', 'confirmation']) {
    const token = p.get(`${type}_token`);
    if (token) return { type, token };
  }
  if (p.get('error')) return { type: 'error', message: p.get('error_description') || p.get('error') };
  return null;
}

export function clearAuthLink() {
  history.replaceState(null, '', location.pathname + location.search);
}
