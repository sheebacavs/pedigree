// Pure rules for the pedigree database: cleaning input, checking a dog before
// it is saved, and planning a spreadsheet import. No database access here, so
// everything in this file can be unit-tested (see tests/logic.test.mjs).

export const COLORS = ['Blenheim', 'Ruby', 'Tricolor', 'Black and Tan'];
export const MAX_NAME = 200;
export const MAX_TEXT = 200;
export const MAX_NOTES = 4000;

/** Collapse runs of whitespace and trim. Empty -> null. */
export function cleanText(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

/** Like cleanText but keeps line breaks (for notes). */
export function cleanMultiline(value) {
  if (value === null || value === undefined) return null;
  const s = String(value)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s === '' ? null : s;
}

/** Key used to match registered names regardless of capitals and spacing. */
export function nameKey(value) {
  return (cleanText(value) || '').toLowerCase();
}

/** 'M', 'F', null (blank) or undefined (not understood). */
export function parseSex(value) {
  const s = (cleanText(value) || '').toLowerCase();
  if (!s) return null;
  if (['m', 'male', 'dog', 'stud', 'sire'].includes(s)) return 'M';
  if (['f', 'female', 'bitch', 'dam'].includes(s)) return 'F';
  return undefined;
}

/** Standard spelling for the four Cavalier colors; anything else is kept as typed. */
export function parseColor(value) {
  const s = cleanText(value);
  if (!s) return null;
  const key = s.toLowerCase().replace(/&/g, 'and').replace(/[-\s]+/g, ' ').trim();
  const known = {
    blenheim: 'Blenheim',
    ruby: 'Ruby',
    tricolor: 'Tricolor',
    tricolour: 'Tricolor',
    'tri color': 'Tricolor',
    'tri colour': 'Tricolor',
    tri: 'Tricolor',
    'black and tan': 'Black and Tan',
    'b and t': 'Black and Tan',
    'b/t': 'Black and Tan',
  };
  return known[key] || s.slice(0, MAX_TEXT);
}

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return undefined;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return undefined;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > days) return undefined;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Spreadsheet day number (1900 date system) -> 'YYYY-MM-DD'. */
export function excelSerialToIso(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 1 || n > 100000) return undefined;
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000;
  const d = new Date(ms);
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Accepts 2025-04-12, 4/12/2025, 4/12/25, Apr 12, 2025, 12 April 2025,
 * or a spreadsheet day number. Returns 'YYYY-MM-DD', null for blank,
 * or undefined when the value is not a date.
 */
export function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return excelSerialToIso(value);
  const s = cleanText(value);
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) {
    return isoDate(+m[1], +m[2], +m[3]);
  }
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    let y = +m[3];
    if (m[3].length === 2) {
      const thisYear = new Date().getFullYear() % 100;
      y += y > thisYear ? 1900 : 2000;
    }
    return isoDate(y, +m[1], +m[2]);
  }
  if ((m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/))) {
    const mo = MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase().startsWith('sept') ? 4 : 3)];
    return mo ? isoDate(+m[3], mo, +m[2]) : undefined;
  }
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/))) {
    const mo = MONTHS[m[2].toLowerCase().slice(0, 3)];
    return mo ? isoDate(+m[3], mo, +m[1]) : undefined;
  }
  if (/^\d{4,5}(\.\d+)?$/.test(s)) return excelSerialToIso(Number(s));
  return undefined;
}

/** "GCHB, CH; CGC" -> ['GCHB', 'CH', 'CGC'] */
export function splitTitles(value) {
  const s = cleanText(value);
  if (!s) return [];
  return s.split(/[,;\n]+/).map((t) => cleanText(t)).filter(Boolean);
}

/** 'before' | 'after' | null (blank) | undefined (not understood). */
export function parsePlacement(value) {
  const s = (cleanText(value) || '').toLowerCase();
  if (!s) return null;
  if (s.startsWith('before') || s === 'prefix' || s === 'pre') return 'before';
  if (s.startsWith('after') || s === 'suffix' || s === 'post') return 'after';
  return undefined;
}

/** 'red' | 'purple' | null (none) | undefined (not understood). */
export function parseNameColor(value) {
  const s = (cleanText(value) || '').toLowerCase();
  if (!s || s === 'none' || s === '-' || s === 'black' || s === 'normal') return null;
  if (s === 'red') return 'red';
  if (s === 'purple') return 'purple';
  return undefined;
}

/**
 * True when `targetId` is `fromId` itself or one of its ancestors.
 * graph: Map(id -> { sire, dam })
 */
export function reaches(graph, fromId, targetId) {
  const stack = [fromId];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (id === null || id === undefined || seen.has(id)) continue;
    if (id === targetId) return true;
    seen.add(id);
    const node = graph.get(id);
    if (node) stack.push(node.sire, node.dam);
  }
  return false;
}

function toId(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function limit(value, max) {
  return value === null ? null : value.slice(0, max);
}

/**
 * Check one dog before it is created or updated.
 *
 * input: { registered_name, call_name, sex, sire_id, dam_id, sire_new, dam_new,
 *          date_of_birth, registration_no, color, breeder, owner, notes, title_ids }
 * ctx:   { dogs: Map(id -> {id, registered_name, sex, sire_id, dam_id}),
 *          titleIds: Set(id), selfId: id | null }
 *
 * Returns { errors: [string], value } where value is cleaned and ready to save.
 * sire_new / dam_new (a name typed for a parent that is not in the database yet)
 * become value.sire_new / value.dam_new = { registered_name, sex } unless the name
 * matches an existing dog, in which case that dog is used.
 */
export function validateDog(input, ctx) {
  const errors = [];
  const { dogs, titleIds } = ctx;
  const selfId = ctx.selfId ?? null;
  const byKey = new Map();
  for (const d of dogs.values()) byKey.set(nameKey(d.registered_name), d);

  const name = limit(cleanText(input.registered_name), MAX_NAME);
  if (!name) {
    errors.push('Registered name is required.');
  } else {
    const other = byKey.get(nameKey(name));
    if (other && other.id !== selfId) {
      errors.push(`Another dog (ID ${other.id}) already has the registered name "${other.registered_name}".`);
    }
  }

  const sex = parseSex(input.sex);
  if (!sex) errors.push('Sex must be Male or Female.');

  if (selfId !== null && sex) {
    for (const d of dogs.values()) {
      if (sex === 'F' && d.sire_id === selfId) {
        errors.push(`This dog is the sire of ${d.registered_name}, so it must stay Male.`);
        break;
      }
      if (sex === 'M' && d.dam_id === selfId) {
        errors.push(`This dog is the dam of ${d.registered_name}, so it must stay Female.`);
        break;
      }
    }
  }

  // Graph with this dog's proposed parents, used for the loop check.
  const graph = new Map();
  for (const d of dogs.values()) graph.set(d.id, { sire: d.sire_id, dam: d.dam_id });

  const parent = (role) => {
    const label = role === 'sire' ? 'Sire' : 'Dam';
    const wantSex = role === 'sire' ? 'M' : 'F';
    const wantWord = role === 'sire' ? 'male' : 'female';
    let id = toId(input[`${role}_id`]);
    let newParent = null;
    if (id === undefined) {
      errors.push(`${label} is not a valid dog.`);
      return { id: null, newParent: null };
    }
    if (id === null) {
      const typed = limit(cleanText(input[`${role}_new`]), MAX_NAME);
      if (typed) {
        const existing = byKey.get(nameKey(typed));
        if (existing) {
          id = existing.id;
        } else if (name && nameKey(typed) === nameKey(name)) {
          errors.push(`A dog can't be its own ${role}.`);
          return { id: null, newParent: null };
        } else {
          newParent = { registered_name: typed, sex: wantSex };
        }
      }
    }
    if (id !== null) {
      const p = dogs.get(id);
      if (!p) {
        errors.push(`${label} (ID ${id}) was not found. It may have been deleted.`);
        return { id: null, newParent: null };
      }
      if (selfId !== null && id === selfId) {
        errors.push(`A dog can't be its own ${role}.`);
        return { id: null, newParent: null };
      }
      if (p.sex !== wantSex) {
        errors.push(`${p.registered_name} is not ${wantWord}, so it can't be the ${role}.`);
        return { id: null, newParent: null };
      }
      if (selfId !== null && reaches(graph, id, selfId)) {
        errors.push(`${p.registered_name} is a descendant of this dog, so it can't be its ${role}.`);
        return { id: null, newParent: null };
      }
    }
    return { id, newParent };
  };

  const sire = parent('sire');
  const dam = parent('dam');
  if (sire.newParent && dam.newParent && nameKey(sire.newParent.registered_name) === nameKey(dam.newParent.registered_name)) {
    errors.push('The sire and dam can\'t be the same dog.');
  }

  const dob = parseDate(input.date_of_birth);
  if (dob === undefined) errors.push('Date of birth is not a valid date.');

  const titleList = Array.isArray(input.title_ids) ? input.title_ids : [];
  const title_ids = [];
  for (const raw of titleList) {
    const id = toId(raw);
    if (!id || !titleIds.has(id)) {
      errors.push('One of the selected titles no longer exists. Please reload and try again.');
      break;
    }
    if (!title_ids.includes(id)) title_ids.push(id);
  }

  const value = {
    registered_name: name,
    call_name: limit(cleanText(input.call_name), MAX_TEXT),
    sex: sex || null,
    sire_id: sire.id,
    dam_id: dam.id,
    sire_new: sire.newParent,
    dam_new: dam.newParent,
    date_of_birth: dob || null,
    registration_no: limit(cleanText(input.registration_no), MAX_TEXT),
    color: parseColor(input.color),
    breeder: limit(cleanText(input.breeder), MAX_TEXT),
    owner: limit(cleanText(input.owner), MAX_TEXT),
    notes: limit(cleanMultiline(input.notes), MAX_NOTES),
    title_ids,
  };
  return { errors, value };
}

/**
 * Check a title before it is created or updated.
 * ctx: { titles: [{id, abbreviation}], selfId }
 */
export function validateTitle(input, ctx) {
  const errors = [];
  const abbreviation = limit(cleanText(input.abbreviation), 20);
  const name = limit(cleanText(input.name), 100);
  if (!abbreviation) errors.push('Abbreviation is required.');
  else if (/[,;]/.test(abbreviation)) errors.push('Abbreviation can\'t contain commas or semicolons.');
  else {
    const dup = ctx.titles.find((t) => t.abbreviation.toLowerCase() === abbreviation.toLowerCase() && t.id !== (ctx.selfId ?? null));
    if (dup) errors.push(`The abbreviation ${dup.abbreviation} is already used.`);
  }
  if (!name) errors.push('Title name is required.');
  const placement = parsePlacement(input.placement);
  if (!placement) errors.push('Placement must be "Before name" or "After name".');
  const color = parseNameColor(input.name_color);
  if (color === undefined) errors.push('Name color must be Red, Purple or none.');
  let order = Number(input.display_order);
  if (input.display_order === null || input.display_order === undefined || input.display_order === '') order = 100;
  if (!Number.isInteger(order) || order < 0 || order > 9999) errors.push('Display order must be a whole number.');
  return {
    errors,
    value: {
      abbreviation,
      name,
      category: limit(cleanText(input.category), 50) || 'Other',
      placement: placement || 'after',
      display_order: Number.isInteger(order) ? order : 100,
      name_color: color ?? null,
    },
  };
}

/**
 * Work out what a spreadsheet import will change.
 *
 * existingDogs:   [{ id, registered_name, sex, sire_id, dam_id }]
 * existingTitles: [{ id, abbreviation }]
 * dogRows:        [{ row, registered_name, call_name, sex, sire, dam, titles,
 *                    date_of_birth, registration_no, color, breeder, owner, notes }]
 * titleRows:      [{ row, abbreviation, name, category, placement, display_order, name_color }]
 *
 * Blank cells leave what is already in the database alone. Parents named but not
 * in the database are added with just their name and sex.
 *
 * Returns { titleUpserts, dogUpserts, links, titleSets, report }.
 */
export function planImport({ existingDogs, existingTitles, dogRows = [], titleRows = [] }) {
  const report = {
    dogsCreated: 0,
    dogsUpdated: 0,
    parentsAdded: [],
    titlesCreated: 0,
    titlesUpdated: 0,
    linksSet: 0,
    errors: [],
    warnings: [],
  };
  const err = (row, sheet, message) => report.errors.push({ row, sheet, message });
  const warn = (row, sheet, message) => report.warnings.push({ row, sheet, message });

  // ---- Titles ----
  const titleKeys = new Map(); // lower(abbr) -> abbreviation as it will be saved
  for (const t of existingTitles) titleKeys.set(t.abbreviation.toLowerCase(), t.abbreviation);
  const titleUpserts = new Map();
  for (const r of titleRows) {
    const abbreviation = limit(cleanText(r.abbreviation), 20);
    const name = limit(cleanText(r.name), 100);
    if (!abbreviation && !name) continue;
    if (!abbreviation) { err(r.row, 'Titles', 'Abbreviation is missing, so this title was skipped.'); continue; }
    if (/[,;]/.test(abbreviation)) { err(r.row, 'Titles', `"${abbreviation}" contains a comma or semicolon, so it was skipped.`); continue; }
    if (!name) { err(r.row, 'Titles', `${abbreviation}: the title name is missing, so it was skipped.`); continue; }
    let placement = parsePlacement(r.placement);
    if (placement === undefined) { warn(r.row, 'Titles', `${abbreviation}: placement "${r.placement}" not understood; used "After name".`); placement = null; }
    let color = parseNameColor(r.name_color);
    if (color === undefined) { warn(r.row, 'Titles', `${abbreviation}: name color "${r.name_color}" not understood; left without a color.`); color = null; }
    let order = r.display_order === null || r.display_order === undefined || r.display_order === '' ? 100 : Number(r.display_order);
    if (!Number.isFinite(order)) { warn(r.row, 'Titles', `${abbreviation}: display order "${r.display_order}" is not a number; used 100.`); order = 100; }
    const key = abbreviation.toLowerCase();
    if (titleUpserts.has(key)) warn(r.row, 'Titles', `${abbreviation} appears more than once; the last row was used.`);
    else if (titleKeys.has(key)) report.titlesUpdated++;
    else report.titlesCreated++;
    titleKeys.set(key, abbreviation);
    titleUpserts.set(key, {
      abbreviation,
      name,
      category: limit(cleanText(r.category), 50) || 'Other',
      placement: placement || 'after',
      display_order: Math.round(order),
      name_color: color,
    });
  }

  // ---- Dogs ----
  const existingById = new Map(existingDogs.map((d) => [d.id, d]));
  const existingByKey = new Map(existingDogs.map((d) => [nameKey(d.registered_name), d]));
  // Final state of every dog, keyed by name key.
  const state = new Map();
  for (const d of existingDogs) {
    state.set(nameKey(d.registered_name), {
      name: d.registered_name,
      sex: d.sex,
      sireKey: d.sire_id ? nameKey(existingById.get(d.sire_id)?.registered_name) || null : null,
      damKey: d.dam_id ? nameKey(existingById.get(d.dam_id)?.registered_name) || null : null,
      existing: true,
    });
  }

  const upserts = new Map(); // key -> row values for the dogs table
  const wanted = new Map(); // key -> { row, sire, dam } parent names requested
  const titleSets = new Map(); // key -> [abbreviation]
  const seenRow = new Map();

  for (const r of dogRows) {
    const name = limit(cleanText(r.registered_name), MAX_NAME);
    const anything = Object.entries(r).some(([k, v]) => k !== 'row' && cleanText(v) !== null);
    if (!name) {
      if (anything) err(r.row, 'Dogs', 'Registered name is missing, so this row was skipped.');
      continue;
    }
    const key = nameKey(name);
    if (seenRow.has(key)) warn(r.row, 'Dogs', `${name} is also on row ${seenRow.get(key)}; both rows were combined, with this row winning.`);
    seenRow.set(key, r.row);

    const prior = state.get(key);
    let sex = parseSex(r.sex);
    if (sex === undefined) {
      if (prior) { warn(r.row, 'Dogs', `${name}: sex "${r.sex}" not understood; kept ${prior.sex === 'M' ? 'Male' : 'Female'}.`); sex = null; }
      else { err(r.row, 'Dogs', `${name}: sex "${r.sex}" not understood (use Male or Female), so this row was skipped.`); continue; }
    }
    if (!sex && !prior) { err(r.row, 'Dogs', `${name}: sex is required for a new dog, so this row was skipped.`); continue; }
    const finalSex = sex || prior.sex;

    let dob = parseDate(r.date_of_birth);
    if (dob === undefined) { warn(r.row, 'Dogs', `${name}: date of birth "${r.date_of_birth}" is not a date; left unchanged.`); dob = null; }

    const before = upserts.get(key) || {};
    const pick = (v, old) => (v === null ? (old ?? null) : v);
    upserts.set(key, {
      registered_name: name,
      call_name: pick(limit(cleanText(r.call_name), MAX_TEXT), before.call_name),
      sex: finalSex,
      date_of_birth: pick(dob, before.date_of_birth),
      registration_no: pick(limit(cleanText(r.registration_no), MAX_TEXT), before.registration_no),
      color: pick(parseColor(r.color), before.color),
      breeder: pick(limit(cleanText(r.breeder), MAX_TEXT), before.breeder),
      owner: pick(limit(cleanText(r.owner), MAX_TEXT), before.owner),
      notes: pick(limit(cleanMultiline(r.notes), MAX_NOTES), before.notes),
    });

    if (prior) {
      prior.name = name;
      prior.sex = finalSex;
    } else {
      state.set(key, { name, sex: finalSex, sireKey: null, damKey: null, existing: false });
    }

    const w = wanted.get(key) || { row: r.row };
    const sireName = limit(cleanText(r.sire), MAX_NAME);
    const damName = limit(cleanText(r.dam), MAX_NAME);
    if (sireName) { w.sire = sireName; w.sireRow = r.row; }
    if (damName) { w.dam = damName; w.damRow = r.row; }
    wanted.set(key, w);

    const abbrs = splitTitles(r.titles);
    if (abbrs.length) {
      const found = [];
      const unknown = [];
      for (const a of abbrs) {
        const k = a.toLowerCase();
        if (titleKeys.has(k)) { if (!found.includes(titleKeys.get(k))) found.push(titleKeys.get(k)); }
        else unknown.push(a);
      }
      if (unknown.length) warn(r.row, 'Dogs', `${name}: unknown title${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')} ignored. Add ${unknown.length > 1 ? 'them' : 'it'} on the Titles tab first.`);
      if (found.length) titleSets.set(key, found);
    }
  }

  for (const [key, u] of upserts) {
    if (existingByKey.has(key)) report.dogsUpdated++;
    else report.dogsCreated++;
    void u;
  }

  // Parents that are not in the database or the file get added with name + sex.
  const placeholders = new Map();
  const ensureParent = (parentName, sex, row) => {
    const k = nameKey(parentName);
    if (state.has(k)) return k;
    state.set(k, { name: parentName, sex, sireKey: null, damKey: null, existing: false });
    placeholders.set(k, { registered_name: parentName, call_name: null, sex, date_of_birth: null, registration_no: null, color: null, breeder: null, owner: null, notes: null });
    report.parentsAdded.push({ row, name: parentName, sex });
    return k;
  };

  // Base graph: every link that stays as it is.
  const graph = new Map();
  for (const [k, s] of state) {
    const w = wanted.get(k);
    graph.set(k, { sire: w && w.sire ? null : s.sireKey, dam: w && w.dam ? null : s.damKey });
  }

  const links = [];
  for (const [childKey, w] of wanted) {
    const child = state.get(childKey);
    const link = { name: child.name, sire: null, dam: null, set_sire: false, set_dam: false };
    for (const role of ['sire', 'dam']) {
      const parentName = w[role];
      if (!parentName) continue;
      const row = role === 'sire' ? w.sireRow : w.damRow;
      const wantSex = role === 'sire' ? 'M' : 'F';
      const pKey = nameKey(parentName);
      const keepOld = () => {
        // Put the existing link back so a bad row doesn't erase good data.
        const node = graph.get(childKey);
        const old = role === 'sire' ? child.sireKey : child.damKey;
        if (old && !reaches(graph, old, childKey)) node[role] = old;
      };
      if (pKey === childKey) { err(row, 'Dogs', `${child.name} can't be its own ${role}; that ${role} was not set.`); keepOld(); continue; }
      const existed = state.has(pKey);
      const parentSex = existed ? state.get(pKey).sex : wantSex;
      if (parentSex !== wantSex) {
        err(row, 'Dogs', `${child.name}: ${state.get(pKey).name} is ${parentSex === 'M' ? 'Male' : 'Female'}, so it can't be the ${role}; that ${role} was not set.`);
        keepOld();
        continue;
      }
      const k = ensureParent(parentName, wantSex, row);
      if (!graph.has(k)) graph.set(k, { sire: null, dam: null });
      if (reaches(graph, k, childKey)) {
        err(row, 'Dogs', `${child.name}: ${state.get(k).name} is a descendant of ${child.name}, so it can't be its ${role}; that ${role} was not set.`);
        keepOld();
        continue;
      }
      graph.get(childKey)[role] = k;
      link[role] = state.get(k).name;
      link[`set_${role}`] = true;
      report.linksSet++;
    }
    if (link.set_sire || link.set_dam) links.push(link);
  }

  // Sex changes that would break existing links (e.g. a sire changed to Female).
  for (const [k, u] of upserts) {
    const wrongAsSire = u.sex === 'F';
    for (const [ck, node] of graph) {
      if (wrongAsSire ? node.sire === k : node.dam === k) {
        const childName = state.get(ck)?.name || ck;
        err(seenRow.get(k), 'Dogs', `${u.registered_name} is the ${wrongAsSire ? 'sire' : 'dam'} of ${childName}, so its sex was not changed.`);
        u.sex = wrongAsSire ? 'M' : 'F';
        break;
      }
    }
  }

  return {
    titleUpserts: [...titleUpserts.values()],
    dogUpserts: [...upserts.values(), ...placeholders.values()],
    links,
    titleSets: [...titleSets].map(([k, abbreviations]) => ({ name: state.get(k).name, titles: abbreviations })),
    report,
  };
}
