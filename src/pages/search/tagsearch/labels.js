// Plain-word labels for the tag and search screens. The value sent to the server never changes.
export const TAG_STATUSES = ['ACTIVE', 'PENDING_REVIEW', 'RESTRICTED', 'HIDDEN', 'BANNED']

export const TAG_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Normal (ACTIVE)' },
  { value: 'PENDING_REVIEW', label: 'Waiting for a check (PENDING_REVIEW)' },
  { value: 'RESTRICTED', label: 'Allowed, but not promoted (RESTRICTED)' },
  { value: 'HIDDEN', label: 'Hidden (HIDDEN)' },
  { value: 'BANNED', label: 'Banned (BANNED)' },
]

/** What each state does, straight from the backend's tag lifecycle. */
export const TAG_STATUS_EFFECT = {
  ACTIVE: 'Searchable, suggested, counted, and allowed in trending.',
  PENDING_REVIEW: 'Found by an exact search, but not suggested and not trending until someone checks it.',
  RESTRICTED: 'Found by an exact search, but never suggested, never shown as a related tag, never trending.',
  HIDDEN: 'The tag page and tag chip are hidden. Posts stay. The tag cannot be found as a tag.',
  BANNED: 'Not searchable, not suggested, not counted. Posts that used it LOSE the tag, and people who followed it stop following it. Spelling variants are matched too.',
}

export const ALIAS_KINDS = [
  { value: 'SYNONYM', label: 'Synonym (same meaning)' },
  { value: 'TRANSLATION', label: 'Translation (another language)' },
  { value: 'TRANSLITERATION', label: 'Transliteration (another script)' },
  { value: 'MISSPELLING', label: 'Common misspelling' },
  { value: 'JOINED_FORM', label: 'Joined form (#my_tag and #mytag)' },
]

export const TRENDING_STATES = [
  { value: 'AUTO', label: 'Let the numbers decide (AUTO)' },
  { value: 'PINNED', label: 'Pinned — always shown (PINNED)' },
  { value: 'SUPPRESSED', label: 'Suppressed — never shown (SUPPRESSED)' },
  { value: 'HELD', label: 'Held — waiting for a check (HELD)' },
]

export const JUDGE_LANGUAGES = [
  { value: 'ar', label: 'Arabic' },
  { value: 'ckb', label: 'Central Kurdish (Sorani)' },
  { value: 'kmr', label: 'Kurmanji' },
  { value: 'en', label: 'English' },
]

export const GRADES = [
  { value: '0', label: '0 — not relevant' },
  { value: '1', label: '1 — related' },
  { value: '2', label: '2 — good' },
  { value: '3', label: '3 — perfect' },
]

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** details::text from tag_admin_audit is JSON text; show it as short readable pairs. Never throws. */
export function detailsText(v) {
  if (v == null || v === '') return ''
  let o = v
  if (typeof v === 'string') { try { o = JSON.parse(v) } catch { return v } }
  if (o && typeof o === 'object') return Object.entries(o).map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(' · ')
  return String(o)
}

/** "#" is shown by the server for the tag page; the admin list returns the bare name. */
export const hashName = (n) => (n ? (String(n).startsWith('#') ? n : `#${n}`) : '—')
