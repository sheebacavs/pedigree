// Netlify Identity: checking who is signed in, and the admin actions used by
// the People page (invite, change role, remove).
//
// The browser sends "Authorization: Bearer <token>". We confirm the token by
// asking the site's Identity service for that user, so role changes made by an
// admin take effect on the next request.

import { getIdentityConfig } from '@netlify/identity';
import { HttpError } from './http.mjs';
import { roleFromUser } from './roles.mjs';

function identityConfig(req) {
  let cfg = null;
  try {
    cfg = getIdentityConfig();
  } catch {
    cfg = null;
  }
  const url = (cfg && cfg.url) || `${new URL(req.url).origin}/.netlify/identity`;
  return { url: url.replace(/\/+$/, ''), token: (cfg && cfg.token) || null };
}

const cache = new Map(); // token -> { user, until }

export function createNetlifyAuth() {
  return {
    async getUser(req) {
      const header = req.headers.get('authorization') || '';
      const match = header.match(/^Bearer\s+(\S+)$/i);
      if (!match) return null;
      const token = match[1];
      const hit = cache.get(token);
      if (hit && hit.until > Date.now()) return hit.user;
      const { url } = identityConfig(req);
      let res;
      try {
        res = await fetch(`${url}/user`, { headers: { authorization: `Bearer ${token}` } });
      } catch {
        throw new HttpError(503, 'Could not reach the sign-in service. Please try again.');
      }
      if (!res.ok) return null;
      const u = await res.json();
      const user = { id: u.id, email: u.email, role: roleFromUser(u) };
      if (cache.size > 500) cache.clear();
      cache.set(token, { user, until: Date.now() + 30_000 });
      return user;
    },
  };
}

export function createNetlifyIdentityAdmin() {
  async function call(req, path, options = {}) {
    const { url, token } = identityConfig(req);
    if (!token) {
      throw new HttpError(500, 'Netlify Identity admin access is not available. Check that Identity is enabled for this site.');
    }
    const res = await fetch(`${url}${path}`, {
      ...options,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const msg = (data && (data.msg || data.error_description || data.message || data.error)) || `Identity service error ${res.status}`;
      throw new HttpError(res.status >= 500 ? 502 : 400, String(msg));
    }
    return data;
  }

  const shape = (u) => ({
    id: u.id,
    email: u.email,
    role: roleFromUser(u),
    status: u.confirmed_at ? 'active' : 'invited',
    invited_at: u.invited_at || null,
    created_at: u.created_at || null,
    last_sign_in_at: u.last_sign_in_at || null,
  });

  return {
    async list(req) {
      const data = await call(req, '/admin/users?per_page=1000');
      const users = Array.isArray(data) ? data : data?.users || [];
      return users.map(shape).sort((a, b) => a.email.localeCompare(b.email));
    },
    async invite(req, email, role) {
      const invited = await call(req, '/invite', { method: 'POST', body: JSON.stringify({ email }) });
      const id = invited?.id;
      if (!id) throw new HttpError(502, 'The invite was sent, but the new account could not be found to set its role.');
      const updated = await call(req, `/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ app_metadata: { ...(invited.app_metadata || {}), roles: [role] } }),
      });
      return shape(updated || { ...invited, app_metadata: { roles: [role] } });
    },
    async setRole(req, id, role) {
      const current = await call(req, `/admin/users/${id}`);
      const updated = await call(req, `/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ app_metadata: { ...(current?.app_metadata || {}), roles: role ? [role] : [] } }),
      });
      return shape(updated);
    },
    async remove(req, id) {
      await call(req, `/admin/users/${id}`, { method: 'DELETE' });
      return true;
    },
  };
}
