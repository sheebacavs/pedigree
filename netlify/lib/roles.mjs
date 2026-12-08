// Who can do what.
//   admin  - everything, including inviting and removing people
//   editor - add, edit and delete dogs and titles, import and export
//   viewer - search, view and print pedigrees

export const ROLES = ['admin', 'editor', 'viewer'];
export const RANK = { viewer: 1, editor: 2, admin: 3 };

/** Highest of admin / editor / viewer found on a Netlify Identity user, or null. */
export function roleFromUser(user) {
  const roles = [
    ...(Array.isArray(user?.app_metadata?.roles) ? user.app_metadata.roles : []),
    ...(typeof user?.role === 'string' ? [user.role] : []),
  ].map((r) => String(r).toLowerCase());
  let best = null;
  for (const r of roles) if (RANK[r] && (!best || RANK[r] > RANK[best])) best = r;
  return best;
}
