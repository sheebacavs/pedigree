// Netlify Function that serves every /api/* request.
import { getDatabase } from '@netlify/database';
import { createHandler } from '../lib/handler.mjs';
import { createNetlifyAuth, createNetlifyIdentityAdmin } from '../lib/identity.mjs';

let handle;

export default async (req) => {
  if (!handle) {
    const db = getDatabase();
    handle = createHandler({
      pool: db.pool,
      auth: createNetlifyAuth(),
      identityAdmin: createNetlifyIdentityAdmin(),
    });
  }
  return handle(req);
};

export const config = {
  path: '/api/*',
};
