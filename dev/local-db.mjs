// A private database for running the program on your own computer.
// Uses PGlite (Postgres built into Node.js), so no database server is needed.
// The data is kept in a ".pedigree-local" folder in your home folder (outside
// OneDrive, which can interfere with a database that is open). Delete that
// folder to start over. It is separate from the live site's data.
// Set PEDIGREE_DATA to keep it somewhere else.

import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOCAL_DATA_DIR = process.env.PEDIGREE_DATA || join(homedir(), '.pedigree-local', 'pgdata');

export async function createLocalPool() {
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch {
    throw new Error('The local database library is missing. Run "npm install" in the pedigree folder first.');
  }
  const dataDir = LOCAL_DATA_DIR;
  mkdirSync(dataDir, { recursive: true });
  let db;
  try {
    db = new PGlite(dataDir);
    await db.waitReady;
  } catch (err) {
    throw new Error(`${err.message}\n  The local database folder may be damaged from an earlier failed start.\n  Delete this folder and try again:  ${join(dataDir, '..')}`);
  }

  // Apply the same migrations Netlify uses, once each.
  await db.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const applied = new Set((await db.query('SELECT name FROM local_migrations')).rows.map((r) => r.name));
  const dir = fileURLToPath(new URL('../netlify/database/migrations/', import.meta.url));
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    await db.exec('BEGIN');
    try {
      await db.exec(sql);
      await db.query('INSERT INTO local_migrations (name) VALUES ($1)', [file]);
      await db.exec('COMMIT');
      console.log(`  Set up database: ${file}`);
    } catch (err) {
      await db.exec('ROLLBACK');
      throw err;
    }
  }

  // A pg-style pool: pool.query(text, params) and pool.connect(). One query at a time.
  let chain = Promise.resolve();
  const query = (text, params = []) => {
    const next = chain.then(() => db.query(text, params));
    chain = next.catch(() => {});
    return next.then((r) => ({ rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }));
  };
  return {
    query,
    async connect() {
      return { query, release() {} };
    },
    async end() {
      await db.close();
    },
  };
}
