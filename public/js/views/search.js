// The dog list: search as you type, sort by column, open a pedigree or edit.
import { store, can, searchDogs } from '../store.js';
import { esc, titleParts } from '../format.js';
import { icons, debounce } from '../ui.js';
import { openDogEditor } from './editor.js';

const state = { q: '', sex: '', sort: 'name', dir: 1, limit: 200 };

const COLUMNS = [
  { key: 'id', label: 'ID', cls: 'c-id' },
  { key: 'name', label: 'Registered Name', cls: 'c-name' },
  { key: 'call', label: 'Call Name', cls: 'c-call' },
  { key: 'sire', label: 'Sire', cls: 'c-sire' },
  { key: 'dam', label: 'Dam', cls: 'c-dam' },
  { key: 'titles', label: 'Titles', cls: 'c-titles' },
];

function parentName(id) {
  return id ? store.dogs.get(id)?.registered_name || '' : '';
}

function sortValue(d, key) {
  switch (key) {
    case 'id': return d.id;
    case 'call': return (d.call_name || '').toLowerCase();
    case 'sire': return parentName(d.sire_id).toLowerCase();
    case 'dam': return parentName(d.dam_id).toLowerCase();
    case 'titles': return titleParts(d, store.titles).all.join(' ').toLowerCase();
    default: return d.registered_name.toLowerCase();
  }
}

function filtered() {
  let list = searchDogs(state.q, { sex: state.sex || null });
  const key = state.sort;
  if (state.q && key === 'name' && state.dir === 1) return list; // best matches first while searching
  list = [...list].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === vb) return a.registered_name.localeCompare(b.registered_name);
    if (va === '' || va === null) return 1;
    if (vb === '' || vb === null) return -1;
    return (va < vb ? -1 : 1) * state.dir;
  });
  return list;
}

function rowHtml(d, editable) {
  const tp = titleParts(d, store.titles);
  const sire = parentName(d.sire_id);
  const dam = parentName(d.dam_id);
  return `
    <tr data-id="${d.id}" tabindex="0">
      <td class="c-id">${d.id}</td>
      <td class="c-name"><span class="dog-name${tp.color ? ` nc-${tp.color}` : ''}">${esc(d.registered_name)}</span>
        <span class="sex-tag ${d.sex === 'M' ? 'm' : 'f'}" title="${d.sex === 'M' ? 'Male' : 'Female'}">${d.sex === 'M' ? 'M' : 'F'}</span></td>
      <td class="c-call">${esc(d.call_name || '')}</td>
      <td class="c-sire">${sire ? `<span class="m-label">Sire </span>${esc(sire)}` : '<span class="unknown">–</span>'}</td>
      <td class="c-dam">${dam ? `<span class="m-label">Dam </span>${esc(dam)}` : '<span class="unknown">–</span>'}</td>
      <td class="c-titles">${esc(tp.all.join(', '))}</td>
      <td class="c-act">
        <a class="icon-btn" href="#/pedigree/${d.id}" title="Pedigree" aria-label="Pedigree of ${esc(d.registered_name)}">${icons.tree}</a>
        ${editable ? `<button type="button" class="icon-btn" data-edit="${d.id}" title="Edit" aria-label="Edit ${esc(d.registered_name)}">${icons.pencil}</button>` : ''}
      </td>
    </tr>`;
}

export function renderSearch(container) {
  const editable = can('editor');
  document.title = 'Dogs – Pedigree';
  if (!store.dogs.size) {
    container.innerHTML = `
      <div class="empty-state">
        <h2>No dogs yet</h2>
        <p>${editable ? 'Add your first dog, or import your spreadsheet.' : 'Nothing has been entered yet.'}</p>
        ${editable ? `<div class="row-gap"><button type="button" class="btn primary" data-new>${icons.plus}<span>New dog</span></button>
        <a class="btn" href="#/data">${icons.upload}<span>Import spreadsheet</span></a></div>` : ''}
      </div>`;
    container.onclick = (e) => { if (e.target.closest('[data-new]')) openDogEditor(); };
    return;
  }

  container.innerHTML = `
    <div class="view-search">
      <div class="toolbar">
        <h1 class="page-title">Dogs</h1>
        <div class="search-box">
          ${icons.search}
          <input type="search" id="q" placeholder="Search by name, call name, registration no. or ID" value="${esc(state.q)}" autocomplete="off" aria-label="Search dogs">
        </div>
        <select id="sex-filter" aria-label="Sex">
          <option value="">All</option>
          <option value="M" ${state.sex === 'M' ? 'selected' : ''}>Males</option>
          <option value="F" ${state.sex === 'F' ? 'selected' : ''}>Females</option>
        </select>
        ${editable ? `<button type="button" class="btn primary" data-new>${icons.plus}<span>New dog</span></button>` : ''}
      </div>
      <p class="result-count muted" aria-live="polite"></p>
      <div class="table-wrap">
        <table class="dog-table">
          <thead><tr>${COLUMNS.map((c) => `<th class="${c.cls}" data-sort="${c.key}" scope="col" tabindex="0">${c.label}<span class="sort-ind"></span></th>`).join('')}<th class="c-act"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="more-wrap"></div>
    </div>`;

  const tbody = container.querySelector('tbody');
  const count = container.querySelector('.result-count');
  const more = container.querySelector('.more-wrap');

  function draw() {
    const list = filtered();
    const shown = list.slice(0, state.limit);
    tbody.innerHTML = shown.map((d) => rowHtml(d, editable)).join('') ||
      `<tr class="no-rows"><td colspan="7">No dogs match "${esc(state.q)}".${editable ? ` <button type="button" class="link-btn" data-new-named>Add "${esc(state.q)}" as a new dog</button>` : ''}</td></tr>`;
    count.textContent = state.q || state.sex
      ? `${list.length} of ${store.dogs.size} dogs`
      : `${store.dogs.size} dog${store.dogs.size === 1 ? '' : 's'}`;
    more.innerHTML = list.length > shown.length
      ? `<button type="button" class="btn" data-more>Show more (${list.length - shown.length} left)</button>`
      : '';
    container.querySelectorAll('th[data-sort]').forEach((th) => {
      const on = th.dataset.sort === state.sort;
      th.classList.toggle('sorted', on);
      th.setAttribute('aria-sort', on ? (state.dir === 1 ? 'ascending' : 'descending') : 'none');
      th.querySelector('.sort-ind').textContent = on ? (state.dir === 1 ? ' ▲' : ' ▼') : '';
    });
  }

  const q = container.querySelector('#q');
  q.addEventListener('input', debounce(() => { state.q = q.value; state.limit = 200; draw(); }, 80));
  container.querySelector('#sex-filter').addEventListener('change', (e) => { state.sex = e.target.value; draw(); });

  const sortBy = (key) => {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = 1; }
    draw();
  };

  container.onclick = (e) => {
    const th = e.target.closest('th[data-sort]');
    if (th) { sortBy(th.dataset.sort); return; }
    if (e.target.closest('[data-new]')) { openDogEditor(); return; }
    if (e.target.closest('[data-new-named]')) { openDogEditor({ presetName: state.q.trim() }); return; }
    if (e.target.closest('[data-more]')) { state.limit += 300; draw(); return; }
    const edit = e.target.closest('[data-edit]');
    if (edit) { openDogEditor({ id: Number(edit.dataset.edit) }); return; }
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-id]');
    if (tr) location.hash = `#/pedigree/${tr.dataset.id}`;
  };
  container.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    const th = e.target.closest('th[data-sort]');
    if (th) { sortBy(th.dataset.sort); return; }
    const tr = e.target.closest('tr[data-id]');
    if (tr && e.target === tr) location.hash = `#/pedigree/${tr.dataset.id}`;
  };

  draw();
  if (window.matchMedia('(min-width: 700px)').matches) q.focus();
}
