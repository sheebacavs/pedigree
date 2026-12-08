import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDate, parseSex, parseColor, splitTitles, parsePlacement, parseNameColor,
  reaches, validateDog, validateTitle, planImport, excelSerialToIso,
} from '../netlify/lib/logic.mjs';

test('parseDate understands common formats', () => {
  assert.equal(parseDate('2025-04-12'), '2025-04-12');
  assert.equal(parseDate('4/12/2025'), '2025-04-12');
  assert.equal(parseDate('04/12/25'), '2025-04-12');
  assert.equal(parseDate('Apr 12, 2025'), '2025-04-12');
  assert.equal(parseDate('September 3 2019'), '2019-09-03');
  assert.equal(parseDate('12 April 2025'), '2025-04-12');
  assert.equal(parseDate(45759), '2025-04-12');
  assert.equal(parseDate('45759'), '2025-04-12');
  assert.equal(parseDate(''), null);
  assert.equal(parseDate(null), null);
  assert.equal(parseDate('2/30/2024'), undefined);
  assert.equal(parseDate('soon'), undefined);
  assert.equal(excelSerialToIso(2), '1900-01-01');
  assert.equal(excelSerialToIso(1), undefined); // before 1900 is rejected
});

test('parseSex, parseColor, titles, placement, color', () => {
  assert.equal(parseSex('Male'), 'M');
  assert.equal(parseSex('bitch'), 'F');
  assert.equal(parseSex(''), null);
  assert.equal(parseSex('x'), undefined);
  assert.equal(parseColor('black & tan'), 'Black and Tan');
  assert.equal(parseColor('Tri-color'), 'Tricolor');
  assert.equal(parseColor('Sable'), 'Sable');
  assert.deepEqual(splitTitles(' GCHB,CH ; CGC '), ['GCHB', 'CH', 'CGC']);
  assert.equal(parsePlacement('Before name'), 'before');
  assert.equal(parsePlacement('After name'), 'after');
  assert.equal(parseNameColor('Purple'), 'purple');
  assert.equal(parseNameColor(''), null);
  assert.equal(parseNameColor('green'), undefined);
});

test('reaches follows sire and dam lines', () => {
  const g = new Map([[1, { sire: 2, dam: 3 }], [2, { sire: 4, dam: null }], [3, { sire: null, dam: null }], [4, { sire: null, dam: null }]]);
  assert.equal(reaches(g, 1, 4), true);
  assert.equal(reaches(g, 4, 1), false);
  assert.equal(reaches(g, 3, 3), true);
});

function ctxWith(dogs, extra = {}) {
  return { dogs: new Map(dogs.map((d) => [d.id, d])), titleIds: new Set([1, 2, 3]), selfId: null, ...extra };
}
const base = [
  { id: 1, registered_name: 'Puppy', sex: 'F', sire_id: 2, dam_id: 3 },
  { id: 2, registered_name: 'Dad', sex: 'M', sire_id: null, dam_id: null },
  { id: 3, registered_name: 'Mom', sex: 'F', sire_id: null, dam_id: null },
  { id: 4, registered_name: 'Grandpa', sex: 'M', sire_id: null, dam_id: null },
];

test('validateDog: required fields and duplicates', () => {
  let r = validateDog({ registered_name: '  ', sex: '' }, ctxWith(base));
  assert.ok(r.errors.some((e) => /Registered name/.test(e)));
  assert.ok(r.errors.some((e) => /Sex/.test(e)));
  r = validateDog({ registered_name: 'dad', sex: 'M' }, ctxWith(base));
  assert.ok(r.errors[0].includes('ID 2'));
  r = validateDog({ registered_name: 'Dad', sex: 'M' }, ctxWith(base, { selfId: 2 }));
  assert.deepEqual(r.errors, []);
});

test('validateDog: parent sex, self, loops', () => {
  let r = validateDog({ registered_name: 'New', sex: 'M', sire_id: 3 }, ctxWith(base));
  assert.ok(/not male/.test(r.errors[0]));
  r = validateDog({ registered_name: 'Dad', sex: 'M', sire_id: 2 }, ctxWith(base, { selfId: 2 }));
  assert.ok(/own sire/.test(r.errors[0]));
  // Dad can't have Puppy (his daughter) as his... Puppy is female so try dam:
  r = validateDog({ registered_name: 'Dad', sex: 'M', dam_id: 1 }, ctxWith(base, { selfId: 2 }));
  assert.ok(/descendant/.test(r.errors[0]));
  r = validateDog({ registered_name: 'Dad', sex: 'F' }, ctxWith(base, { selfId: 2 }));
  assert.ok(/must stay Male/.test(r.errors[0]));
  r = validateDog({ registered_name: 'Dad', sex: 'M', sire_id: 4 }, ctxWith(base, { selfId: 2 }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.sire_id, 4);
});

test('validateDog: new parent by name, or existing match', () => {
  let r = validateDog({ registered_name: 'New Pup', sex: 'M', sire_new: 'Brand New Sire', dam_new: 'mom' }, ctxWith(base));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.value.sire_new, { registered_name: 'Brand New Sire', sex: 'M' });
  assert.equal(r.value.dam_id, 3);
  assert.equal(r.value.dam_new, null);
  r = validateDog({ registered_name: 'New Pup', sex: 'M', title_ids: [1, 99] }, ctxWith(base));
  assert.ok(/titles/.test(r.errors[0]));
  r = validateDog({ registered_name: 'New Pup', sex: 'M', date_of_birth: '13/45/2020' }, ctxWith(base));
  assert.ok(/Date of birth/.test(r.errors[0]));
});

test('validateTitle', () => {
  const titles = [{ id: 1, abbreviation: 'CH' }];
  let r = validateTitle({ abbreviation: 'ch', name: 'X', placement: 'Before name' }, { titles });
  assert.ok(/already used/.test(r.errors[0]));
  r = validateTitle({ abbreviation: 'NEW', name: 'New Title', placement: 'After name', name_color: 'Red', display_order: '15' }, { titles });
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.display_order, 15);
  assert.equal(r.value.name_color, 'red');
});

test('planImport: sample pedigree, placeholders, warnings', () => {
  const plan = planImport({
    existingDogs: [],
    existingTitles: [{ id: 1, abbreviation: 'CH' }, { id: 2, abbreviation: 'GCHB' }],
    dogRows: [
      { row: 2, registered_name: 'Pup', sex: 'Female', sire: 'Star', dam: 'Willow', titles: '' },
      { row: 3, registered_name: 'Star', sex: 'Male', sire: 'Unknown Sire', titles: 'GCHB, CH, XYZ', date_of_birth: '6/3/2020' },
      { row: 4, registered_name: 'Willow', sex: 'Female', date_of_birth: 'whenever' },
      { row: 5, registered_name: '', sex: 'Male', call_name: 'Nameless' },
      { row: 6, registered_name: 'No Sex Dog' },
    ],
    titleRows: [{ row: 2, abbreviation: 'CGC', name: 'Canine Good Citizen', placement: 'After name' }],
  });
  const { report } = plan;
  assert.equal(report.dogsCreated, 3);
  assert.equal(report.titlesCreated, 1);
  assert.deepEqual(report.parentsAdded.map((p) => p.name), ['Unknown Sire']);
  assert.equal(report.linksSet, 3);
  assert.equal(report.errors.length, 2); // nameless row + no sex
  assert.ok(report.warnings.some((w) => /XYZ/.test(w.message)));
  assert.ok(report.warnings.some((w) => /whenever/.test(w.message)));
  assert.equal(plan.dogUpserts.length, 4);
  assert.deepEqual(plan.titleSets, [{ name: 'Star', titles: ['GCHB', 'CH'] }]);
  const star = plan.dogUpserts.find((d) => d.registered_name === 'Star');
  assert.equal(star.date_of_birth, '2020-06-03');
});

test('planImport: rejects loops and wrong-sex parents, keeps existing links', () => {
  const existingDogs = [
    { id: 1, registered_name: 'A', sex: 'M', sire_id: 2, dam_id: null },
    { id: 2, registered_name: 'B', sex: 'M', sire_id: null, dam_id: null },
    { id: 3, registered_name: 'C', sex: 'F', sire_id: null, dam_id: null },
  ];
  const plan = planImport({
    existingDogs,
    existingTitles: [],
    dogRows: [
      { row: 2, registered_name: 'B', sire: 'A' }, // A is B's son -> loop
      { row: 3, registered_name: 'A', dam: 'B' }, // B is male -> wrong sex
      { row: 4, registered_name: 'C', sex: 'Male' }, // fine (C has no children)
    ],
  });
  assert.equal(plan.report.errors.length, 2);
  assert.ok(plan.report.errors.some((e) => /descendant/.test(e.message)));
  assert.ok(plan.report.errors.some((e) => /can't be the dam/.test(e.message)));
  assert.equal(plan.links.length, 0);
  assert.equal(plan.report.dogsUpdated, 3);
  assert.equal(plan.dogUpserts.find((d) => d.registered_name === 'C').sex, 'M');
});

test('planImport: sex change blocked when dog is already a parent', () => {
  const plan = planImport({
    existingDogs: [
      { id: 1, registered_name: 'Kid', sex: 'M', sire_id: 2, dam_id: null },
      { id: 2, registered_name: 'Pop', sex: 'M', sire_id: null, dam_id: null },
    ],
    existingTitles: [],
    dogRows: [{ row: 2, registered_name: 'Pop', sex: 'Female' }],
  });
  assert.equal(plan.dogUpserts[0].sex, 'M');
  assert.ok(/sex was not changed/.test(plan.report.errors[0].message));
});
