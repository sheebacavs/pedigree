// Admins only: invite people, change their access, remove them.
import { store } from '../store.js';
import { api } from '../api.js';
import { esc } from '../format.js';
import { toast, confirmBox, setBusy } from '../ui.js';

const ROLE_INFO = {
  admin: 'Admin: everything, including inviting people',
  editor: 'Editor: add and change dogs and titles, import and export',
  viewer: 'Viewer: search, view and print only',
};

function roleSelect(user, disabled) {
  return `<select data-role="${esc(user.id)}" ${disabled ? 'disabled' : ''} aria-label="Access for ${esc(user.email)}">
    ${!user.role ? '<option value="" selected>No access</option>' : ''}
    ${['admin', 'editor', 'viewer'].map((r) => `<option value="${r}" ${user.role === r ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}
  </select>`;
}

export async function renderPeople(container) {
  document.title = 'People – Pedigree';
  container.innerHTML = `
    <div class="view-people">
      <div class="toolbar"><h1 class="page-title">People</h1></div>
      <section class="card invite-card">
        <h2>Invite someone</h2>
        <form class="invite-form" novalidate>
          <div class="field grow">
            <label for="inv-email">Email</label>
            <input id="inv-email" name="email" type="email" autocomplete="off" required placeholder="name@example.com">
          </div>
          <div class="field">
            <label for="inv-role">Access</label>
            <select id="inv-role" name="role">
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <button type="submit" class="btn primary">Send invite</button>
        </form>
        <ul class="tight muted small">${Object.values(ROLE_INFO).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <p class="muted small">The invitation email comes from Netlify. Ask people to check their spam folder. They click the link and choose their own password.</p>
      </section>
      <div class="table-wrap"><table class="plain-table people-table">
        <thead><tr><th>Email</th><th>Access</th><th>Status</th><th></th></tr></thead>
        <tbody><tr><td colspan="4" class="muted"><span class="spinner"></span> Loading…</td></tr></tbody>
      </table></div>
    </div>`;

  const tbody = container.querySelector('tbody');
  let users = [];

  const draw = () => {
    tbody.innerHTML = users.map((u) => {
      const me = u.id === store.me?.id;
      return `<tr>
        <td>${esc(u.email)}${me ? ' <span class="pill">you</span>' : ''}</td>
        <td>${roleSelect(u, me)}</td>
        <td>${u.status === 'active' ? 'Active' : '<span class="warn">Invited, not set up yet</span>'}</td>
        <td class="num">${me ? '' : `<button type="button" class="btn small danger ghost" data-remove="${esc(u.id)}">Remove</button>`}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="4" class="muted">No one yet.</td></tr>';
  };

  const load = async () => {
    try {
      users = (await api('GET', '/api/users')).users;
      draw();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" class="form-error">${esc(err.message)}</td></tr>`;
    }
  };

  container.querySelector('.invite-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const email = form.email.value.trim();
    const role = form.role.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Please enter a valid email address.', 'error'); return; }
    const btn = form.querySelector('button');
    setBusy(btn, true, 'Sending');
    try {
      await api('POST', '/api/users', { email, role });
      toast(`Invitation sent to ${email}.`);
      form.reset();
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  container.addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-role]');
    if (!sel || !sel.value) return;
    sel.disabled = true;
    try {
      await api('PUT', `/api/users/${encodeURIComponent(sel.dataset.role)}`, { role: sel.value });
      toast('Access updated.');
      await load();
    } catch (err) {
      toast(err.message, 'error');
      await load();
    }
  });

  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    const u = users.find((x) => x.id === btn.dataset.remove);
    const ok = await confirmBox({ title: 'Remove this person?', message: `${u.email} will no longer be able to sign in. You can invite them again later.`, confirmText: 'Remove', danger: true });
    if (!ok) return;
    setBusy(btn, true);
    try {
      await api('DELETE', `/api/users/${encodeURIComponent(u.id)}`);
      toast('Removed.');
      await load();
    } catch (err) {
      setBusy(btn, false);
      toast(err.message, 'error');
    }
  });

  await load();
}
