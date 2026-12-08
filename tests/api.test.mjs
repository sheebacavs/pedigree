// Runs the real API handler against a local Postgres (through psql).
// Skipped automatically when no local Postgres is available.
// Start one with:  PGHOST=/tmp PGPORT=5433 (see dev/README.md)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createPsqlPool } from '../dev/psql-pool.mjs';
import { createHandler } from '../netlify/lib/handler.mjs';

const HOST = process.env.PGHOST || '/tmp';
const PORT = process.env.PGPORT || '5433';
const DB = `pedigree_test_${process.pid}`;
const psql = (args) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', HOST, '-p', PORT, '-U', 'postgres', ...args], { encoding: 'utf8' });

let available = true;
try { psql(['-At', '-c', 'select 1']); } catch { available = false; }

let pool;
let handle;
const call = async (method, path, body, role = 'admin') => {
  const res = await handle(new Request(`http://local${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-test-role': role },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: res.status, body: await res.json() };
};

before(() => {
  if (!available) return;
  psql(['-c', `CREATE DATABASE ${DB}`]);
  const dir = new URL('../netlify/database/migrations/', import.meta.url).pathname;
  for (const f of readdirSync(dir).sort()) psql(['-d', DB, '-f', dir + f]);
  pool = createPsqlPool({ host: HOST, port: PORT, database: DB });
  handle = createHandler({
    pool,
    auth: { async getUser(req) { const role = req.headers.get('x-test-role'); return role === 'none' ? null : { id: 'u1', email: 'tester@example.com', role: role === 'pending' ? null : role }; } },
    identityAdmin: { async list() { return []; } },
  });
});

after(() => {
  if (!available) return;
  pool.end();
  setTimeout(() => { try { psql(['-c', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`]); } catch { /* ignore */ } }, 200);
});

test('API end to end', { skip: !available && 'no local Postgres' }, async (t) => {
  await t.test('auth and roles', async () => {
    assert.equal((await call('GET', '/api/bootstrap', null, 'none')).status, 401);
    assert.equal((await call('GET', '/api/bootstrap', null, 'pending')).status, 403);
    const r = await call('POST', '/api/dogs', { dog: { registered_name: 'X', sex: 'M' } }, 'viewer');
    assert.equal(r.status, 403);
    assert.equal((await call('GET', '/api/users', null, 'editor')).status, 403);
  });

  await t.test('bootstrap has the starter titles', async () => {
    const r = await call('GET', '/api/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.body.titles.length, 44);
    assert.equal(r.body.dogs.length, 0);
    assert.equal(r.body.me.role, 'admin');
  });

  let titles;
  await t.test('import the sample spreadsheet rows', async () => {
    titles = (await call('GET', '/api/titles')).body.titles;
    const rows = [
      ['Sample Summer Rose', 'Rosie', 'Female', 'Sample Northern Star', 'Sample Lady Willow', '', '2025-04-12', 'SS00000001', 'Blenheim', 'Jane Doe', 'Jane Doe', 'note'],
      ['Sample Northern Star', 'Star', 'Male', 'Sample King Arthur', 'Sample Duchess Of Avalon', 'GCHB, CH', '2020-06-03', 'SR00000002', 'Ruby', 'John Smith', 'Jane Doe', ''],
      ['Sample Lady Willow', 'Willow', 'Female', 'Sample Captain Blue', 'Sample Bella Mia', 'CH, CGC', '2021-02-18', 'SR00000003', 'Blenheim', 'Jane Doe', 'Jane Doe', ''],
      ['Sample King Arthur', 'Arthur', 'Male', 'Sample Merlin', 'Sample Guinevere', 'GCH, CH', '2016-09-22', '', 'Blenheim', '', '', ''],
      ['Sample Bella Mia', 'Bella', 'Female', 'Sample Romeo', '', '', '', '', '', '', '', "O'Brien's note"],
    ].map((c, i) => ({ row: i + 2, registered_name: c[0], call_name: c[1], sex: c[2], sire: c[3], dam: c[4], titles: c[5], date_of_birth: c[6], registration_no: c[7], color: c[8], breeder: c[9], owner: c[10], notes: c[11] }));
    const r = await call('POST', '/api/import', { dogs: rows, titles: [{ row: 2, abbreviation: 'NEWT', name: 'New Title', placement: 'After name' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rep = r.body.report;
    assert.equal(rep.dogsCreated, 5);
    assert.equal(rep.titlesCreated, 1);
    assert.deepEqual(rep.parentsAdded.map((p) => p.name).sort(), ['Sample Captain Blue', 'Sample Duchess Of Avalon', 'Sample Guinevere', 'Sample Merlin', 'Sample Romeo']);
    const dogs = (await call('GET', '/api/dogs')).body.dogs;
    assert.equal(dogs.length, 10);
    const byName = Object.fromEntries(dogs.map((d) => [d.registered_name, d]));
    const rose = byName['Sample Summer Rose'];
    assert.equal(rose.sire_id, byName['Sample Northern Star'].id);
    assert.equal(rose.dam_id, byName['Sample Lady Willow'].id);
    assert.equal(rose.date_of_birth, '2025-04-12');
    assert.equal(byName['Sample Bella Mia'].notes, "O'Brien's note");
    const star = byName['Sample Northern Star'];
    const abbr = star.title_ids.map((id) => titles.find((t) => t.id === id).abbreviation).sort();
    assert.deepEqual(abbr, ['CH', 'GCHB']);
    assert.equal(byName['Sample Duchess Of Avalon'].sex, 'F');
  });

  await t.test('re-import updates without blanking fields', async () => {
    const r = await call('POST', '/api/import', { dogs: [{ row: 2, registered_name: 'sample summer rose', sex: '', owner: 'New Owner' }] });
    assert.equal(r.status, 200);
    assert.equal(r.body.report.dogsUpdated, 1);
    const rose = (await call('GET', '/api/dogs')).body.dogs.find((d) => d.registered_name === 'sample summer rose');
    assert.equal(rose.owner, 'New Owner');
    assert.equal(rose.breeder, 'Jane Doe');
    assert.ok(rose.sire_id);
  });

  await t.test('create, link as parent, edit, loop check, delete', async () => {
    let dogs = (await call('GET', '/api/dogs')).body.dogs;
    const merlin = dogs.find((d) => d.registered_name === 'Sample Merlin');
    // "+ Add sire" on Merlin: creates a new dog and links it.
    let r = await call('POST', '/api/dogs', { dog: { registered_name: 'Old Wizard', sex: 'M', call_name: 'Wiz', title_ids: [titles.find((t) => t.abbreviation === 'CH').id] }, link_as: { child_id: merlin.id, role: 'sire' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const wiz = r.body.dogs.find((d) => d.registered_name === 'Old Wizard');
    assert.equal(r.body.dogs.find((d) => d.id === merlin.id).sire_id, wiz.id);
    assert.equal(wiz.title_ids.length, 1);
    // Wrong sex for the slot
    r = await call('POST', '/api/dogs', { dog: { registered_name: 'Lady X', sex: 'F' }, link_as: { child_id: merlin.id, role: 'sire' } });
    assert.equal(r.status, 400);
    // Loop: make Rose the sire's dam? Rose is female and a descendant of Merlin.
    dogs = (await call('GET', '/api/dogs')).body.dogs;
    const rose = dogs.find((d) => d.registered_name === 'sample summer rose');
    r = await call('PUT', `/api/dogs/${wiz.id}`, { dog: { registered_name: 'Old Wizard', sex: 'M', dam_id: rose.id } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /descendant/);
    // New parent typed by name
    r = await call('PUT', `/api/dogs/${wiz.id}`, { dog: { registered_name: 'Old Wizard', sex: 'M', dam_new: 'Ancient Witch', date_of_birth: '1/2/2005' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const witch = r.body.dogs.find((d) => d.registered_name === 'Ancient Witch');
    assert.equal(witch.sex, 'F');
    assert.equal(r.body.dogs.find((d) => d.id === wiz.id).date_of_birth, '2005-01-02');
    assert.equal(r.body.dogs.find((d) => d.id === wiz.id).title_ids.length, 0);
    // Duplicate name
    r = await call('POST', '/api/dogs', { dog: { registered_name: 'OLD WIZARD', sex: 'M' } });
    assert.equal(r.status, 400);
    // Delete unlinks children
    r = await call('DELETE', `/api/dogs/${wiz.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.dogs.find((d) => d.id === merlin.id).sire_id, null);
    assert.equal((await call('DELETE', `/api/dogs/${wiz.id}`)).status, 404);
  });

  await t.test('titles CRUD', async () => {
    let r = await call('POST', '/api/titles', { title: { abbreviation: 'BCAT', name: 'Basic Coursing Ability Test', category: 'Other', placement: 'After name', display_order: 90 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = r.body.title.id;
    r = await call('PUT', `/api/titles/${id}`, { title: { abbreviation: 'BCAT', name: 'BCAT title', placement: 'after', name_color: '' } });
    assert.equal(r.body.title.name, 'BCAT title');
    const ch = titles.find((t) => t.abbreviation === 'CH');
    r = await call('DELETE', `/api/titles/${ch.id}`);
    assert.equal(r.status, 409);
    r = await call('DELETE', `/api/titles/${id}`);
    assert.equal(r.status, 200);
  });
});
