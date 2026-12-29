/* Text moderation v2, reviewer tools: the pure part (no React, no network, no storage, no clock unless a caller passes one).
   Wire contract: nibras-backend/docs/moderation/DESIGN.md section 6. Rules: BRIEF 4.5, 4.8, 5.4, 5.6, 5.7, 5.11, 6.5.

   Nothing in this folder ships a word, an insult or a threat. The word list is typed by reviewers at runtime; the examples in
   tests and in the mock backend are placeholders such as "placeholder-one". Nothing here writes to any browser storage.

   The constants and validateThresholds below are COPIED from nibras-backend/docs/moderation/code/textmod.ts (same logic, same codes);
   tests/textmod.test.js replays the same cases as textmod.test.ts. If textmod.ts changes, change this file and that test together. */

/* ───────────── copied from textmod.ts ───────────── */
export const SURFACES = ['username', 'display_name', 'tag', 'bio', 'caption', 'comment', 'reply', 'chat', 'search']
export const LANGS = ['ckb', 'kmr', 'ar', 'en', 'other', 'unknown']
export const ACTIONS = ['allow', 'nudge', 'limit', 'hold', 'block', 'escalate']
export const PROFILES = ['identity', 'public', 'private', 'search']
export const COVERAGES = ['strong', 'medium', 'none']
export const BANDS = ['nudge', 'limit', 'hold', 'block']
export const PROFILE_OF = { username: 'identity', display_name: 'identity', tag: 'identity', bio: 'public', caption: 'public', comment: 'public', reply: 'public', chat: 'private', search: 'search' }
export const COVERAGE = { en: 'strong', ar: 'medium', ckb: 'none', kmr: 'none', other: 'none', unknown: 'none' }
export const LEX_CATEGORIES = ['threat', 'hate', 'harassment', 'sexual', 'profanity', 'self_harm', 'minor_sexual']
export const LEX_MATCHES = ['word', 'prefix', 'phrase']
export const MAX_LEXICON = 20000
const B = (nudge, limit, hold, block) => ({ nudge, limit, hold, block })
const NO = () => B(null, null, null, null)
/** Starting numbers only (textmod.ts). Calibrate each language on the owner's labelled set before changing them (BRIEF 5.6). */
export const DEFAULT_THRESHOLDS = {
  identity: { strong: B(null, null, 0.70, 0.90), medium: B(null, null, 0.75, null), none: NO() },
  public: { strong: B(0.60, 0.80, 0.92, 0.98), medium: B(0.70, 0.85, 0.95, null), none: NO() },
  private: { strong: B(0.75, 0.95, null, null), medium: B(null, 0.97, null, null), none: NO() },
  search: { strong: B(null, 0.80, null, null), medium: B(null, 0.85, null, null), none: NO() },
}
/** Same function as textmod.ts validateThresholds. Returns {ok:true,value} or {ok:false,code:'missing'|'bands'}. */
export function validateThresholds(t) {
  for (const p of PROFILES) for (const c of COVERAGES) {
    const b = t?.[p]?.[c]; if (!b) return { ok: false, code: 'missing' }
    let prev = 0
    for (const v of [b.nudge, b.limit, b.hold, b.block]) {
      if (v === null) continue
      if (typeof v !== 'number' || !(v <= 1) || v <= prev) return { ok: false, code: 'bands' }
      prev = v
    }
  }
  return { ok: true, value: t }
}

/* ───────────── modes, surfaces, plain words ───────────── */
export const MODES = ['off', 'shadow', 'lexicon_only', 'enforce']
export const MODE_WORDS = {
  off: 'Off: nothing is checked and nothing changes for people.',
  shadow: 'Shadow: the decision is stored but nothing happens to anybody.',
  lexicon_only: 'Word list only: only the word list acts (the emergency mode).',
  enforce: 'Enforce: the full decision acts.',
}
export const SURFACE_WORDS = {
  username: 'Usernames', display_name: 'Display and other names', tag: 'Tags', bio: 'Profile bio', caption: 'Captions (posts, stories)',
  comment: 'Comments (posts, Q&A, research)', reply: 'Replies', chat: 'Private chat', search: 'Search',
}
export const LANG_WORDS = { ckb: 'Sorani Kurdish (ckb)', kmr: 'Kurmanji Kurdish (kmr)', ar: 'Arabic (ar)', en: 'English (en)', other: 'Other language', unknown: 'Language not known', any: 'Any language' }
export const ACTION_WORDS = { allow: 'Allowed', nudge: 'Nudged', limit: 'Hidden behind a warning', hold: 'Held for a person', block: 'Blocked', escalate: 'Escalated' }
export const CATEGORY_WORDS = {
  threat: 'Threat', hate: 'Hate', harassment: 'Harassment', sexual: 'Sexual', profanity: 'Profanity', self_harm: 'Self-harm (care card only)', minor_sexual: 'Child safety (always escalates)',
}
export const PRIORITY_WORDS = { 1: 'Priority 1: child safety', 2: 'Priority 2: held or blocked', 3: 'Priority 3: hidden behind a warning' }
/** Review times we aim for (BRIEF 5.7, decision D8), in minutes. */
export const TARGET_MINUTES = { 1: 4 * 60, 2: 24 * 60, 3: 3 * 24 * 60, appeals: 72 * 60 }
/** What the author is told after an appeal (BRIEF 4.9 drafts, English only for now). The reviewer sees it before answering. */
export const APPEAL_ANSWERS = {
  overturned: 'We looked again and restored it.',
  upheld: 'We looked again and our decision stays.',
}

/* ───────────── abilities: what the SERVER says this person may do ─────────────
   Admin has two roles only (USER, ADMIN). The moderator, lead and child-safety tiers are server allow-lists, so the page asks
   GET status for {abilities:{review, lead, childSafety}} and shows what that says. Nothing here decides who is allowed. */
export const NO_ABILITIES = Object.freeze({ review: false, lead: false, childSafety: false })
export function normalizeAbilities(raw) {
  const a = raw && typeof raw === 'object' ? raw : {}
  return { review: a.review === true, lead: a.lead === true, childSafety: a.childSafety === true }
}
export const TAB_DEFS = [
  { id: 'queue', label: 'Review queue', needs: (a) => a.review || a.childSafety },
  { id: 'appeals', label: 'Appeals', needs: (a) => a.review },
  { id: 'words', label: 'Word list', needs: (a) => a.lead },
  { id: 'config', label: 'Settings', needs: (a) => a.lead },
  { id: 'stats', label: 'Numbers', needs: (a) => a.review || a.lead || a.childSafety },
  { id: 'status', label: 'Status', needs: (a) => a.review || a.lead || a.childSafety },
]
/** The tabs this person is shown. Others are hidden, not greyed out, so nobody is invited to a screen that will answer 403. */
export function tabsFor(abilities) {
  const a = normalizeAbilities(abilities)
  return TAB_DEFS.filter((t) => t.needs(a)).map(({ id, label }) => ({ id, label }))
}
export const firstTabFor = (abilities) => tabsFor(abilities)[0]?.id || null
/** A child-safety-only reviewer reads priority 1 only (BRIEF 6.5): the queue asks for it and does not offer the other priorities. */
export function priorityChoicesFor(abilities) {
  const a = normalizeAbilities(abilities)
  if (a.childSafety && !a.review) return [1]
  return [1, 2, 3]
}

/* ───────────── errors in plain words ───────────── */
/** The status the shared client put on the error: 404 = the server does not have this yet; 403 = not on the list. */
export const isNotAvailable = (e) => e?.status === 404 || e?.status === 501
export const isForbidden = (e) => e?.status === 403
const serverWords = (e) => (typeof e?.body?.message === 'string' && e.body.message.trim() ? ` The server says: "${e.body.message.trim().slice(0, 300)}"` : '')
export function describeError(e, what = 'this') {
  if (!e) return ''
  if (isNotAvailable(e)) return `Not available yet: the server does not have ${what} yet.`
  if (e.status === 401) return 'You are signed out. Sign in again.'
  if (e.status === 403) return `The server refused ${what}. Your account must be an admin and also be on the text-moderation list for this. If you are a reviewer, a different reviewer may have to do this one.${serverWords(e)}`
  if (e.status === 409) return `${serverWords(e).trim() || 'Somebody else changed this first.'} Reload and look again.`
  if (e.status === 429) return 'Too many requests. Wait a moment.'
  if (e.status === 400 || e.status === 422) return `The server refused this.${serverWords(e) || ` (${e.errorCode || e.status})`}`
  return e.message || 'The request failed.'
}

/* ───────────── status ───────────── */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** Tolerant: every field may be missing while the backend is still being built. Never throws. */
export function normalizeStatus(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const modes = {}
  for (const s of SURFACES) { const m = r.modes?.[s] ?? r.surfaces?.[s]?.mode; modes[s] = MODES.includes(m) ? m : null }
  const q = r.queue && typeof r.queue === 'object' ? r.queue : {}
  const queue = [1, 2, 3].map((p) => {
    const x = q[`p${p}`] ?? q[p] ?? {}
    return { priority: p, count: num(x.count), oldestMinutes: num(x.oldestMinutes) }
  })
  const overturn = (Array.isArray(r.overturn) ? r.overturn : []).filter((x) => x && typeof x.lang === 'string')
    .map((x) => ({ lang: x.lang, appeals: num(x.appeals) ?? 0, overturned: num(x.overturned) ?? 0 }))
  return {
    abilities: normalizeAbilities(r.abilities),
    modes, modelReady: typeof r.modelReady === 'boolean' ? r.modelReady : null, guardReady: typeof r.guardReady === 'boolean' ? r.guardReady : null,
    configVersion: num(r.configVersion), queue, appealsOldestMinutes: num(r.appealsOldestMinutes), appealsOpen: num(r.appealsOpen), overturn,
  }
}
export const OVERTURN_STOP = 0.1       // decision D14: more than 1 appeal in 10 overturned, in any language
export const OVERTURN_MIN_SAMPLE = 10  // a rate over fewer appeals than this says nothing yet
/** Languages where more than 1 in 10 resolved appeals was overturned. Languages with a small sample are listed as "too few to judge". */
export function overturnReport(rows, { stop = OVERTURN_STOP, minSample = OVERTURN_MIN_SAMPLE } = {}) {
  return (rows || []).map((x) => {
    const appeals = Math.max(0, Number(x.appeals) || 0), overturned = Math.max(0, Number(x.overturned) || 0)
    const rate = appeals > 0 ? overturned / appeals : null
    const enough = appeals >= minSample
    return { lang: x.lang, appeals, overturned, rate, enough, stop: enough && rate !== null && rate > stop }
  })
}
export const anyOverturnStop = (rows, opts) => overturnReport(rows, opts).some((r) => r.stop)
/** "3 h 20 min", "2 days": for the age of the oldest waiting item. */
export function fmtAge(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return 'none waiting'
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${r} min` : `${h} h` }
  return `${Math.floor(m / 1440)} days`
}
export const overTarget = (minutes, target) => minutes != null && minutes > target

/* ───────────── reviewer welfare (BRIEF 4.8) ───────────── */
export const BREAK_EVERY = 20
/** True when the person has resolved a multiple of N items and has not yet confirmed the break for that count. */
export function breakDue(resolved, ackedAt, every = BREAK_EVERY) {
  return resolved > 0 && resolved % every === 0 && resolved !== ackedAt
}
/** Text starts hidden (blurred) every time: a new item, and again after a break. A Reveal click shows one item. */
export const initialReveal = () => false
/** A revealed text hides again by itself after this long. */
export const REVEAL_SECONDS = 60
/** What is drawn in place of a hidden text. Not the text, not its length. */
export const HIDDEN_DECOY = '████ ██████ ███ ████████ ████ ██████ ███'
export const HIDDEN_TERM_DECOY = '██████'

/* ───────────── queue items ───────────── */
/** One queue row from the server, tolerant. `text` is the snapshot (may be absent: child-safety items carry no preview). */
export function normalizeQueueItem(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const s = r.signals && typeof r.signals === 'object' ? r.signals : {}
  const bucket = num(s.scoreBucket ?? r.scoreBucket)
  return {
    id: r.id ?? r.itemId ?? null,
    priority: [1, 2, 3].includes(Number(r.priority)) ? Number(r.priority) : 2,
    lang: typeof r.lang === 'string' ? r.lang : 'unknown',
    surface: typeof r.surface === 'string' ? r.surface : null,
    action: typeof r.action === 'string' ? r.action : null,
    createdAt: r.createdAt || null,
    text: typeof r.text === 'string' && r.text !== '' ? r.text : null,
    noPreview: r.noPreview === true || Number(r.priority) === 1,
    scoreBucket: bucket === null ? null : Math.max(0, Math.min(10, Math.round(bucket))),
    category: typeof (s.category ?? r.category) === 'string' ? (s.category ?? r.category) : null,
    guardVerdict: typeof (s.guardVerdict ?? r.guardVerdict) === 'string' ? (s.guardVerdict ?? r.guardVerdict) : null,
    appealable: r.appealable !== false,
    legalHold: r.legalHold === true,
  }
}
/** The chips an item card shows. A bucket is a band 0..10, never a raw score; no word is ever named. */
export function signalChips(item) {
  const chips = []
  if (item.scoreBucket !== null) chips.push({ key: 'score', label: `Score band ${item.scoreBucket} of 10` })
  if (item.category) chips.push({ key: 'category', label: `Word list: ${CATEGORY_WORDS[item.category] || item.category}` })
  if (item.guardVerdict) chips.push({ key: 'guard', label: `Second model: ${item.guardVerdict}` })
  if (chips.length === 0) chips.push({ key: 'none', label: 'No signal recorded' })
  return chips
}
export const RESOLVE_RESULTS = ['upheld', 'overturned', 'escalated']
export const RESOLVE_WORDS = {
  upheld: 'Uphold: the decision was right and stays.',
  overturned: 'Overturn: the decision was wrong. The text is restored and the strike is cancelled.',
  escalated: 'Escalate: send it to a lead.',
}
export const NOTE_MAX = 500
export function validateNote(note) {
  const n = Array.from(String(note ?? '')).length
  return n <= NOTE_MAX ? { ok: true } : { ok: false, message: `The note is ${n} characters long. The limit is ${NOTE_MAX}.` }
}
/** The body of POST queue/{id}/resolve. */
export function resolveBody(result, note) {
  if (!RESOLVE_RESULTS.includes(result)) throw new Error('unknown result')
  const body = { result }
  const n = String(note ?? '').trim()
  if (n) body.note = n
  return body
}

/* ───────────── appeals ───────────── */
export function normalizeAppeal(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    id: r.appealId ?? r.id ?? null, decisionId: r.decisionId ?? null, surface: typeof r.surface === 'string' ? r.surface : null,
    lang: typeof r.lang === 'string' ? r.lang : 'unknown', createdAt: r.createdAt || null,
    originalAction: typeof r.originalAction === 'string' ? r.originalAction : null,
    authorNote: typeof r.note === 'string' && r.note !== '' ? r.note : null,
    text: typeof r.text === 'string' && r.text !== '' ? r.text : null,
    firstReviewerIsMe: r.firstReviewerIsMe === true || r.decidedByMe === true,
    status: typeof r.status === 'string' ? r.status : 'open',
  }
}
/** Appeals are read by a DIFFERENT person (BRIEF 4.4, AC16). The server enforces it; the button explains it first. */
export function appealBlockReason(a) {
  return a.firstReviewerIsMe ? 'You made the first decision on this one. A different reviewer must read the appeal.' : null
}
export const APPEAL_RESULTS = ['upheld', 'overturned']
export function appealBody(result, note) {
  if (!APPEAL_RESULTS.includes(result)) throw new Error('unknown result')
  const body = { result }
  const n = String(note ?? '').trim()
  if (n) body.note = n
  return body
}

/* ───────────── word list: entry and CSV rules (BRIEF 5.4) ───────────── */
export const CSV_HEADER = ['term', 'lang', 'category', 'severity', 'match']
export const LIMITS = { termChars: 80, wordMin: 2, prefixMin: 3, phraseMinTokens: 2, setLines: 20000, setLineChars: 500, csvBytes: 2 * 1024 * 1024 }
const tokensOf = (term) => String(term).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const cps = (s) => Array.from(s).length
const LEX_LANGS = [...LANGS, 'any']
const CODE_WORDS = {
  term_empty: 'The term is empty.',
  term_long: `The term is longer than ${LIMITS.termChars} characters.`,
  lang: `The language must be one of: ${LEX_LANGS.join(', ')}.`,
  category: `The category must be one of: ${LEX_CATEGORIES.join(', ')}.`,
  severity: 'The severity must be 1, 2 or 3.',
  match: `The match must be one of: ${LEX_MATCHES.join(', ')}.`,
  word_tokens: 'A "word" entry must be exactly one word.',
  word_short: `A "word" entry needs at least ${LIMITS.wordMin} letters.`,
  prefix_tokens: 'A "prefix" entry must be exactly one word.',
  prefix_short: `A "prefix" entry needs at least ${LIMITS.prefixMin} letters.`,
  phrase_tokens: `A "phrase" entry needs at least ${LIMITS.phraseMinTokens} words.`,
  conflict: 'The same term, match and language appears twice with different categories.',
}
export const explainEntryCode = (code) => CODE_WORDS[code] || `The entry was refused (${String(code).slice(0, 40)}).`
/** The same rules as the server's prepareLexicon, as far as they can be checked WITHOUT the skeleton (the server computes the skeleton,
    BRIEF 5.4). Words are split on anything that is not a letter or digit. The server has the last word. Returns {ok:true,value} or {ok:false,code}. */
export function validateEntry(e) {
  if (!e || typeof e !== 'object') return { ok: false, code: 'term_empty' }
  const term = String(e.term ?? '').replace(/\s+/g, ' ').trim()
  if (!term) return { ok: false, code: 'term_empty' }
  if (cps(term) > LIMITS.termChars) return { ok: false, code: 'term_long' }
  if (!LEX_LANGS.includes(e.lang)) return { ok: false, code: 'lang' }
  if (!LEX_CATEGORIES.includes(e.category)) return { ok: false, code: 'category' }
  const sev = typeof e.severity === 'number' ? e.severity : (/^\d+$/.test(String(e.severity ?? '').trim()) ? Number(e.severity) : NaN)
  if (![1, 2, 3].includes(sev)) return { ok: false, code: 'severity' }
  if (!LEX_MATCHES.includes(e.match)) return { ok: false, code: 'match' }
  const tokens = tokensOf(term), letters = cps(tokens.join(''))
  if (e.match === 'phrase') { if (tokens.length < LIMITS.phraseMinTokens) return { ok: false, code: 'phrase_tokens' } }
  else if (tokens.length !== 1) return { ok: false, code: e.match === 'word' ? 'word_tokens' : 'prefix_tokens' }
  else if (e.match === 'prefix' && letters < LIMITS.prefixMin) return { ok: false, code: 'prefix_short' }
  else if (e.match === 'word' && letters < LIMITS.wordMin) return { ok: false, code: 'word_short' }
  return { ok: true, value: { term, lang: e.lang, category: e.category, severity: sev, match: e.match } }
}

/** RFC 4180 reader: quotes, doubled quotes, commas and line breaks inside quotes, CRLF, a leading BOM. Returns rows of strings. */
export function parseCsvRows(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '')
  const rows = []; let row = [], cell = '', quoted = false, any = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c
    } else if (c === '"' && cell === '') { quoted = true; any = true }
    else if (c === ',') { row.push(cell); cell = ''; any = true }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      if (any || cell !== '' || row.length) { row.push(cell); rows.push(row) }
      row = []; cell = ''; any = false
    } else { cell += c; any = true }
  }
  if (quoted) return { rows, unterminated: true }
  if (any || cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return { rows, unterminated: false }
}

/** Parse and check a word-list CSV on this computer. Nothing is sent or stored here.
    Returns {ok, entries, errors:[{row, column?, code, message}], warnings, rows}. Errors name a row number and a column, never the term itself. */
export function parseLexiconCsv(text, { max = MAX_LEXICON } = {}) {
  const errors = [], warnings = []
  const bytes = new TextEncoder().encode(String(text ?? '')).length
  if (bytes > LIMITS.csvBytes) return { ok: false, entries: [], errors: [{ row: 0, code: 'file_big', message: `The file is larger than ${LIMITS.csvBytes / 1024 / 1024} MB.` }], warnings, rows: 0 }
  const { rows, unterminated } = parseCsvRows(text)
  if (unterminated) errors.push({ row: 0, code: 'quote', message: 'A quoted cell is never closed (a missing quote mark).' })
  if (rows.length === 0) return { ok: false, entries: [], errors: [...errors, { row: 0, code: 'empty', message: 'The file is empty.' }], warnings, rows: 0 }
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const same = header.length === CSV_HEADER.length && CSV_HEADER.every((h, i) => header[i] === h)
  if (!same) return { ok: false, entries: [], errors: [...errors, { row: 1, code: 'header', message: `The first line must be exactly: ${CSV_HEADER.join(',')}` }], warnings, rows: rows.length - 1 }
  const data = rows.slice(1)
  if (data.length === 0) errors.push({ row: 0, code: 'empty', message: 'The file has a header and no entries.' })
  if (data.length > max) errors.push({ row: 0, code: 'too_many', message: `The file has ${data.length} entries. The limit is ${max}.` })
  const entries = []; const seen = new Map()
  data.forEach((cells, i) => {
    const row = i + 2 // line number in the file, header = 1
    if (cells.length === 1 && cells[0].trim() === '') return // a blank line
    if (cells.length !== CSV_HEADER.length) { errors.push({ row, code: 'columns', message: `Row ${row} has ${cells.length} columns, expected ${CSV_HEADER.length}.` }); return }
    const v = validateEntry({ term: cells[0], lang: cells[1].trim().toLowerCase(), category: cells[2].trim().toLowerCase(), severity: cells[3].trim(), match: cells[4].trim().toLowerCase() })
    if (!v.ok) { errors.push({ row, code: v.code, message: `Row ${row}: ${explainEntryCode(v.code)}` }); return }
    const key = `${v.value.match}|${v.value.lang}|${tokensOf(v.value.term).join(' ')}`
    const old = seen.get(key)
    if (old) {
      if (old.category !== v.value.category) { errors.push({ row, code: 'conflict', message: `Row ${row}: ${explainEntryCode('conflict')}` }); return }
      warnings.push(`Row ${row} repeats an earlier row (same term, match, language, category). The server keeps the higher severity.`)
    } else seen.set(key, v.value)
    entries.push(v.value)
  })
  return { ok: errors.length === 0 && entries.length > 0, entries, errors, warnings, rows: data.length }
}

/** The "must stay allowed" set: one sentence or name per line, pasted by the reviewer for THIS session, kept in memory only. */
export function parseAllowedSet(text, { maxLines = LIMITS.setLines, maxChars = LIMITS.setLineChars } = {}) {
  const lines = String(text ?? '').split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return { ok: false, code: 'empty', message: 'Paste your must-stay-allowed set first: one sentence or name per line.' }
  if (lines.length > maxLines) return { ok: false, code: 'too_many', message: `The set has ${lines.length} lines. The limit is ${maxLines}.` }
  const long = lines.findIndex((l) => cps(l) > maxChars)
  if (long >= 0) return { ok: false, code: 'long', message: `Line ${long + 1} is longer than ${maxChars} characters.` }
  return { ok: true, lines }
}
/** The body of POST lexicon/test. */
export const testBody = (entries, lines) => ({ candidates: entries, allowed: lines })
/** What the server answered, in words that never quote the candidate. Accepts {ok, collisions:[{candidate, line}]} (indexes from 0). */
export function readTestAnswer(ans, lines = []) {
  const col = Array.isArray(ans?.collisions) ? ans.collisions : []
  const passed = ans?.ok === true && col.length === 0
  return {
    passed,
    collisions: col.map((c) => ({ candidate: Number(c?.candidate) + 1, line: Number(c?.line) + 1, lineText: lines[Number(c?.line)] ?? null })).filter((c) => c.candidate > 0 && c.line > 0),
  }
}
/** 53-bit string hash (cyrb53). Only used to tell "the same set" from "another set"; the set itself is never copied into the result. */
export function hashLines(lines) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  const s = (lines || []).join('\n')
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}:${(lines || []).length}`
}
/** A test result belongs to the exact entries it tested AND to the exact must-stay-allowed set it was run against.
    Change one letter of either (or clear the set) and it no longer counts. */
export const fingerprint = (entries, lines = []) => JSON.stringify([(entries || []).map((e) => [e.term, e.lang, e.category, e.severity, e.match]), hashLines(lines)])
/** The lines of the set as they are RIGHT NOW (null when the box is empty or refused). */
export const currentSetLines = (text) => { const r = parseAllowedSet(text); return r.ok ? r.lines : null }
/** May Save / Send be enabled? Only when the last test passed for exactly these entries and exactly the set in the box now. */
export function testStillValid(res, entries, allowedText) {
  const lines = currentSetLines(allowedText)
  return !!(res && res.state === 'passed' && lines && Array.isArray(entries) && entries.length > 0 && res.fp === fingerprint(entries, lines))
}
/** The viewer wrote this entry: the Approve button stays disabled (the server refuses it too). */
export function approveBlockReason(entry, viewerId) {
  if (entry?.state && entry.state !== 'pending') return 'This entry is not waiting for approval.'
  if (entry?.authoredByMe === true || (viewerId && entry?.authorId && String(entry.authorId) === String(viewerId))) return 'You wrote this entry. A different person must approve it.'
  return null
}

/* ───────────── settings (config) ───────────── */
export const STRIKE_DAYS = { min: 1, max: 365 }
export function validateRollout(v) {
  const s = String(v ?? '').trim()
  if (!/^\d{1,3}$/.test(s)) return { ok: false, message: 'Rollout must be a whole number from 0 to 100.' }
  const n = Number(s)
  return n >= 0 && n <= 100 ? { ok: true, value: n } : { ok: false, message: 'Rollout must be a whole number from 0 to 100.' }
}
/** Text box to a band value: empty = off (null), otherwise a number above 0 and up to 1. */
export function parseBand(v) {
  const s = String(v ?? '').trim()
  if (s === '') return { ok: true, value: null }
  if (!/^\d*\.?\d+$/.test(s)) return { ok: false }
  return { ok: true, value: Number(s) }
}
export const thresholdsToForm = (t) => Object.fromEntries(PROFILES.map((p) => [p, Object.fromEntries(COVERAGES.map((c) => [c, Object.fromEntries(BANDS.map((b) => [b, t?.[p]?.[c]?.[b] == null ? '' : String(t[p][c][b])]))]))]))
export function formToThresholds(f) {
  const out = {}
  for (const p of PROFILES) { out[p] = {}; for (const c of COVERAGES) { out[p][c] = {}; for (const b of BANDS) { const r = parseBand(f?.[p]?.[c]?.[b]); out[p][c][b] = r.ok ? r.value : NaN } } }
  return out
}
const THRESH_WORDS = {
  missing: 'A profile or coverage row is missing.',
  bands: 'Bands must rise from nudge to limit to hold to block (each higher than the one before, none above 1). An empty box means that band is off.',
}
export const explainThresholdCode = (code) => THRESH_WORDS[code] || 'The thresholds were refused.'
/** Check the whole settings form. `calibrated` is the "I have a calibration report" tick: without it the thresholds are NOT sent. */
export function validateSettings(form, { calibrated = false } = {}) {
  const errors = []
  const surfaces = {}
  for (const s of SURFACES) {
    const f = form.surfaces?.[s] || {}
    if (!MODES.includes(f.mode)) errors.push({ field: `surface.${s}`, message: `${SURFACE_WORDS[s]}: pick a mode.` })
    const r = validateRollout(f.rolloutPercent)
    if (!r.ok) errors.push({ field: `surface.${s}`, message: `${SURFACE_WORDS[s]}: ${r.message}` })
    surfaces[s] = { mode: f.mode, rolloutPercent: r.ok ? r.value : null }
  }
  const sd = String(form.strikeDays ?? '').trim()
  if (!/^\d+$/.test(sd) || Number(sd) < STRIKE_DAYS.min || Number(sd) > STRIKE_DAYS.max) errors.push({ field: 'strikeDays', message: `Strike days must be a whole number from ${STRIKE_DAYS.min} to ${STRIKE_DAYS.max}.` })
  const gf = String(form.guardFrom ?? '').trim()
  const guardFrom = /^\d*\.?\d+$/.test(gf) ? Number(gf) : NaN
  if (!(guardFrom >= 0 && guardFrom <= 1)) errors.push({ field: 'guardFrom', message: 'The second model starts from a number between 0 and 1.' })
  const payload = { surfaces, strikeDays: Number(sd), guardAllUncovered: !!form.guardAllUncovered, guardFrom }
  if (calibrated) {
    const t = formToThresholds(form.thresholds)
    const v = validateThresholds(t)
    if (!v.ok) errors.push({ field: 'thresholds', message: explainThresholdCode(v.code) })
    else { payload.thresholds = t; payload.calibrationReport = true }
  }
  return errors.length ? { ok: false, errors } : { ok: true, payload }
}
/** Have the numbers been touched? Used to warn before leaving the box ticked with edits nobody asked for. */
export const thresholdsChanged = (form, current) => fingerprintT(formToThresholds(form)) !== fingerprintT(current)
const fingerprintT = (t) => JSON.stringify(PROFILES.map((p) => COVERAGES.map((c) => BANDS.map((b) => t?.[p]?.[c]?.[b] ?? null))))
export function configToForm(cfg) {
  const surfaces = {}
  for (const s of SURFACES) {
    const x = cfg?.surfaces?.[s] || {}
    surfaces[s] = { mode: MODES.includes(x.mode) ? x.mode : 'off', rolloutPercent: String(Number.isFinite(Number(x.rolloutPercent)) ? Number(x.rolloutPercent) : 0) }
  }
  return {
    surfaces, strikeDays: String(cfg?.strikeDays ?? 90), guardAllUncovered: cfg?.guardAllUncovered ?? true, guardFrom: String(cfg?.guardFrom ?? 0.5),
    thresholds: thresholdsToForm(cfg?.thresholds || DEFAULT_THRESHOLDS),
  }
}
/** A fresh "stop everything" is effective within this long (DESIGN 7, AC22). */
export const STOP_SECONDS = 60

/* ───────────── stats (counts only) ───────────── */
/** rows: [{week, lang, action, surface?, count}]. Anything else on a row (a text field, say) is dropped here on purpose. */
export function normalizeStats(raw) {
  const rows = (Array.isArray(raw?.rows) ? raw.rows : []).map((r) => ({
    week: String(r?.week ?? ''), lang: String(r?.lang ?? 'unknown'), action: String(r?.action ?? ''), surface: r?.surface ? String(r.surface) : null, count: Math.max(0, Number(r?.count) || 0),
  })).filter((r) => r.week && r.action)
  return { rows }
}
export function pivot(rows, rowKey, colKey, colOrder = []) {
  const seen = [...new Set(rows.map((r) => r[colKey]))]
  const cols = [...colOrder.filter((c) => seen.includes(c)), ...seen.filter((c) => !colOrder.includes(c)).sort()]
  const keys = [...new Set(rows.map((r) => r[rowKey]))].sort()
  const cell = new Map()
  for (const r of rows) cell.set(`${r[rowKey]}|${r[colKey]}`, (cell.get(`${r[rowKey]}|${r[colKey]}`) || 0) + r.count)
  return { cols, rows: keys.map((k) => ({ key: k, cells: cols.map((c) => cell.get(`${k}|${c}`) || 0), total: cols.reduce((n, c) => n + (cell.get(`${k}|${c}`) || 0), 0) })) }
}
