// The data loaded from the server, kept in memory so searching and
// pedigrees are instant. Updated in place after each save.

const RANK = { viewer: 1, editor: 2, admin: 3 };

export const store = {
  me: null,
  dogs: new Map(),
  titles: new Map(),
};

const listeners = new Set();
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  for (const fn of listeners) fn();
}

export function setData({ me, dogs, titles }) {
  if (me) store.me = me;
  if (dogs) store.dogs = new Map(dogs.map((d) => [d.id, d]));
  if (titles) store.titles = new Map(titles.map((t) => [t.id, t]));
  emit();
}

export function upsertDogs(list = []) {
  for (const d of list) store.dogs.set(d.id, d);
  emit();
}

export function removeDog(id) {
  store.dogs.delete(id);
  for (const d of store.dogs.values()) {
    if (d.sire_id === id) d.sire_id = null;
    if (d.dam_id === id) d.dam_id = null;
  }
  emit();
}

export function upsertTitle(t) {
  store.titles.set(t.id, t);
  emit();
}

export function removeTitle(id) {
  store.titles.delete(id);
  emit();
}

export function can(role) {
  return (RANK[store.me?.role] || 0) >= RANK[role];
}

export function sortedTitles() {
  return [...store.titles.values()].sort((a, b) => a.display_order - b.display_order || a.abbreviation.localeCompare(b.abbreviation));
}

export function dogByName(name) {
  const key = String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!key) return null;
  for (const d of store.dogs.values()) if (d.registered_name.toLowerCase() === key) return d;
  return null;
}

/** Dogs matching a search, best matches first. */
export function searchDogs(query, { sex = null, excludeId = null, limit = Infinity } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const out = [];
  for (const d of store.dogs.values()) {
    if (sex && d.sex !== sex) continue;
    if (excludeId && d.id === excludeId) continue;
    if (!q) { out.push([3, d]); continue; }
    const name = d.registered_name.toLowerCase();
    const call = (d.call_name || '').toLowerCase();
    let score = 0;
    if (String(d.id) === q) score = 10;
    else if (name.startsWith(q)) score = 8;
    else if (call.startsWith(q)) score = 7;
    else if (name.split(/[\s'-]+/).some((w) => w.startsWith(q))) score = 6;
    else if (name.includes(q)) score = 5;
    else if (call.includes(q)) score = 4;
    else if ((d.registration_no || '').toLowerCase().includes(q)) score = 4;
    else if (q.split(/\s+/).every((part) => name.includes(part) || call.includes(part))) score = 2;
    if (score) out.push([score, d]);
  }
  out.sort((a, b) => b[0] - a[0] || a[1].registered_name.localeCompare(b[1].registered_name));
  return out.slice(0, limit).map(([, d]) => d);
}
