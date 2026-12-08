// Search-as-you-type box for choosing a sire or dam by registered name.
// get() returns { id } for a dog in the database, or { newName } for a name
// that isn't there yet (the server adds it when the form is saved).
import { store, searchDogs, dogByName } from '../store.js';
import { esc } from '../format.js';
import { icons } from '../ui.js';

let counter = 0;

export function createDogPicker({ label, sex, excludeId = null, valueId = null }) {
  const uid = `pick${++counter}`;
  const wrap = document.createElement('div');
  wrap.className = 'field picker';
  const sexWord = sex === 'M' ? 'male' : 'female';
  wrap.innerHTML = `
    <label for="${uid}">${esc(label)}</label>
    <div class="picker-field">
      <input id="${uid}" type="text" autocomplete="off" spellcheck="false"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${uid}-list"
        placeholder="Type to search ${sexWord} dogs…">
      <button type="button" class="picker-clear" title="Clear" aria-label="Clear ${esc(label)}">${icons.close}</button>
    </div>
    <ul class="picker-list" id="${uid}-list" role="listbox" hidden></ul>
    <div class="picker-hint" aria-live="polite"></div>`;
  const input = wrap.querySelector('input');
  const list = wrap.querySelector('.picker-list');
  const hint = wrap.querySelector('.picker-hint');
  const clear = wrap.querySelector('.picker-clear');

  let selectedId = null;
  let options = [];
  let active = -1;

  function setSelected(dog) {
    selectedId = dog ? dog.id : null;
    input.value = dog ? dog.registered_name : input.value;
    updateHint();
  }

  function updateHint() {
    const text = input.value.trim();
    clear.hidden = !text;
    wrap.classList.remove('is-new', 'is-wrong');
    if (!text || selectedId) {
      hint.textContent = '';
      return;
    }
    const exact = dogByName(text);
    if (exact && exact.sex !== sex) {
      wrap.classList.add('is-wrong');
      hint.textContent = `${exact.registered_name} is ${exact.sex === 'M' ? 'male' : 'female'}, so it can't be the ${label.toLowerCase()}.`;
    } else if (exact && exact.id === excludeId) {
      wrap.classList.add('is-wrong');
      hint.textContent = 'A dog can\'t be its own parent.';
    } else {
      wrap.classList.add('is-new');
      hint.textContent = `Not in the database yet. It will be added as a new ${sexWord} dog when you save.`;
    }
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    active = -1;
  }

  function open() {
    const q = input.value.trim();
    options = searchDogs(q, { sex, excludeId, limit: 8 });
    if (!options.length) { close(); return; }
    list.innerHTML = options.map((d, i) => `
      <li role="option" id="${uid}-o${i}" data-i="${i}" class="${d.id === selectedId ? 'current' : ''}">
        <span class="opt-name">${esc(d.registered_name)}</span>
        <span class="opt-meta">${d.call_name ? `${esc(d.call_name)} · ` : ''}ID ${d.id}</span>
      </li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(-1);
  }

  function highlight(i) {
    active = i;
    [...list.children].forEach((li, n) => li.classList.toggle('active', n === i));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', `${uid}-o${i}`);
      list.children[i]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  input.addEventListener('input', () => {
    selectedId = null;
    const exact = dogByName(input.value);
    if (exact && exact.sex === sex && exact.id !== excludeId) selectedId = exact.id;
    updateHint();
    open();
  });
  input.addEventListener('focus', () => { if (!selectedId) open(); });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (list.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { open(); e.preventDefault(); return; }
    if (e.key === 'ArrowDown') { highlight(Math.min(options.length - 1, active + 1)); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { highlight(Math.max(0, active - 1)); e.preventDefault(); }
    else if (e.key === 'Enter' && !list.hidden && active >= 0) { setSelected(options[active]); close(); e.preventDefault(); }
    else if (e.key === 'Escape' && !list.hidden) { close(); e.preventDefault(); e.stopPropagation(); }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    e.preventDefault();
    setSelected(options[Number(li.dataset.i)]);
    close();
  });
  clear.addEventListener('click', () => {
    selectedId = null;
    input.value = '';
    updateHint();
    input.focus();
  });

  if (valueId && store.dogs.get(valueId)) setSelected(store.dogs.get(valueId));
  else updateHint();

  return {
    el: wrap,
    input,
    get() {
      const text = input.value.replace(/\s+/g, ' ').trim();
      if (selectedId) return { id: selectedId, newName: null };
      if (!text) return { id: null, newName: null };
      return { id: null, newName: text };
    },
  };
}
