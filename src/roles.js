/* Platform roles for the admin panel — USER and ADMIN only (backend docs/security/RBAC.md).
   There are no account types (no scholar / researcher) and no staff tiers (no moderator / support / analyst).
   Anything else an older server sends is read as USER. ADMIN moderates (take down / restore with a reason) but
   NEVER edits what somebody else published — this panel has no content-editing forms on purpose. */
export const ROLES = ['USER', 'ADMIN']

export function normalizeRole(role) {
  return String(role == null ? '' : role).replace(/^ROLE_/i, '').trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'USER'
}
