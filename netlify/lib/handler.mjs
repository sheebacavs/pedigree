// The /api/* endpoints. Works with any pg-style pool (pool.query / pool.connect),
// so the same code runs on Netlify and in the local test server.

import { HttpError, json, readJson } from './http.mjs';
import { RANK, ROLES } from './roles.mjs';
import { validateDog, validateTitle, planImport, reaches } from './logic.mjs';

const DOG_SELECT = `
  SELECT d.id, d.registered_name, d.call_name, d.sex, d.sire_id, d.dam_id,
         to_char(d.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
         d.registration_no, d.color, d.breeder, d.owner, d.notes,
         COALESCE((SELECT json_agg(dt.title_id ORDER BY dt.title_id)
                     FROM dog_titles dt WHERE dt.dog_id = d.id), '[]'::json) AS title_ids
    FROM dogs d`;

const TITLE_SELECT = `
  SELECT t.id, t.abbreviation, t.name, t.category, t.placement, t.display_order, t.name_color,
         (SELECT count(*) FROM dog_titles dt WHERE dt.title_id = t.id)::int AS dog_count
    FROM titles t`;

export const SQL = {
  allDogs: `${DOG_SELECT} ORDER BY lower(d.registered_name)`,
  dogsByIds: `${DOG_SELECT} WHERE d.id IN (SELECT value::int FROM json_array_elements_text($1::text::json)) ORDER BY d.id`,
  graph: 'SELECT id, registered_name, sex, sire_id, dam_id FROM dogs',
  allTitles: `${TITLE_SELECT} ORDER BY t.display_order, lower(t.abbreviation)`,
  titleById: `${TITLE_SELECT} WHERE t.id = $1`,
  titleKeys: 'SELECT id, abbreviation FROM titles',
  lockDogs: 'LOCK TABLE dogs IN SHARE ROW EXCLUSIVE MODE',
  insertDog: `
    INSERT INTO dogs (registered_name, call_name, sex, sire_id, dam_id, date_of_birth,
                      registration_no, color, breeder, owner, notes, updated_by)
    VALUES ($1, $2, $3, $4, $5, $6::text::date, $7, $8, $9, $10, $11, $12)
    RETURNING id`,
  updateDog: `
    UPDATE dogs
       SET registered_name = $2, call_name = $3, sex = $4, sire_id = $5, dam_id = $6,
           date_of_birth = $7::text::date, registration_no = $8, color = $9, breeder = $10, owner = $11,
           notes = $12, updated_at = now(), updated_by = $13
     WHERE id = $1
    RETURNING id`,
  setParent: (role) => `UPDATE dogs SET ${role === 'sire' ? 'sire_id' : 'dam_id'} = $2, updated_at = now(), updated_by = $3 WHERE id = $1 RETURNING id`,
  clearTitles: 'DELETE FROM dog_titles WHERE dog_id = $1',
  addTitles: `
    INSERT INTO dog_titles (dog_id, title_id)
    SELECT $1::int, value::int FROM json_array_elements_text($2::text::json)
    ON CONFLICT DO NOTHING`,
  childrenOf: 'SELECT id FROM dogs WHERE sire_id = $1 OR dam_id = $1',
  deleteDog: 'DELETE FROM dogs WHERE id = $1 RETURNING id',
  insertTitle: `
    INSERT INTO titles (abbreviation, name, category, placement, display_order, name_color)
    VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
  updateTitle: `
    UPDATE titles SET abbreviation = $2, name = $3, category = $4, placement = $5,
                      display_order = $6, name_color = $7
     WHERE id = $1 RETURNING id`,
  deleteTitle: 'DELETE FROM titles WHERE id = $1 RETURNING id',
  importTitles: `
    INSERT INTO titles (abbreviation, name, category, placement, display_order, name_color)
    SELECT abbreviation, name, category, placement, display_order, name_color
      FROM json_to_recordset($1::text::json)
        AS t(abbreviation text, name text, category text, placement text, display_order int, name_color text)
    ON CONFLICT ((lower(abbreviation))) DO UPDATE
       SET abbreviation = EXCLUDED.abbreviation, name = EXCLUDED.name, category = EXCLUDED.category,
           placement = EXCLUDED.placement, display_order = EXCLUDED.display_order,
           name_color = EXCLUDED.name_color`,
  importDogs: `
    INSERT INTO dogs (registered_name, call_name, sex, date_of_birth, registration_no,
                      color, breeder, owner, notes, updated_by)
    SELECT registered_name, call_name, sex, date_of_birth, registration_no,
           color, breeder, owner, notes, $2::text
      FROM json_to_recordset($1::text::json)
        AS r(registered_name text, call_name text, sex text, date_of_birth date,
             registration_no text, color text, breeder text, owner text, notes text)
    ON CONFLICT ((lower(registered_name))) DO UPDATE
       SET registered_name = EXCLUDED.registered_name,
           call_name       = COALESCE(EXCLUDED.call_name, dogs.call_name),
           sex             = EXCLUDED.sex,
           date_of_birth   = COALESCE(EXCLUDED.date_of_birth, dogs.date_of_birth),
           registration_no = COALESCE(EXCLUDED.registration_no, dogs.registration_no),
           color           = COALESCE(EXCLUDED.color, dogs.color),
           breeder         = COALESCE(EXCLUDED.breeder, dogs.breeder),
           owner           = COALESCE(EXCLUDED.owner, dogs.owner),
           notes           = COALESCE(EXCLUDED.notes, dogs.notes),
           updated_at      = now(),
           updated_by      = EXCLUDED.updated_by`,
  importLinks: `
    UPDATE dogs d
       SET sire_id = CASE WHEN r.set_sire THEN s.id ELSE d.sire_id END,
           dam_id  = CASE WHEN r.set_dam  THEN m.id ELSE d.dam_id  END,
           updated_at = now(), updated_by = $2::text
      FROM json_to_recordset($1::text::json) AS r(name text, sire text, dam text, set_sire boolean, set_dam boolean)
      LEFT JOIN dogs s ON lower(s.registered_name) = lower(r.sire)
      LEFT JOIN dogs m ON lower(m.registered_name) = lower(r.dam)
     WHERE lower(d.registered_name) = lower(r.name)`,
  importClearTitles: `
    DELETE FROM dog_titles dt
     USING dogs d, json_to_recordset($1::text::json) AS r(name text, titles json)
     WHERE dt.dog_id = d.id AND lower(d.registered_name) = lower(r.name)`,
  importAddTitles: `
    INSERT INTO dog_titles (dog_id, title_id)
    SELECT DISTINCT d.id, t.id
      FROM json_to_recordset($1::text::json) AS r(name text, titles json)
      JOIN dogs d ON lower(d.registered_name) = lower(r.name)
      CROSS JOIN LATERAL json_array_elements_text(r.titles) AS a(abbr)
      JOIN titles t ON lower(t.abbreviation) = lower(a.abbr)
    ON CONFLICT DO NOTHING`,
};

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

const rowsOf = (result) => (result && Array.isArray(result.rows) ? result.rows : []);

async function loadGraph(db) {
  const rows = rowsOf(await db.query(SQL.graph));
  return new Map(rows.map((r) => [r.id, r]));
}

async function loadTitleIds(db) {
  return new Set(rowsOf(await db.query(SQL.titleKeys)).map((r) => r.id));
}

async function dogsByIds(db, ids) {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id)))];
  if (!unique.length) return [];
  return rowsOf(await db.query(SQL.dogsByIds, [JSON.stringify(unique)]));
}

function parseId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, 'Not found.');
  return n;
}

async function insertPlaceholder(client, parent, who) {
  const res = await client.query(SQL.insertDog, [parent.registered_name, null, parent.sex, null, null, null, null, null, null, null, null, who]);
  return rowsOf(res)[0].id;
}

/** Create or update one dog (plus any new parent typed by name). */
async function saveDog(pool, { body, selfId, who }) {
  const input = body && typeof body.dog === 'object' ? body.dog : body || {};
  return inTransaction(pool, async (client) => {
    await client.query(SQL.lockDogs);
    const dogs = await loadGraph(client);
    if (selfId !== null && !dogs.has(selfId)) throw new HttpError(404, 'That dog was not found. It may have been deleted.');
    const titleIds = await loadTitleIds(client);
    const { errors, value } = validateDog(input, { dogs, titleIds, selfId });

    // Optional: link the new dog as the sire or dam of an existing dog (the "+ Add sire" button).
    let linkAs = null;
    if (selfId === null && body && body.link_as) {
      const childId = Number(body.link_as.child_id);
      const role = body.link_as.role === 'dam' ? 'dam' : body.link_as.role === 'sire' ? 'sire' : null;
      const child = dogs.get(childId);
      if (!role || !child) errors.push('The dog this was being added to was not found.');
      else if (value.sex && value.sex !== (role === 'sire' ? 'M' : 'F')) errors.push(`A ${role} must be ${role === 'sire' ? 'Male' : 'Female'}.`);
      else linkAs = { child, role };
    }
    if (errors.length) throw new HttpError(400, errors[0], errors);

    const created = [];
    if (value.sire_new) { value.sire_id = await insertPlaceholder(client, value.sire_new, who); created.push(value.sire_id); }
    if (value.dam_new) { value.dam_id = await insertPlaceholder(client, value.dam_new, who); created.push(value.dam_id); }

    const params = [
      value.registered_name, value.call_name, value.sex, value.sire_id, value.dam_id,
      value.date_of_birth, value.registration_no, value.color, value.breeder, value.owner, value.notes,
    ];
    let id;
    if (selfId === null) {
      id = rowsOf(await client.query(SQL.insertDog, [...params, who]))[0].id;
    } else {
      id = rowsOf(await client.query(SQL.updateDog, [selfId, ...params, who]))[0].id;
    }
    await client.query(SQL.clearTitles, [id]);
    if (value.title_ids.length) await client.query(SQL.addTitles, [id, JSON.stringify(value.title_ids)]);

    const affected = [id, ...created];
    if (linkAs) {
      const graph = new Map([...dogs].map(([k, d]) => [k, { sire: d.sire_id, dam: d.dam_id }]));
      graph.set(id, { sire: value.sire_id, dam: value.dam_id });
      if (reaches(graph, id, linkAs.child.id)) {
        throw new HttpError(400, `${linkAs.child.registered_name} is an ancestor of this dog, so it can't be its ${linkAs.role}.`);
      }
      await client.query(SQL.setParent(linkAs.role), [linkAs.child.id, id, who]);
      affected.push(linkAs.child.id);
    }
    return { id, dogs: await dogsByIds(client, affected) };
  });
}

async function runImport(pool, { body, who }) {
  const dogRows = Array.isArray(body.dogs) ? body.dogs : [];
  const titleRows = Array.isArray(body.titles) ? body.titles : [];
  if (dogRows.length > 25000 || titleRows.length > 2000) throw new HttpError(413, 'That file has too many rows to import at once.');
  if (!dogRows.length && !titleRows.length) throw new HttpError(400, 'No rows were found to import.');
  return inTransaction(pool, async (client) => {
    await client.query(SQL.lockDogs);
    const existingDogs = [...(await loadGraph(client)).values()];
    const existingTitles = rowsOf(await client.query(SQL.titleKeys));
    const plan = planImport({ existingDogs, existingTitles, dogRows, titleRows });
    if (plan.titleUpserts.length) await client.query(SQL.importTitles, [JSON.stringify(plan.titleUpserts)]);
    if (plan.dogUpserts.length) await client.query(SQL.importDogs, [JSON.stringify(plan.dogUpserts), who]);
    if (plan.links.length) await client.query(SQL.importLinks, [JSON.stringify(plan.links), who]);
    if (plan.titleSets.length) {
      await client.query(SQL.importClearTitles, [JSON.stringify(plan.titleSets)]);
      await client.query(SQL.importAddTitles, [JSON.stringify(plan.titleSets)]);
    }
    return plan.report;
  });
}

async function saveTitle(pool, { body, selfId }) {
  return inTransaction(pool, async (client) => {
    const titles = rowsOf(await client.query(SQL.titleKeys));
    if (selfId !== null && !titles.some((t) => t.id === selfId)) throw new HttpError(404, 'That title was not found.');
    const { errors, value } = validateTitle(body.title || body, { titles, selfId });
    if (errors.length) throw new HttpError(400, errors[0], errors);
    const params = [value.abbreviation, value.name, value.category, value.placement, value.display_order, value.name_color];
    const id = selfId === null
      ? rowsOf(await client.query(SQL.insertTitle, params))[0].id
      : rowsOf(await client.query(SQL.updateTitle, [selfId, ...params]))[0].id;
    return rowsOf(await client.query(SQL.titleById, [id]))[0];
  });
}

/**
 * deps.pool           pg-style pool
 * deps.auth.getUser   (req) -> { id, email, role } | null
 * deps.identityAdmin  { list, invite, setRole, remove } (used by the People page)
 */
export function createHandler({ pool, auth, identityAdmin }) {
  return async function handle(req) {
    try {
      const url = new URL(req.url);
      const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
      const method = req.method.toUpperCase();
      const [resource, rawId] = parts;

      const me = await auth.getUser(req);
      if (!me) throw new HttpError(401, 'Please sign in.');
      if (!me.role) throw new HttpError(403, 'Your account has not been given access yet. Please ask an administrator.');
      const need = (role) => {
        if (RANK[me.role] < RANK[role]) throw new HttpError(403, 'You don\'t have permission to do that.');
      };
      const who = me.email || me.id;
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readJson(req) : null;

      if (resource === 'bootstrap' && method === 'GET') {
        const [dogs, titles] = [rowsOf(await pool.query(SQL.allDogs)), rowsOf(await pool.query(SQL.allTitles))];
        return json(200, { me, dogs, titles });
      }

      if (resource === 'dogs') {
        if (!rawId && method === 'GET') return json(200, { dogs: rowsOf(await pool.query(SQL.allDogs)) });
        if (!rawId && method === 'POST') {
          need('editor');
          return json(201, await saveDog(pool, { body, selfId: null, who }));
        }
        if (rawId && method === 'PUT') {
          need('editor');
          return json(200, await saveDog(pool, { body, selfId: parseId(rawId), who }));
        }
        if (rawId && method === 'DELETE') {
          need('editor');
          const id = parseId(rawId);
          const result = await inTransaction(pool, async (client) => {
            await client.query(SQL.lockDogs);
            const children = rowsOf(await client.query(SQL.childrenOf, [id])).map((r) => r.id);
            const deleted = rowsOf(await client.query(SQL.deleteDog, [id]));
            if (!deleted.length) throw new HttpError(404, 'That dog was not found. It may already have been deleted.');
            return { deleted_id: id, dogs: await dogsByIds(client, children) };
          });
          return json(200, result);
        }
      }

      if (resource === 'titles') {
        if (!rawId && method === 'GET') return json(200, { titles: rowsOf(await pool.query(SQL.allTitles)) });
        if (!rawId && method === 'POST') {
          need('editor');
          return json(201, { title: await saveTitle(pool, { body, selfId: null }) });
        }
        if (rawId && method === 'PUT') {
          need('editor');
          return json(200, { title: await saveTitle(pool, { body, selfId: parseId(rawId) }) });
        }
        if (rawId && method === 'DELETE') {
          need('editor');
          const id = parseId(rawId);
          const t = rowsOf(await pool.query(SQL.titleById, [id]))[0];
          if (!t) throw new HttpError(404, 'That title was not found.');
          if (t.dog_count > 0) throw new HttpError(409, `${t.abbreviation} is used by ${t.dog_count} dog${t.dog_count === 1 ? '' : 's'}. Remove it from those dogs first.`);
          await pool.query(SQL.deleteTitle, [id]);
          return json(200, { deleted_id: id });
        }
      }

      if (resource === 'import' && !rawId && method === 'POST') {
        need('editor');
        return json(200, { report: await runImport(pool, { body, who }) });
      }

      if (resource === 'users') {
        need('admin');
        if (!rawId && method === 'GET') return json(200, { users: await identityAdmin.list(req) });
        if (!rawId && method === 'POST') {
          const email = String(body.email || '').trim().toLowerCase();
          const role = String(body.role || '').toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
          if (!ROLES.includes(role)) throw new HttpError(400, 'Please choose a role.');
          return json(201, { user: await identityAdmin.invite(req, email, role) });
        }
        if (rawId && method === 'PUT') {
          if (rawId === me.id) throw new HttpError(400, 'You can\'t change your own access. Ask another administrator.');
          const role = String(body.role || '').toLowerCase();
          if (!ROLES.includes(role)) throw new HttpError(400, 'Please choose a role.');
          return json(200, { user: await identityAdmin.setRole(req, rawId, role) });
        }
        if (rawId && method === 'DELETE') {
          if (rawId === me.id) throw new HttpError(400, 'You can\'t remove yourself. Ask another administrator.');
          await identityAdmin.remove(req, rawId);
          return json(200, { deleted_id: rawId });
        }
      }

      throw new HttpError(404, 'Not found.');
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message, details: err.details });
      if (err && err.code === '23505') return json(409, { error: 'That name is already in use.' });
      if (err && err.code === '23503') return json(409, { error: 'That item is still in use, so it can\'t be removed.' });
      console.error(err);
      return json(500, { error: 'Something went wrong on the server. Please try again.' });
    }
  };
}
