/* Release management — the pure part (no React, no network, no clock unless the caller passes "now").
   Everything that decides whether a policy is valid comes from the SHARED rules in src/lib/update/update.js, generated from
   nibras-backend/docs/update/code/update.ts (npm run update:sync): the form validates exactly like the server's parsePolicy.
   Words are plain English on purpose (this panel teaches its users). Notes are plain text only: nothing here builds HTML. */
import { parsePolicy, parseVersion, compareVersions, decideUpdate, serverGate, rolloutBucket, UPDATE_START, LANGS } from '../../lib/update/update.js'

export const RELEASE_PLATFORMS = [{ id: 'ios', label: 'iOS' }, { id: 'android', label: 'Android' }]
export const LANG_INFO = [
  { id: 'ckb', label: 'Sorani Kurdish (ckb)', dir: 'rtl' },
  { id: 'ar', label: 'Arabic (ar)', dir: 'rtl' },
  { id: 'kmr', label: 'Kurmanji Kurdish (kmr)', dir: 'ltr' },
  { id: 'en', label: 'English (en)', dir: 'ltr' },
]
export const LIMITS = { blocked: 50, noteLines: 5, noteChars: 140 }
export const CACHE_MINUTES = 6   // BRIEF 5.9 step 10: a change reaches people within about this time (or at once after a CDN purge)

const DAY = 86_400_000

/* ───────────── plain-words error codes (the ones parsePolicy returns, the ones this form adds, the ones the server adds) ───────────── */
const VERSION_RULE = 'It must be 1 to 4 numbers separated by dots (for example 2.1.0): no letters, no leading zeros.'
const CODE_WORDS = {
  shape: 'The policy is not an object.',
  platform: 'The platform in the policy does not match this tab.',
  latest: `Latest is not a version number. ${VERSION_RULE}`,
  min_supported: `Minimum supported is not a version number. ${VERSION_RULE}`,
  min_above_latest: 'Minimum supported is above latest. Nobody could ever satisfy it, so lower it or raise latest.',
  recommended: 'Recommended must be a version number that is not above latest (or empty).',
  blocked: `The blocked list can hold up to ${LIMITS.blocked} versions and each one must be a version number.`,
  blocked_latest: 'Every blocked version must be older than latest. A blocked version that is latest or newer would force people onto a build that is blocked too.',
  next_min: 'Next minimum needs a version number that is not above latest, and a valid date and time.',
  min_os: 'Minimum OS must be an OS release number such as 14 or 17.2 (not an Android API level), or empty.',
  rollout: 'Rollout must be a whole number from 0 to 100.',
  notes: 'The notes are not in the right shape.',
  // added by this form (the server never sees these: they stop the save before it)
  next_min_incomplete: 'Next minimum needs both a version and a date and time, or neither.',
  next_min_date: 'The date and time of the next minimum is not a real date.',
  // added by the server
  no_policy: 'No policy has been saved for this platform yet.',
  upgrade_required: 'The server asks this client to update.',
}
const FIELD_OF = {
  latest: 'latest', min_supported: 'minSupported', min_above_latest: 'minSupported', recommended: 'recommended', blocked: 'blocked', blocked_latest: 'blocked',
  next_min: 'nextMin', next_min_incomplete: 'nextMin', next_min_date: 'nextMin', min_os: 'minOs', rollout: 'rollout', notes: 'notes',
}
export const fieldOfCode = (code) => FIELD_OF[code] || null
export function explainCode(code, extra = {}) {
  if (code === 'blocked' && extra.blockedCount > LIMITS.blocked) return `Too many blocked versions: ${extra.blockedCount} (the limit is ${LIMITS.blocked}).`
  return CODE_WORDS[code] || `The policy was refused (${String(code).slice(0, 60)}).`
}
/** The code a failed request carries. The server's 400 body is {"code":"min_above_latest","errorCode":"APP_VERSION_POLICY_INVALID",...}
    and the shared ApiError keeps errorCode first, so the specific code is read from the body. */
export const serverCode = (err) => (typeof err?.body?.code === 'string' ? err.body.code : (err?.errorCode || null))
/** One sentence for a failed save or load. */
export function describeServerError(err) {
  if (!err) return ''
  if (err.status === 404 && serverCode(err) === 'no_policy') return CODE_WORDS.no_policy
  if (err.status === 400) { const c = serverCode(err); return `The server refused this policy: ${explainCode(c)}` }
  if (err.status === 403) return 'Your account may not change the release policy. It must be an admin, and on the release-admin list when the server has one.'
  if (err.status === 401) return 'You are signed out. Sign in again.'
  return err.message || 'The request failed.'
}

/* ───────────── dates: the date-time picker (local time) <-> epoch milliseconds ───────────── */
const pad = (n, w = 2) => String(n).padStart(w, '0')
/** Epoch ms -> the value of an <input type="datetime-local"> in the viewer's own time zone ("2026-12-29T14:30"). */
export function epochToLocalInput(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** "" -> null (no date), a real local date-time -> epoch ms, anything else -> NaN. February 30th is NaN, not March 2nd. */
export function localInputToEpoch(text) {
  const s = String(text ?? '').trim()
  if (s === '') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (!m) return NaN
  const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number)
  const t = new Date(y, mo - 1, d, h, mi, se)
  if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d || t.getHours() !== h || t.getMinutes() !== mi) return NaN
  return t.getTime()
}
export const isoUtc = (ms) => (typeof ms === 'number' && Number.isFinite(ms) && !Number.isNaN(new Date(ms).getTime()) ? new Date(ms).toISOString().replace('.000Z', 'Z') : '')
/** The picker value for "now plus N days" (playbook step 6 uses 14), rounded up to the next whole minute. */
export const inDaysInput = (days, now) => epochToLocalInput(Math.ceil((now + days * DAY) / 60_000) * 60_000)

/* ───────────── the cleaning preview: the SAME cleaner the server uses (parsePolicy cleans each line) ───────────── */
const PROBE = { platform: 'ios', latest: '1', minSupported: '0', rolloutPercent: 0 }
/** One "what's new" line as the server will store it: control, bidirectional and zero-width characters removed, spaces collapsed, 140 characters. */
export function cleanNoteLine(line) {
  const r = parsePolicy({ ...PROBE, notes: { en: [String(line ?? '')] } }, 'ios')
  return r.ok ? (r.value.notes.en?.[0] ?? '') : ''
}
const codePoints = (s) => Array.from(String(s)).length
/** The lines the textarea holds, how each will be saved, and what will be lost (a line over 140 characters is cut, the 6th line is dropped). */
export function previewNotes(text) {
  const raw = String(text ?? '').split(/\r\n|\r|\n/)
  const lines = raw.map((r) => ({ raw: r, clean: cleanNoteLine(r) })).filter((l) => l.clean.length > 0)
  const kept = lines.slice(0, LIMITS.noteLines)
  return {
    kept: kept.map((l) => ({ ...l, changed: l.clean !== l.raw, cut: codePoints(l.clean) >= LIMITS.noteChars && codePoints(l.raw.trim()) > LIMITS.noteChars })),
    dropped: Math.max(0, lines.length - LIMITS.noteLines),
  }
}

/* ───────────── form <-> policy ───────────── */
/** The list the textarea holds: separated by new lines, commas, semicolons or spaces. Duplicates collapse (first wins). */
export function splitVersionList(text) {
  return [...new Set(String(text ?? '').split(/[\s,;]+/).filter(Boolean))]
}
const countList = (text) => String(text ?? '').split(/[\s,;]+/).filter(Boolean).length

/** A blank form for a platform that has no policy yet: a safe default. latest = minSupported = what the admin typed, rollout 0, everything else off. */
export function defaultForm(version) {
  const v = String(version ?? '').trim()
  return { latest: v, recommended: '', minSupported: v, blocked: '', nextMinVersion: '', nextMinAfter: '', nextMinMs: null, minOs: '', rolloutPercent: '0', requireVersionHeader: false, notes: { ckb: '', ar: '', kmr: '', en: '' } }
}
/** A saved policy (the shape of BRIEF 6.1) as the strings the form edits. nextMinMs remembers the exact stored time, so saving without touching the date never rounds it. */
export function policyToForm(p) {
  const notes = {}
  for (const l of LANGS) notes[l] = (Array.isArray(p?.notes?.[l]) ? p.notes[l] : []).join('\n')
  return {
    latest: p?.latest ?? '', recommended: p?.recommended ?? '', minSupported: p?.minSupported ?? '',
    blocked: (Array.isArray(p?.blocked) ? p.blocked : []).join('\n'),
    nextMinVersion: p?.nextMin?.version ?? '', nextMinAfter: p?.nextMin ? epochToLocalInput(p.nextMin.after) : '', nextMinMs: p?.nextMin ? p.nextMin.after : null,
    minOs: p?.minOs ?? '', rolloutPercent: String(p?.rolloutPercent ?? 0), requireVersionHeader: p?.requireVersionHeader === true, notes,
  }
}

/** The date of the next minimum in epoch ms: null (none), NaN (not a real date) or the number. The exact stored time wins while the picker still shows it. */
export function nextMinMsOf(form) {
  const text = String(form.nextMinAfter ?? '').trim()
  if (text === '') return null
  if (typeof form.nextMinMs === 'number' && epochToLocalInput(form.nextMinMs) === text) return form.nextMinMs
  return localInputToEpoch(text)
}

/** The policy object exactly as it would be sent (BRIEF 6.1 shape), plus the problems only this form can see (a half-filled next minimum). Not yet validated. */
export function formToPolicy(form, platform) {
  const issues = []
  const t = (s) => String(s ?? '').trim()
  const nextVersion = t(form.nextMinVersion), after = nextMinMsOf(form)
  let nextMin = null
  if (nextVersion !== '' || after !== null) {
    if (nextVersion === '' || after === null) issues.push({ code: 'next_min_incomplete', field: 'nextMin' })
    else if (Number.isNaN(after)) issues.push({ code: 'next_min_date', field: 'nextMin' })
    else nextMin = { version: nextVersion, after }
  }
  const rolloutText = t(form.rolloutPercent)
  const notes = {}
  for (const l of LANGS) {
    const lines = previewNotes(form.notes?.[l]).kept.map((x) => x.clean)
    if (lines.length) notes[l] = lines
  }
  const policy = {
    platform,
    latest: t(form.latest),
    recommended: t(form.recommended) === '' ? null : t(form.recommended),
    minSupported: t(form.minSupported),
    blocked: splitVersionList(form.blocked),
    nextMin,
    minOs: t(form.minOs) === '' ? null : t(form.minOs),
    rolloutPercent: /^\d{1,3}$/.test(rolloutText) ? Number(rolloutText) : NaN,
    requireVersionHeader: form.requireVersionHeader === true,
    notes,
  }
  return { policy, issues }
}

/** Live validation with the shared parsePolicy. ok: the object to PUT (rebuilt field by field by parsePolicy, exactly as the server will read it). */
export function validateForm(form, platform) {
  const { policy, issues } = formToPolicy(form, platform)
  if (issues.length) return { ok: false, code: issues[0].code, field: issues[0].field, message: explainCode(issues[0].code) }
  const r = parsePolicy(policy, platform)
  if (!r.ok) return { ok: false, code: r.code, field: fieldOfCode(r.code), message: explainCode(r.code, { blockedCount: countList(form.blocked) }) }
  return { ok: true, policy: r.value, payload: r.value }
}

/** Things worth a second look that are not errors. */
export function formWarnings(form, platform, ctx = {}) {
  const out = []
  const now = ctx.now ?? Date.now()
  for (const l of LANG_INFO) {
    const p = previewNotes(form.notes?.[l.id])
    if (p.dropped > 0) out.push(`${l.label}: only the first ${LIMITS.noteLines} lines are saved; ${p.dropped} more ${p.dropped === 1 ? 'line is' : 'lines are'} dropped.`)
    p.kept.forEach((k, i) => { if (k.cut) out.push(`${l.label}, line ${i + 1}: longer than ${LIMITS.noteChars} characters, so it is cut.`) })
  }
  const anyNotes = LANGS.some((l) => previewNotes(form.notes?.[l]).kept.length > 0)
  if (anyNotes && previewNotes(form.notes?.en).kept.length === 0) out.push('There is no English text. English is the fallback for people whose own language has no text.')
  const listed = String(form.blocked ?? '').split(/[\s,;]+/).filter(Boolean)
  if (listed.length !== splitVersionList(form.blocked).length) out.push('The blocked list had the same version more than once; it is saved once.')
  const after = nextMinMsOf(form)
  if (typeof after === 'number' && Number.isFinite(after) && after <= now && String(form.nextMinVersion ?? '').trim() !== '') out.push('The date of the next minimum has already passed: older versions are forced as soon as you save.')
  const latest = parseVersion(String(form.latest ?? '').trim()), was = parseVersion(ctx.saved?.latest)
  if (latest && was && compareVersions(latest, was) < 0) out.push('Latest is lower than the saved one (a rollback). Nobody is asked to downgrade.')
  return out
}

/* ───────────── what changed (audit table, and the "not saved yet" list) ───────────── */
const none = 'none'
const show = {
  text: (v) => (v === null || v === undefined || v === '' ? none : String(v)),
  list: (v) => (Array.isArray(v) && v.length ? v.join(', ') : none),
  next: (v) => (v && typeof v === 'object' ? `${v.version} after ${isoUtc(v.after) || v.after}` : none),
  bool: (v) => (v === true ? 'on' : 'off'),
  notes: (v) => (Array.isArray(v) && v.length ? `${v.length} ${v.length === 1 ? 'line' : 'lines'}: ${v.join(' / ')}` : none),
}
const FIELDS = [
  ['latest', 'Latest', show.text], ['recommended', 'Recommended', show.text], ['minSupported', 'Minimum supported', show.text], ['blocked', 'Blocked', show.list],
  ['nextMin', 'Next minimum', show.next], ['minOs', 'Minimum OS', show.text], ['rolloutPercent', 'Rollout %', show.text], ['requireVersionHeader', 'Require version header', show.bool],
]
/** [{ field, label, from, to }] for every field that differs. before = null means the first policy of the platform. Reads untrusted JSON defensively: it only builds text. */
export function diffPolicy(before, after) {
  const a = before && typeof before === 'object' ? before : null, b = after && typeof after === 'object' ? after : {}
  const rows = []
  for (const [key, label, fmt] of FIELDS) {
    const from = a ? fmt(a[key]) : none, to = fmt(b[key])
    if (from !== to) rows.push({ field: key, label, from, to })
  }
  for (const l of LANGS) {
    const from = a ? show.notes(a.notes?.[l]) : none, to = show.notes(b.notes?.[l])
    if (from !== to) rows.push({ field: `notes.${l}`, label: `Notes (${l})`, from, to })
  }
  return rows
}
/** The first write has no "before": say so, in one line. */
export const isFirstWrite = (row) => row && (row.before === null || row.before === undefined)

/** Is the policy this page loaded older than the newest audit row? (A cached public copy can lag; saving over a newer change would undo it.) */
export function loadedIsBehind(loaded, auditRows, platform) {
  const newest = Array.isArray(auditRows) ? auditRows[0] : null
  if (!loaded || !newest?.after) return false
  const a = parsePolicy(loaded, platform), b = parsePolicy(newest.after, platform)
  return a.ok && b.ok && JSON.stringify(a.value) !== JSON.stringify(b.value)
}

/* ───────────── Stop everything (BRIEF 5.9 step 10) ───────────── */
/** rolloutPercent 0, recommended empty, nextMin empty, blocked empty, minSupported "0". Latest, minOs, the version-header switch and the notes stay as they are. */
export function stopEverythingPayload(policy) {
  return { ...policy, rolloutPercent: 0, recommended: null, nextMin: null, blocked: [], minSupported: '0' }
}
/** What the confirm dialog says will change: only the fields that actually differ, and what stays. */
export function stopEverythingPlan(policy) {
  const payload = stopEverythingPayload(policy)
  const changes = diffPolicy(policy, payload)
  const stays = [['latest', 'Latest', show.text], ['minOs', 'Minimum OS', show.text], ['requireVersionHeader', 'Require version header', show.bool]].map(([k, label, fmt]) => ({ label, value: fmt(policy[k]) }))
  return { payload, changes, stays, headerStillOn: policy.requireVersionHeader === true }
}

/* ───────────── "what will people see" ───────────── */
/** Two made-up installs: one that falls inside the rollout and one that falls outside (null when the percentage makes that impossible). */
export function sampleInstalls(version, percent) {
  let inside = null, outside = null
  for (let i = 0; i < 20_000 && (inside === null || outside === null); i++) {
    const id = `sample${pad(i, 16)}`          // 22 characters, letters and digits: a valid install id
    const inRoll = percent >= 100 || rolloutBucket(id, version) < percent
    if (inRoll && inside === null) inside = id
    if (!inRoll && outside === null) outside = id
  }
  return { inside, outside }
}

const REASON_WORDS = {
  invalid_input: 'This version or the policy cannot be compared, so nothing is shown.',
  up_to_date: 'This version is the latest or newer.',
  below_min: 'It is below the minimum supported version.',
  blocked: 'This exact version is on the blocked list.',
  scheduled_min: 'It is below the next minimum and that date has passed.',
  os_unsupported: 'The phone\'s OS is older than the minimum OS.',
  store_not_ready: 'The new version is not in the store yet.',
  not_in_rollout: 'This install is outside the rollout.',
  recommended: 'It is below the recommended version or a deadline is set.',
  available: 'A newer version exists.',
  snoozed: 'The person pressed Later.', skipped: 'The person skipped this version.', cooldown: 'The sheet was shown a moment ago.',
}
const LEVEL_WORDS = {
  none: 'Nothing is shown',
  nudge: 'Nudge: a quiet line in Settings, no sheet',
  soft: 'Soft: a sheet the person may close with Later',
  force: 'Force: the person must update to continue',
}
/** A Decision from decideUpdate in plain words. */
export function describeDecision(d) {
  let headline = LEVEL_WORDS[d.level] || d.level
  if (d.level === 'soft' && d.deadline !== null) headline = `Soft with a deadline until ${isoUtc(d.deadline)}, then force`
  if (d.level === 'force' && d.canUpdate === false) headline += ' (there is no Update button)'
  return { level: d.level, headline, reason: REASON_WORDS[d.reason] || d.reason, target: d.target }
}

/** The answers for one installed version. `policy` is the validated policy (what the form would save). Assumes the new version is live in the store and the person is not busy. */
export function whatPeopleSee(policy, platform, sample, now) {
  const version = String(sample?.version ?? '').trim()
  if (!parseVersion(version)) return { ok: false, message: 'Type the installed version, for example 1.9.0.' }
  const osText = String(sample?.os ?? '').trim()
  if (osText !== '' && !parseVersion(osText)) return { ok: false, message: 'The OS release must look like 14 or 17.2, or be empty.' }
  const ids = sampleInstalls(policy.latest, policy.rolloutPercent)
  const at = (installId, when) => describeDecision(decideUpdate({ platform, version, osVersion: osText || null, installId }, policy, UPDATE_START, { now: when, store: 'confirmed', busy: false }))
  const rows = []
  if (ids.inside !== null) rows.push({ key: 'in', label: policy.rolloutPercent >= 100 ? 'Everyone (rollout 100%)' : `Inside the rollout (${policy.rolloutPercent}% of installs)`, ...at(ids.inside, now) })
  if (ids.outside !== null) rows.push({ key: 'out', label: 'Outside the rollout', ...at(ids.outside, now) })
  if (policy.nextMin && policy.nextMin.after > now) rows.push({ key: 'after', label: `After the deadline (${isoUtc(policy.nextMin.after)})`, ...at(ids.inside ?? ids.outside, policy.nextMin.after) })
  const gate = (v) => { const g = serverGate(v, policy, now); return g.allow ? 'Allowed' : `Refused with HTTP 426 (minimum version ${g.minVersion})` }
  return { ok: true, rows, gate: { withHeader: gate(version), noHeader: gate(null) } }
}

/* ───────────── the playbook (BRIEF 5.9, the order matters) ───────────── */
export const PLAYBOOK = [
  { step: 1, doit: 'Build, test, submit the store builds.', then: 'Nothing to do in this panel yet.' },
  { step: 2, doit: 'Wait until the version is live in each store (Apple "Ready for Sale", Google Play released).', then: 'Never announce a version that people cannot install yet.' },
  { step: 3, doit: 'Here: set latest, the notes in four languages and rollout 10.', then: 'Watch crash and error rates.' },
  { step: 4, doit: 'Raise rollout to 50, then 100.', then: 'Leave a day or more between steps.' },
  { step: 5, doit: 'A feature or security release: set recommended = latest.', then: 'The soft sheet starts. A tiny fix: leave recommended alone (Settings nudge only).' },
  { step: 6, doit: 'Retiring an old version: set next minimum = a version and a date 14 days from now.', then: 'Soft sheet with a deadline, then force on the date.' },
  { step: 7, doit: 'Raise minimum supported only when the old version is unsafe or an old API is removed.', then: 'Check adoption first.' },
  { step: 8, doit: 'After about 95% of requests carry X-App-Version, you may switch on require version header.', then: 'Not before: clients older than this feature do not send it.' },
  { step: 9, doit: 'A bad release: add its exact version to the blocked list.', then: 'Those installs are forced and the server refuses them with 426.' },
  { step: 10, doit: 'Stop everything: rollout 0, recommended empty, next minimum empty, blocked empty, minimum supported 0.', then: `Takes effect within the cache time (about ${CACHE_MINUTES} minutes) or at once after a CDN purge.` },
]
export const HEADER_WARNING = 'Switch this on only after about 95% of requests carry the X-App-Version header (playbook step 8). Apps older than this feature do not send it, so the server would refuse them with HTTP 426.'
