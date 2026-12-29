/* Platform roles for the admin panel — USER and ADMIN only (backend docs/security/RBAC.md).
   There are no account types (no scholar / researcher) and no staff tiers (no moderator / support / analyst).
   Anything else an older server sends is read as USER. ADMIN moderates (take down / restore with a reason) but
   NEVER edits what somebody else published — this panel has no content-editing forms on purpose. */
export const ROLES = ['USER', 'ADMIN']

export function normalizeRole(role) {
  return String(role == null ? '' : role).replace(/^ROLE_/i, '').trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'USER'
}

/* Release management (app update policy, docs/update/BRIEF.md 5.9 / 6.3): ADMIN only. The server adds its own allow-list
   (app.update.release-admins) on top of ADMIN, so a 403 can still come back for an admin who is not on it: the page says so in plain words. */
export function canManageReleases(user) {
  return normalizeRole(user?.role) === 'ADMIN'
}

/* Text moderation v2 (nibras-backend docs/moderation, DESIGN.md section 6): ADMIN only here. The reviewer, lead and child-safety tiers are
   server allow-lists on top of ADMIN, not roles: GET /api/v1/admin/moderation/text/status answers {abilities:{review, lead, childSafety}}
   and the pages show only those sections. */
export function canUseTextModeration(user) {
  return normalizeRole(user?.role) === 'ADMIN'
}
