// The edit window for a dog. Opened from the search list, the pedigree
// (pencil or "Add sire"/"Add dam"), or the "New dog" button.
import { store, can, upsertDogs, removeDog, sortedTitles, searchDogs } from '../store.js';
import { api } from '../api.js';
import { esc, fullName } from '../format.js';
import { COLORS } from '../constants.js';
import { icons, toast, confirmBox, setBusy } from '../ui.js';
import { createDogPicker } from './picker.js';

/** Body for PUT /api/dogs/:id built from a dog already in memory. */
export function payloadFromDog(dog, changes = {}) {
  return {
    dog: {
      registered_name: dog.registered_name,
      call_name: dog.call_name,
      sex: dog.sex,
      sire_id: dog.sire_id,
      dam_id: dog.dam_id,
      date_of_birth: dog.date_of_birth,
      registration_no: dog.registration_no,
      color: dog.color,
      breeder: dog.breeder,
      owner: dog.owner,
      notes: dog.notes,
      title_ids: dog.title_ids || [],
      ...changes,
    },
  };
}

function titlesFieldset(selected) {
  const groups = new Map();
  for (const t of sortedTitles()) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category).push(t);
  }
  const sel = new Set(selected);
  let html = '';
  let first = true;
  for (const [cat, list] of groups) {
    const count = list.filter((t) => sel.has(t.id)).length;
    const open = first || count > 0;
    first = false;
    html += `
      <details class="title-group" ${open ? 'open' : ''}>
        <summary>${esc(cat)} <span class="count">${count ? `${count} selected` : ''}</span></summary>
        <div class="checks">
          ${list.map((t) => `
            <label class="chk ${t.name_color ? `nc-${t.name_color}` : ''}">
              <input type="checkbox" name="title" value="${t.id}" ${sel.has(t.id) ? 'checked' : ''}>
              <b>${esc(t.abbreviation)}</b> <span>${esc(t.name)}</span>
            </label>`).join('')}
        </div>
      </details>`;
  }
  return html || '<p class="muted">No titles yet. Add them on the Titles page.</p>';
}

/**
 * id:     edit this dog (omit for a new dog)
 * linkAs: { childId, role: 'sire'|'dam' } - add a parent from the pedigree
 */
export function openDogEditor({ id = null, linkAs = null, presetName = '' } = {}) {
  if (!can('editor')) return;
  const dog = id ? store.dogs.get(id) : null;
  if (id && !dog) { toast('That dog was not found. It may have been deleted.', 'error'); return; }
  const child = linkAs ? store.dogs.get(linkAs.childId) : null;
  const lockedSex = linkAs ? (linkAs.role === 'sire' ? 'M' : 'F') : null;
  const heading = dog
    ? 'Edit dog'
    : linkAs
      ? `Add the ${linkAs.role} of ${child ? child.registered_name : ''}`
      : 'New dog';
  const sex = lockedSex || dog?.sex || '';
  const colorOptions = [...COLORS];
  if (dog?.color && !colorOptions.includes(dog.color)) colorOptions.push(dog.color);

  const dlg = document.createElement('dialog');
  dlg.className = 'modal editor';
  dlg.innerHTML = `
    <form class="modal-body" novalidate>
      <header class="modal-head">
        <h2>${esc(heading)}</h2>
        ${dog ? `<span class="muted">ID ${dog.id}</span>` : ''}
        <button type="button" class="icon-btn" data-close aria-label="Close">${icons.close}</button>
      </header>
      <div class="form-error" role="alert" hidden></div>
      ${linkAs ? `<p class="hint">Type the ${linkAs.role}'s registered name. If it's already in the database, pick it from the list. Otherwise fill in what you know and save.</p>` : ''}
      <div class="grid2">
        <div class="field span2 name-field">
          <label for="f-name">Registered name <span class="req">*</span></label>
          <input id="f-name" name="registered_name" type="text" required autocomplete="off" value="${esc(dog?.registered_name || presetName)}" placeholder="Without titles, e.g. Sheeba's Summer Rose">
          ${linkAs ? '<ul class="existing-list" hidden></ul>' : ''}
        </div>
        <div class="field">
          <label for="f-call">Call name</label>
          <input id="f-call" name="call_name" type="text" autocomplete="off" value="${esc(dog?.call_name || '')}">
        </div>
        <div class="field">
          <span class="label">Sex <span class="req">*</span></span>
          <div class="seg" role="radiogroup" aria-label="Sex">
            <label><input type="radio" name="sex" value="M" ${sex === 'M' ? 'checked' : ''} ${lockedSex && lockedSex !== 'M' ? 'disabled' : ''}><span>${icons.male}Male</span></label>
            <label><input type="radio" name="sex" value="F" ${sex === 'F' ? 'checked' : ''} ${lockedSex && lockedSex !== 'F' ? 'disabled' : ''}><span>${icons.female}Female</span></label>
          </div>
        </div>
        <div class="slot-sire"></div>
        <div class="slot-dam"></div>
        <div class="field">
          <label for="f-dob">Date of birth</label>
          <input id="f-dob" name="date_of_birth" type="date" value="${esc(dog?.date_of_birth || '')}" max="2100-12-31">
        </div>
        <div class="field">
          <label for="f-reg">Registration no.</label>
          <input id="f-reg" name="registration_no" type="text" autocomplete="off" value="${esc(dog?.registration_no || '')}">
        </div>
        <div class="field">
          <label for="f-color">Color</label>
          <select id="f-color" name="color">
            <option value=""></option>
            ${colorOptions.map((c) => `<option ${dog?.color === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="f-breeder">Breeder</label>
          <input id="f-breeder" name="breeder" type="text" autocomplete="off" list="breeder-list" value="${esc(dog?.breeder || '')}">
        </div>
        <div class="field">
          <label for="f-owner">Owner</label>
          <input id="f-owner" name="owner" type="text" autocomplete="off" list="breeder-list" value="${esc(dog?.owner || '')}">
        </div>
        <fieldset class="field span2 titles">
          <legend>Titles <span class="muted small">Champions show in red, Grand Champions in purple</span></legend>
          ${titlesFieldset(dog?.title_ids || [])}
        </fieldset>
        <div class="field span2">
          <label for="f-notes">Notes <span class="muted small">(not printed)</span></label>
          <textarea id="f-notes" name="notes" rows="3">${esc(dog?.notes || '')}</textarea>
        </div>
      </div>
      <datalist id="breeder-list">${[...new Set([...store.dogs.values()].flatMap((d) => [d.breeder, d.owner]).filter(Boolean))].sort().slice(0, 300).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <footer class="modal-actions">
        ${dog ? '<button type="button" class="btn danger ghost" data-delete>Delete…</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn primary" data-save>Save</button>
      </footer>
    </form>`;
  document.body.appendChild(dlg);

  const form = dlg.querySelector('form');
  const errorBox = dlg.querySelector('.form-error');
  const sire = createDogPicker({ label: 'Sire', sex: 'M', excludeId: dog?.id || null, valueId: dog?.sire_id || null });
  const dam = createDogPicker({ label: 'Dam', sex: 'F', excludeId: dog?.id || null, valueId: dog?.dam_id || null });
  dlg.querySelector('.slot-sire').replaceWith(sire.el);
  dlg.querySelector('.slot-dam').replaceWith(dam.el);

  const showError = (msg) => {
    errorBox.textContent = msg;
    errorBox.hidden = !msg;
    if (msg) errorBox.scrollIntoView({ block: 'nearest' });
  };

  // Count of checked titles in each group.
  form.addEventListener('change', (e) => {
    if (e.target.name !== 'title') return;
    const group = e.target.closest('.title-group');
    const n = group.querySelectorAll('input:checked').length;
    group.querySelector('.count').textContent = n ? `${n} selected` : '';
  });

  // When adding a parent: offer existing dogs of the right sex as you type.
  if (linkAs) {
    const nameInput = dlg.querySelector('#f-name');
    const listEl = dlg.querySelector('.existing-list');
    const refresh = () => {
      const q = nameInput.value.trim();
      const found = q.length >= 2 ? searchDogs(q, { sex: lockedSex, excludeId: linkAs.childId, limit: 5 }) : [];
      listEl.hidden = !found.length;
      listEl.innerHTML = found.length
        ? `<li class="existing-head">Already in the database:</li>${found.map((d) => `
            <li><span>${esc(fullName(d, store.titles))}${d.call_name ? ` <span class="muted">(${esc(d.call_name)})</span>` : ''}</span>
            <button type="button" class="btn small" data-use="${d.id}">Use this dog</button></li>`).join('')}`
        : '';
    };
    nameInput.addEventListener('input', refresh);
    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-use]');
      if (!btn) return;
      const childDog = store.dogs.get(linkAs.childId);
      setBusy(btn, true);
      try {
        const res = await api('PUT', `/api/dogs/${childDog.id}`, payloadFromDog(childDog, { [`${linkAs.role}_id`]: Number(btn.dataset.use) }));
        upsertDogs(res.dogs);
        toast(`${linkAs.role === 'sire' ? 'Sire' : 'Dam'} added.`);
        dlg.close();
      } catch (err) {
        setBusy(btn, false);
        showError(err.message);
      }
    });
  }

  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());

  const del = dlg.querySelector('[data-delete]');
  if (del) {
    del.addEventListener('click', async () => {
      const kids = [...store.dogs.values()].filter((d) => d.sire_id === dog.id || d.dam_id === dog.id).length;
      const ok = await confirmBox({
        title: 'Delete this dog?',
        message: `${dog.registered_name} will be removed from the database.${kids ? ` It is listed as a parent of ${kids} dog${kids === 1 ? '' : 's'}; those dogs will show this parent as unknown.` : ''} This can't be undone.`,
        confirmText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      setBusy(del, true);
      try {
        const res = await api('DELETE', `/api/dogs/${dog.id}`);
        removeDog(dog.id);
        upsertDogs(res.dogs);
        toast('Dog deleted.');
        dlg.close();
        if (location.hash === `#/pedigree/${dog.id}`) location.hash = '#/dogs';
      } catch (err) {
        setBusy(del, false);
        showError(err.message);
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const fd = new FormData(form);
    const s = sire.get();
    const d = dam.get();
    const body = {
      dog: {
        registered_name: fd.get('registered_name'),
        call_name: fd.get('call_name'),
        sex: lockedSex || fd.get('sex'),
        sire_id: s.id,
        sire_new: s.newName,
        dam_id: d.id,
        dam_new: d.newName,
        date_of_birth: fd.get('date_of_birth'),
        registration_no: fd.get('registration_no'),
        color: fd.get('color'),
        breeder: fd.get('breeder'),
        owner: fd.get('owner'),
        notes: fd.get('notes'),
        title_ids: fd.getAll('title').map(Number),
      },
    };
    if (!String(body.dog.registered_name || '').trim()) { showError('Registered name is required.'); return; }
    if (!body.dog.sex) { showError('Please choose Male or Female.'); return; }
    if (linkAs) body.link_as = { child_id: linkAs.childId, role: linkAs.role };
    const btn = dlg.querySelector('[data-save]');
    setBusy(btn, true, 'Saving');
    try {
      const res = dog ? await api('PUT', `/api/dogs/${dog.id}`, body) : await api('POST', '/api/dogs', body);
      upsertDogs(res.dogs);
      toast(dog ? 'Saved.' : linkAs ? `${linkAs.role === 'sire' ? 'Sire' : 'Dam'} added.` : 'Dog added.');
      dlg.close();
      if (!dog && !linkAs) location.hash = `#/pedigree/${res.id}`;
    } catch (err) {
      setBusy(btn, false);
      showError(err.message);
    }
  });

  dlg.showModal();
  const focusEl = dlg.querySelector('#f-name');
  focusEl.focus();
  if (!dog) focusEl.select();
}
