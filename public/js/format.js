// Display helpers: escaping, names with titles, champion colors, dates.

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const SEX_LABEL = { M: 'Male', F: 'Female' };

/** Titles of a dog, split into before/after the name, in display order, plus the name color. */
export function titleParts(dog, titlesById) {
  const list = (dog?.title_ids || [])
    .map((id) => titlesById.get(id))
    .filter(Boolean)
    .sort((a, b) => a.display_order - b.display_order || a.abbreviation.localeCompare(b.abbreviation));
  const before = list.filter((t) => t.placement === 'before').map((t) => t.abbreviation);
  const after = list.filter((t) => t.placement !== 'before').map((t) => t.abbreviation);
  let color = null;
  if (list.some((t) => t.name_color === 'purple')) color = 'purple';
  else if (list.some((t) => t.name_color === 'red')) color = 'red';
  return { before, after, all: list.map((t) => t.abbreviation), color };
}

/** "GCHB CH Registered Name CGC" */
export function fullName(dog, titlesById) {
  if (!dog) return '';
  const { before, after } = titleParts(dog, titlesById);
  return [...before, dog.registered_name, ...after].join(' ');
}

/** HTML for a name with its titles, colored for Champion (red) or Grand Champion (purple). */
export function nameHtml(dog, titlesById) {
  if (!dog) return '';
  const { before, after, color } = titleParts(dog, titlesById);
  const pre = before.length ? `<span class="t-pre">${esc(before.join(' '))}</span> ` : '';
  const post = after.length ? ` <span class="t-post">${esc(after.join(' '))}</span>` : '';
  return `<span class="dog-name${color ? ` nc-${color}` : ''}">${pre}<span class="rn">${esc(dog.registered_name)}</span>${post}</span>`;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** '2025-04-12' -> 'April 12, 2025' (no time zone shifts). */
export function longDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

/** '2025-04-12' -> '4/12/2025' */
export function shortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}/${d}/${y}`;
}

export function todayLong() {
  const d = new Date();
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
