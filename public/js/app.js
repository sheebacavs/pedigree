// Starts the program: checks sign-in, loads the data, and shows the right page.
import * as auth from './auth.js';
import { api } from './api.js';
import { store, setData, onChange, can } from './store.js';
import { esc } from './format.js';
import { toast } from './ui.js';
import { showLogin, showAuthLink, showChangePassword } from './views/login.js';
import { renderSearch } from './views/search.js';
import { renderPedigree } from './views/pedigree.js';
import { renderTitles } from './views/titles.js';
import { renderData } from './views/data.js';
import { renderPeople } from './views/people.js';

const root = document.getElementById('app');
let view = null; // the <main> element once signed in

function navHtml() {
  const links = [
    ['dogs', 'Dogs', true],
    ['titles', 'Titles', true],
    ['data', 'Import & export', can('editor')],
    ['people', 'People', can('admin')],
  ].filter(([, , show]) => show);
  return `
    <header class="topbar no-print">
      <a class="brand" href="#/dogs">Pedigree</a>
      <nav class="mainnav">${links.map(([k, label]) => `<a href="#/${k}" data-nav="${k}">${label}</a>`).join('')}</nav>
      <details class="usermenu">
        <summary aria-label="Account">${esc((store.me?.email || '?')[0].toUpperCase())}</summary>
        <div class="usermenu-panel">
          <div class="muted small">${esc(store.me?.email || '')}</div>
          <div class="muted small">Access: ${esc(store.me?.role || '')}</div>
          <a href="#/password">Change password</a>
          <button type="button" class="link-btn" data-signout>Sign out</button>
        </div>
      </details>
    </header>
    <main id="view" class="view"></main>`;
}

function route() {
  if (!view) return;
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  root.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (name === 'pedigree' ? 'dogs' : name)));
  root.querySelector('.usermenu')?.removeAttribute('open');
  view.onclick = null;
  view.onkeydown = null;
  window.scrollTo(0, 0);
  switch (name) {
    case 'pedigree': renderPedigree(view, Number(arg)); break;
    case 'titles': renderTitles(view); break;
    case 'data': if (can('editor')) renderData(view); else location.hash = '#/dogs'; break;
    case 'people': if (can('admin')) renderPeople(view); else location.hash = '#/dogs'; break;
    case 'password': showChangePassword(view, { onDone: () => { toast('Password changed.'); location.hash = '#/dogs'; } }); break;
    case 'dogs': renderSearch(view); break;
    default: location.replace('#/dogs');
  }
}

/** Re-draw the current page after data changes, keeping the scroll position. */
function refreshView() {
  const [name] = location.hash.replace(/^#\/?/, '').split('/');
  if (!['pedigree', 'titles', 'dogs'].includes(name)) return;
  if (document.querySelector('dialog[open]') && name === 'dogs') {
    // Wait until the edit window closes so typing in the search box isn't interrupted.
    return;
  }
  const y = window.scrollY;
  route();
  window.scrollTo(0, y);
}

function showMessage(title, message, { retry = false } = {}) {
  root.innerHTML = `
    <div class="auth-wrap"><div class="auth-card">
      <div class="brand-mark">Pedigree</div>
      <h1>${esc(title)}</h1>
      <p>${esc(message)}</p>
      <div class="row-gap">
        ${retry ? '<button type="button" class="btn primary" data-retry>Try again</button>' : ''}
        <button type="button" class="btn" data-signout>Sign out</button>
      </div>
    </div></div>`;
}

async function enter() {
  root.innerHTML = '<div class="loading"><span class="spinner"></span> Loading…</div>';
  try {
    const data = await api('GET', '/api/bootstrap');
    setData(data);
  } catch (err) {
    if (err.status === 401) { showLogin(root, { onSignedIn: enter, message: err.message === 'Please sign in.' ? '' : err.message }); return; }
    if (err.status === 403) { showMessage('Waiting for access', 'Your account is set up, but an administrator still needs to give you access. Please check back later.', { retry: true }); return; }
    showMessage('Something went wrong', err.message, { retry: true });
    return;
  }
  root.innerHTML = navHtml();
  view = document.getElementById('view');
  if (!location.hash || location.hash === '#' || location.hash === '#/') location.replace('#/dogs');
  route();
}

root.addEventListener('click', async (e) => {
  if (e.target.closest('[data-signout]')) {
    await auth.logout();
    view = null;
    store.me = null;
    showLogin(root, { onSignedIn: enter });
  } else if (e.target.closest('[data-retry]')) {
    enter();
  }
});

document.addEventListener('click', (e) => {
  const menu = document.querySelector('.usermenu[open]');
  if (menu && !menu.contains(e.target)) menu.removeAttribute('open');
});

window.addEventListener('hashchange', () => {
  const link = auth.readAuthLink();
  if (link) { view = null; showAuthLink(root, link, { onSignedIn: enter }); return; }
  route();
});

onChange(refreshView);
document.addEventListener('close', () => setTimeout(refreshView, 0), true);

// Start
const link = auth.readAuthLink();
if (link) showAuthLink(root, link, { onSignedIn: enter });
else if (auth.hasSession()) enter();
else showLogin(root, { onSignedIn: enter });
