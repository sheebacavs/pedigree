// The list of titles, with add / edit / delete for editors.
import { store, can, sortedTitles, upsertTitle, removeTitle } from '../store.js';
import { api } from '../api.js';
import { esc } from '../format.js';
import { icons, toast, confirmBox, setBusy } from '../ui.js';

function openTitleEditor(title) {
  const categories = [...new Set(sortedTitles().map((t) => t.category))];
  const dlg = document.createElement('dialog');
  dlg.className = 'modal small';
  dlg.innerHTML = `
    <form class="modal-body" novalidate>
      <header class="modal-head">
        <h2>${title ? 'Edit title' : 'New title'}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">${icons.close}</button>
      </header>
      <div class="form-error" role="alert" hidden></div>
      <div class="grid2">
        <div class="field">
          <label for="t-abbr">Abbreviation <span class="req">*</span></label>
          <input id="t-abbr" name="abbreviation" required maxlength="20" value="${esc(title?.abbreviation || '')}" placeholder="e.g. CH">
        </div>
        <div class="field">
          <label for="t-cat">Category</label>
          <input id="t-cat" name="category" list="cat-list" value="${esc(title?.category || '')}" placeholder="e.g. Conformation">
          <datalist id="cat-list">${categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
        </div>
        <div class="field span2">
          <label for="t-name">Title name <span class="req">*</span></label>
          <input id="t-name" name="name" required maxlength="100" value="${esc(title?.name || '')}" placeholder="e.g. Champion">
        </div>
        <div class="field">
          <label for="t-place">Placement</label>
          <select id="t-place" name="placement">
            <option value="before" ${title?.placement === 'before' ? 'selected' : ''}>Before name</option>
            <option value="after" ${title?.placement !== 'before' ? 'selected' : ''}>After name</option>
          </select>
        </div>
        <div class="field">
          <label for="t-order">Display order</label>
          <input id="t-order" name="display_order" type="number" min="0" max="9999" step="1" value="${title ? title.display_order : 100}">
        </div>
        <div class="field span2">
          <label for="t-color">Name color</label>
          <select id="t-color" name="name_color">
            <option value="" ${!title?.name_color ? 'selected' : ''}>None</option>
            <option value="red" ${title?.name_color === 'red' ? 'selected' : ''}>Red (Champion)</option>
            <option value="purple" ${title?.name_color === 'purple' ? 'selected' : ''}>Purple (Grand Champion)</option>
          </select>
          <p class="muted small">Lower display order numbers print first. A dog with any purple title is shown in purple; otherwise any red title shows it in red.</p>
        </div>
      </div>
      <footer class="modal-actions">
        ${title ? `<button type="button" class="btn danger ghost" data-delete ${title.dog_count ? `disabled title="Used by ${title.dog_count} dog(s)"` : ''}>Delete…</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn primary" data-save>Save</button>
      </footer>
    </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const err = dlg.querySelector('.form-error');
  const showError = (m) => { err.textContent = m; err.hidden = !m; };
  dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('[data-delete]')?.addEventListener('click', async (e) => {
    const ok = await confirmBox({ title: 'Delete this title?', message: `${title.abbreviation} (${title.name}) will be removed from the list.`, confirmText: 'Delete', danger: true });
    if (!ok) return;
    setBusy(e.target, true);
    try {
      await api('DELETE', `/api/titles/${title.id}`);
      removeTitle(title.id);
      toast('Title deleted.');
      dlg.close();
    } catch (ex) {
      setBusy(e.target, false);
      showError(ex.message);
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = { title: Object.fromEntries(fd.entries()) };
    const btn = dlg.querySelector('[data-save]');
    setBusy(btn, true, 'Saving');
    try {
      const res = title ? await api('PUT', `/api/titles/${title.id}`, body) : await api('POST', '/api/titles', body);
      upsertTitle(res.title);
      toast('Title saved.');
      dlg.close();
    } catch (ex) {
      setBusy(btn, false);
      showError(ex.message);
    }
  });
  dlg.showModal();
  dlg.querySelector('#t-abbr').focus();
}

export function renderTitles(container) {
  const editable = can('editor');
  document.title = 'Titles – Pedigree';
  const list = sortedTitles();
  container.innerHTML = `
    <div class="view-titles">
      <div class="toolbar">
        <h1 class="page-title">Titles</h1>
        <span class="spacer"></span>
        ${editable ? `<button type="button" class="btn primary" data-new>${icons.plus}<span>New title</span></button>` : ''}
      </div>
      <p class="hint">Titles show before or after a dog's registered name in this order. ${editable ? 'Click a row to change it.' : ''}</p>
      <div class="table-wrap">
        <table class="plain-table titles-table">
          <thead><tr><th>Abbreviation</th><th>Title</th><th>Category</th><th>Placement</th><th class="num">Order</th><th>Name color</th><th class="num">Dogs</th></tr></thead>
          <tbody>
            ${list.map((t) => `
              <tr data-id="${t.id}" ${editable ? 'tabindex="0" class="clickable"' : ''}>
                <td><b class="${t.name_color ? `nc-${t.name_color}` : ''}">${esc(t.abbreviation)}</b></td>
                <td>${esc(t.name)}</td>
                <td>${esc(t.category)}</td>
                <td>${t.placement === 'before' ? 'Before name' : 'After name'}</td>
                <td class="num">${t.display_order}</td>
                <td>${t.name_color === 'purple' ? '<span class="swatch purple"></span>Purple' : t.name_color === 'red' ? '<span class="swatch red"></span>Red' : '<span class="muted">–</span>'}</td>
                <td class="num">${t.dog_count ?? ''}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  if (!editable) return;
  container.onclick = (e) => {
    if (e.target.closest('[data-new]')) { openTitleEditor(null); return; }
    const tr = e.target.closest('tr[data-id]');
    if (tr) openTitleEditor(store.titles.get(Number(tr.dataset.id)));
  };
  container.onkeydown = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr && e.key === 'Enter') openTitleEditor(store.titles.get(Number(tr.dataset.id)));
  };
}
