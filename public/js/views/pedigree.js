// The pedigree screen and printout. Generations are counted the way Karin
// counts them: the dog itself is generation 1, so a "5-generation pedigree"
// shows the dog plus 4 generations of ancestors (3 on phones).
import { store, can } from '../store.js';
import { esc, nameHtml, fullName, longDate, SEX_LABEL, todayLong } from '../format.js';
import { icons, setBusy, toast } from '../ui.js';
import { openDogEditor } from './editor.js';

const SCREEN_GENS = 4; // generations of ancestors on computers and iPads
const PRINT_GENS = 4; // generations of ancestors on the printout

/** slots[1] = the dog, slots[2] = sire, slots[3] = dam, slots[2n] / slots[2n+1] = parents of slots[n]. */
export function ancestorSlots(dog, gens) {
  const slots = new Array(2 ** (gens + 1)).fill(null);
  slots[1] = dog;
  for (let i = 1; i < 2 ** gens; i++) {
    const d = slots[i];
    if (!d) continue;
    slots[2 * i] = (d.sire_id && store.dogs.get(d.sire_id)) || null;
    slots[2 * i + 1] = (d.dam_id && store.dogs.get(d.dam_id)) || null;
  }
  return slots;
}

function facts(dog) {
  return [
    ['Call name', dog.call_name],
    ['Sex', SEX_LABEL[dog.sex]],
    ['Born', longDate(dog.date_of_birth)],
    ['Reg. No.', dog.registration_no],
    ['Color', dog.color],
    ['Breeder', dog.breeder],
    ['Owner', dog.owner],
  ].filter(([, v]) => v);
}

function subjectBox(dog, { forPrint, editable }) {
  const pen = editable
    ? `<button type="button" class="edit-pen" data-edit="${dog.id}" title="Edit this dog" aria-label="Edit ${esc(dog.registered_name)}">${icons.pencil}</button>`
    : '';
  return `
    <div class="pbox subject-box">
      ${pen}
      <div class="subject-name">${nameHtml(dog, store.titles)}</div>
      <dl class="facts">${facts(dog).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    </div>`;
}

function ancestorBox(d, g, { forPrint, editable, role, child }) {
  if (!d) {
    if (editable && child) {
      return `<button type="button" class="pbox add" data-add="${role}" data-child="${child.id}" title="Add the ${role} of ${esc(child.registered_name)}">${icons.plus}<span>Add ${role}</span></button>`;
    }
    return '<div class="pbox blank"></div>';
  }
  const call = !forPrint && g <= 3 && d.call_name ? `<span class="call">${esc(d.call_name)}</span>` : '';
  const pen = editable
    ? `<button type="button" class="edit-pen" data-edit="${d.id}" title="Edit" aria-label="Edit ${esc(d.registered_name)}">${icons.pencil}</button>`
    : '';
  const inner = `${nameHtml(d, store.titles)}${call}`;
  const link = forPrint
    ? `<div class="plink">${inner}</div>`
    : `<a class="plink" href="#/pedigree/${d.id}" title="Show the pedigree of ${esc(fullName(d, store.titles))}">${inner}</a>`;
  return `<div class="pbox has">${link}${pen}</div>`;
}

/** The bracket tree. withSubject: put the dog itself in the first column. */
export function treeHtml(dog, gens, { forPrint = false, withSubject = true } = {}) {
  const slots = ancestorSlots(dog, gens);
  const rows = 2 ** gens;
  const editable = !forPrint && can('editor');
  const first = withSubject ? 1 : 0;
  let cells = '';
  if (withSubject) {
    const stub = editable || slots[2] || slots[3] ? ' stub' : '';
    cells += `<div class="pc subject${stub}" style="grid-row:1 / span ${rows};grid-column:1">${subjectBox(dog, { forPrint, editable })}</div>`;
  }
  for (let g = 1; g <= gens; g++) {
    const span = rows / 2 ** g;
    for (let i = 2 ** g; i < 2 ** (g + 1); i++) {
      const pos = i - 2 ** g;
      const child = slots[i >> 1];
      const d = slots[i];
      const role = i % 2 === 0 ? 'sire' : 'dam';
      const cls = ['pc', `g${g}`, role];
      // Nothing to draw when the child is unknown, or (read-only) when both parents are unknown.
      if (!child || (!d && !editable && !slots[i ^ 1])) cls.push('void');
      else if (!d) cls.push('empty');
      // Line out to the right when this dog's own parents are drawn in the next column.
      if (d && g < gens && (editable || slots[2 * i] || slots[2 * i + 1])) cls.push('stub');
      if (g === gens) cls.push('last');
      const content = child ? ancestorBox(d, g, { forPrint, editable, role, child }) : '';
      cells += `<div class="${cls.join(' ')}" style="grid-row:${pos * span + 1} / span ${span};grid-column:${g + first}">${content}</div>`;
    }
  }
  return `<div class="ptree gens-${gens}${withSubject ? ' with-subject' : ''}${forPrint ? ' for-print' : ''}" style="--rows:${rows}">${cells}</div>`;
}

export function renderPedigree(container, id) {
  const dog = store.dogs.get(id);
  if (!dog) {
    container.innerHTML = `
      <div class="empty-state">
        <h2>Dog not found</h2>
        <p>This dog may have been deleted.</p>
        <a class="btn primary" href="#/dogs">Back to the dog list</a>
      </div>`;
    return;
  }
  const editable = can('editor');
  container.innerHTML = `
    <div class="view-pedigree">
      <div class="toolbar no-print">
        <a class="btn ghost" href="#/dogs">${icons.back}<span>Dogs</span></a>
        <h1 class="page-title pedigree-title">${nameHtml(dog, store.titles)}</h1>
        <div class="toolbar-actions">
          ${editable ? `<button type="button" class="btn" data-edit="${dog.id}">${icons.pencil}<span>Edit</span></button>` : ''}
          <button type="button" class="btn" data-share-image title="Make a picture of the printed pedigree to send by text or email">${icons.share}<span>Share Image</span></button>
          <button type="button" class="btn primary" data-print>${icons.print}<span>Print / PDF</span></button>
        </div>
      </div>
      <p class="hint no-print">Click a name to see that dog's pedigree.${editable ? ' Use the pencil to edit a dog, or <b>Add sire</b> / <b>Add dam</b> to fill in a missing parent.' : ''}</p>
      <div class="sheet screen-only wide-only">${treeHtml(dog, SCREEN_GENS)}</div>
      <div class="screen-only phone-only">
        <div class="phone-subject">${subjectBox(dog, { forPrint: false, editable })}</div>
        <div class="phone-tree">${treeHtml(dog, 3, { withSubject: false })}</div>
        <p class="hint">Showing 3 generations. Tap a name to go further back.</p>
      </div>
      <div class="print-sheet" aria-hidden="true">
        <div class="sheet-frame">
          <header class="sheet-head"><h1><span class="gen-count">${PRINT_GENS + 1}G</span> Pedigree</h1></header>
          ${treeHtml(dog, PRINT_GENS, { forPrint: true })}
          <div class="sheet-printed">Printed ${esc(todayLong())}</div>
        </div>
      </div>
    </div>`;

  container.onclick = (e) => {
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      e.preventDefault();
      openDogEditor({ id: Number(edit.dataset.edit) });
      return;
    }
    const add = e.target.closest('[data-add]');
    if (add) {
      e.preventDefault();
      const role = add.dataset.add;
      openDogEditor({ linkAs: { childId: Number(add.dataset.child), role } });
      return;
    }
    const share = e.target.closest('[data-share-image]');
    if (share) {
      e.preventDefault();
      shareImage(dog, share);
      return;
    }
    if (e.target.closest('[data-print]')) {
      window.print();
    }
  };
  document.title = `${dog.registered_name} – Pedigree`;
}

/** Make the picture, then send it to the device's share menu (phones and iPads) or show it with Save / Share buttons. */
async function shareImage(dog, button) {
  setBusy(button, true, 'Making picture…');
  let made;
  try {
    const mod = await import('../share-image.js');
    made = { ...(await mod.makePedigreeImage(dog)), mod };
  } catch (err) {
    setBusy(button, false);
    toast(err?.message || 'The picture could not be made.', 'error');
    return;
  }
  setBusy(button, false);
  const { file, url, mod } = made;
  const title = `${dog.registered_name} pedigree`;
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (touch && mod.canShareFile(file)) {
    const result = await mod.shareFile(file, title);
    if (result !== 'blocked') { URL.revokeObjectURL(url); return; }
  }
  showImageDialog({ file, url, title, mod });
}

function showImageDialog({ file, url, title, mod }) {
  const canShare = mod.canShareFile(file);
  const dlg = document.createElement('dialog');
  dlg.className = 'modal image-modal';
  dlg.innerHTML = `
    <form method="dialog" class="modal-body">
      <div class="modal-head">
        <h2>Pedigree picture</h2>
        <button value="close" class="icon-btn" aria-label="Close">${icons.close}</button>
      </div>
      <img class="share-preview" src="${url}" alt="${esc(title)}">
      <p class="muted small">${canShare ? 'Share sends it to Messages, Mail and other apps.' : 'Save the picture, then attach it to a text or email.'}${'ontouchstart' in window ? ' You can also press and hold the picture to save or share it.' : ''}</p>
      <div class="modal-actions">
        <button value="close" class="btn">Close</button>
        <span class="spacer"></span>
        <button type="button" class="btn" data-save>${icons.download}<span>Save image</span></button>
        ${canShare ? `<button type="button" class="btn primary" data-share>${icons.share}<span>Share…</span></button>` : ''}
      </div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', async (e) => {
    if (e.target.closest('[data-save]')) mod.downloadUrl(url, file.name);
    if (e.target.closest('[data-share]')) {
      const result = await mod.shareFile(file, title);
      if (result === 'shared') dlg.close();
      else if (result === 'blocked') toast('Sharing isn\'t available here. Use Save image instead.', 'error');
    }
  });
  dlg.addEventListener('close', () => { URL.revokeObjectURL(url); dlg.remove(); });
  dlg.showModal();
}
