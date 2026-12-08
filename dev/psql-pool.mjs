// Test-only stand-in for a pg Pool that talks to a local Postgres through the
// psql command-line client (so tests need no npm packages). One psql session is
// shared, which keeps BEGIN/COMMIT working; queries run one at a time.
//
// Supports pool.query(text, params) and pool.connect() -> { query, release }.
// Parameters ($1, $2, ...) are inlined as SQL literals; rows come back as JSON.

import { spawn } from 'node:child_process';

function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `'${s.replace(/'/g, "''")}'`;
}

function inline(text, params = []) {
  return text.replace(/\$(\d+)/g, (_, n) => literal(params[Number(n) - 1]));
}

function wantsRows(sql) {
  const s = sql.trim().replace(/^\(+/, '').toUpperCase();
  return s.startsWith('SELECT') || s.startsWith('WITH') || /\bRETURNING\b/i.test(sql);
}

export function createPsqlPool({ host = '/tmp', port = 5433, user = 'postgres', database = 'postgres' } = {}) {
  const proc = spawn('bash', ['-c', `psql -X -q -A -t -v ON_ERROR_STOP=0 -h ${host} -p ${port} -U ${user} -d ${database} 2>&1`], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  proc.stdin.write('\\set VERBOSITY verbose\n\\pset pager off\n');
  let buffer = '';
  let seq = 0;
  const waiting = new Map();
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buffer += chunk;
    let m;
    while ((m = buffer.match(/__END_(\d+)__\n/))) {
      const id = Number(m[1]);
      const out = buffer.slice(0, m.index);
      buffer = buffer.slice(m.index + m[0].length);
      const w = waiting.get(id);
      waiting.delete(id);
      if (w) w(out);
    }
  });

  let chain = Promise.resolve();
  function run(text, params) {
    const sql = inline(text, params).trim().replace(/;\s*$/, '');
    const rowsWanted = wantsRows(sql);
    const wrapped = rowsWanted
      ? `WITH __q AS (${sql}) SELECT COALESCE(jsonb_agg(to_jsonb(__q)), '[]'::jsonb)::text FROM __q;`
      : `${sql};`;
    const id = ++seq;
    const p = new Promise((resolve, reject) => {
      waiting.set(id, (out) => {
        const lines = out.split('\n').filter((l) => l.trim() !== '');
        const errLine = lines.find((l) => /ERROR:/.test(l));
        if (errLine) {
          const m = errLine.match(/ERROR:\s+(?:([0-9A-Z]{5}):\s+)?(.*)$/);
          const e = new Error(m ? m[2] : errLine);
          e.code = m && m[1];
          e.sql = sql;
          return reject(e);
        }
        if (!rowsWanted) return resolve({ rows: [], rowCount: 0 });
        const jsonLine = lines.filter((l) => !/^(NOTICE|WARNING|LOCATION|DETAIL|HINT)/.test(l)).pop() || '[]';
        try {
          const rows = JSON.parse(jsonLine);
          resolve({ rows, rowCount: rows.length });
        } catch (e) {
          reject(new Error(`Could not parse psql output: ${out}`));
        }
      });
    });
    proc.stdin.write(`${wrapped}\n\\echo __END_${id}__\n`);
    return p;
  }

  const query = (text, params) => {
    const next = chain.then(() => run(text, params));
    chain = next.catch(() => {});
    return next;
  };

  return {
    query,
    async connect() {
      return { query, release() {} };
    },
    end() {
      proc.stdin.end();
    },
  };
}
