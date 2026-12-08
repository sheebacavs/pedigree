// Turns an .xlsx or .csv file into rows the server's import understands,
// and builds the export spreadsheet in the same layout.
import { readXlsx, writeXlsx } from './lib/xlsx.js';
import { readCsv } from './lib/csv.js';
import { store, sortedTitles } from './store.js';
import { titleParts, todayIso } from './format.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const DOG_FIELDS = {
  registered_name: ['registered name', 'registered', 'name', 'dog', 'dog name', 'reg name'],
  call_name: ['call name', 'call', 'callname', 'nickname', 'pet name'],
  sex: ['sex', 'gender'],
  sire: ['sire registered name', 'sire', 'sire name', 'father'],
  dam: ['dam registered name', 'dam', 'dam name', 'mother'],
  titles: ['titles', 'title'],
  date_of_birth: ['date of birth', 'dob', 'birth date', 'birthdate', 'born', 'whelped', 'date whelped', 'birthday'],
  registration_no: ['registration no', 'registration number', 'registration', 'reg no', 'reg', 'reg number', 'akc number', 'akc no', 'akc'],
  color: ['color', 'colour'],
  breeder: ['breeder', 'breeders', 'bred by'],
  owner: ['owner', 'owners'],
  notes: ['notes', 'note', 'comments', 'comment'],
};

const TITLE_FIELDS = {
  abbreviation: ['abbreviation', 'abbr', 'abbrev', 'code'],
  name: ['title', 'title name', 'name', 'full name'],
  category: ['category', 'type', 'group'],
  placement: ['placement', 'position', 'before after'],
  display_order: ['display order', 'order', 'sort order', 'sort'],
  name_color: ['name color', 'color', 'colour', 'name colour'],
};

function mapHeaders(headerRow, fields) {
  const map = {};
  const used = new Set();
  headerRow.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    for (const [field, aliases] of Object.entries(fields)) {
      if (used.has(field)) continue;
      if (aliases.includes(n)) { map[field] = i; used.add(field); break; }
    }
  });
  return map;
}

function tableToObjects(rows, fields, required) {
  const headerIndex = rows.findIndex((r) => r && r.some((v) => v !== null && v !== undefined && String(v).trim() !== ''));
  if (headerIndex < 0) return { found: false, items: [] };
  const map = mapHeaders(rows[headerIndex], fields);
  if (!required.every((f) => f in map)) return { found: false, items: [], header: rows[headerIndex] };
  const items = [];
  for (let r = headerIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!row.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) continue;
    const item = { row: r + 1 };
    for (const [field, idx] of Object.entries(map)) {
      const v = row[idx];
      item[field] = v === undefined ? null : v;
    }
    items.push(item);
  }
  return { found: true, items, columns: Object.keys(map) };
}

/** Read a chosen file. Returns { dogs, titles, sheetNames, missing } */
export async function readImportFile(file) {
  const name = file.name.toLowerCase();
  let sheets;
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    sheets = [{ name: 'Dogs', rows: readCsv(await file.text()) }];
  } else if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
    sheets = await readXlsx(await file.arrayBuffer());
  } else if (name.endsWith('.xls')) {
    throw new Error('Old-style .xls files can\'t be read. Please save it as .xlsx (Excel Workbook) or .csv first.');
  } else {
    throw new Error('Please choose an .xlsx or .csv file.');
  }
  const byName = (n) => sheets.find((s) => norm(s.name) === n);
  const dogSheet = byName('dogs') || sheets.find((s) => tableToObjects(s.rows, DOG_FIELDS, ['registered_name']).found);
  const titleSheet = byName('titles') || sheets.find((s) => s !== dogSheet && tableToObjects(s.rows, TITLE_FIELDS, ['abbreviation', 'name']).found);
  const dogs = dogSheet ? tableToObjects(dogSheet.rows, DOG_FIELDS, ['registered_name']) : { found: false, items: [] };
  const titles = titleSheet ? tableToObjects(titleSheet.rows, TITLE_FIELDS, ['abbreviation', 'name']) : { found: false, items: [] };
  if (!dogs.found && !titles.found) {
    throw new Error('No "Registered Name" column was found. Please use the column headings from the import template.');
  }
  return {
    dogs: dogs.items,
    titles: titles.items,
    dogColumns: dogs.columns || [],
    sheetNames: sheets.map((s) => s.name),
  };
}

/** The export spreadsheet: same tabs and columns as the import template. */
export function buildExport() {
  const name = (id) => (id ? store.dogs.get(id)?.registered_name || '' : '');
  const dogs = [...store.dogs.values()].sort((a, b) => a.registered_name.localeCompare(b.registered_name));
  const dogSheet = {
    name: 'Dogs',
    columns: [
      { header: 'Registered Name', width: 38 },
      { header: 'Call Name', width: 14 },
      { header: 'Sex', width: 9 },
      { header: 'Sire (Registered Name)', width: 34 },
      { header: 'Dam (Registered Name)', width: 34 },
      { header: 'Titles', width: 16 },
      { header: 'Date of Birth', width: 13, type: 'date' },
      { header: 'Registration No.', width: 17 },
      { header: 'Color', width: 14 },
      { header: 'Breeder', width: 20 },
      { header: 'Owner', width: 20 },
      { header: 'Notes', width: 40, type: 'wrap' },
    ],
    rows: dogs.map((d) => [
      d.registered_name,
      d.call_name,
      d.sex === 'M' ? 'Male' : 'Female',
      name(d.sire_id),
      name(d.dam_id),
      titleParts(d, store.titles).all.join(', '),
      d.date_of_birth,
      d.registration_no,
      d.color,
      d.breeder,
      d.owner,
      d.notes,
    ]),
  };
  const titleSheet = {
    name: 'Titles',
    columns: [
      { header: 'Abbreviation', width: 14 },
      { header: 'Title', width: 34 },
      { header: 'Category', width: 16 },
      { header: 'Placement', width: 14 },
      { header: 'Display Order', width: 13, type: 'number' },
      { header: 'Name Color', width: 12 },
    ],
    rows: sortedTitles().map((t) => [
      t.abbreviation,
      t.name,
      t.category,
      t.placement === 'before' ? 'Before name' : 'After name',
      t.display_order,
      t.name_color === 'red' ? 'Red' : t.name_color === 'purple' ? 'Purple' : null,
    ]),
  };
  const bytes = writeXlsx([dogSheet, titleSheet]);
  return { bytes, filename: `Pedigree export ${todayIso()}.xlsx`, count: dogs.length };
}
