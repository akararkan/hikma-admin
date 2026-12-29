// Text moderation v2, reviewer tools (docs/moderation/ADMIN.md). The pure model is tested directly; the React pieces are rendered on the
// server side through Vite's own loader (no new dependency); the clicking is covered by the browser run against tests/textmod/mock-backend.mjs.
// Every text below is a PLACEHOLDER: this repository never holds a real insult, slur or threat.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as m from '../src/pages/textmod/textmodModel.js'
import { canUseTextModeration, canManageReleases } from '../src/roles.js'
import { startTextModMock, ME } from './textmod/mock-backend.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const BACKEND_TS = join(ROOT, '..', 'nibras-backend', 'docs', 'moderation', 'code', 'textmod.ts')
const clone = () => JSON.parse(JSON.stringify(m.DEFAULT_THRESHOLDS))
const code = (r) => (r.ok ? null : r.code)

// ───────────── thresholds: the same cases as textmod.test.ts and golden.ts ─────────────
test('thresholds: the defaults are valid and are the numbers of textmod.ts', () => {
  assert.equal(m.validateThresholds(m.DEFAULT_THRESHOLDS).ok, true)
  assert.deepEqual(m.DEFAULT_THRESHOLDS.public.strong, { nudge: 0.60, limit: 0.80, hold: 0.92, block: 0.98 })
  assert.deepEqual(m.DEFAULT_THRESHOLDS.public.medium, { nudge: 0.70, limit: 0.85, hold: 0.95, block: null })
  assert.deepEqual(m.DEFAULT_THRESHOLDS.public.none, { nudge: null, limit: null, hold: null, block: null })
  assert.deepEqual(m.DEFAULT_THRESHOLDS.identity.strong, { nudge: null, limit: null, hold: 0.70, block: 0.90 })
  assert.deepEqual(m.DEFAULT_THRESHOLDS.private.strong, { nudge: 0.75, limit: 0.95, hold: null, block: null })
  assert.deepEqual(m.DEFAULT_THRESHOLDS.search.medium, { nudge: null, limit: 0.85, hold: null, block: null })
})

test('thresholds: bands must rise, 1 is allowed, 0 and below are not, strings are not numbers, missing rows are refused', () => {
  const t = (x) => m.validateThresholds(x)
  let x = clone(); x.public.strong.limit = 0.5; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.hold = 0.8; assert.equal(code(t(x)), 'bands', 'equal is not increasing')
  x = clone(); x.public.strong.block = 1.2; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.nudge = 0; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.nudge = -0.1; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.nudge = NaN; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.block = 1; assert.equal(t(x).ok, true, '1 is allowed')
  x = clone(); x.public.strong.nudge = 'a'; assert.equal(code(t(x)), 'bands')
  x = clone(); x.public.strong.nudge = '0.5'; assert.equal(code(t(x)), 'bands')
  x = clone(); delete x.private; assert.equal(code(t(x)), 'missing')
  x = clone(); delete x.search.none; assert.equal(code(t(x)), 'missing')
  x = clone(); delete x.identity.medium; assert.equal(code(t(x)), 'missing')
  x = clone(); x.private.none = null; assert.equal(code(t(x)), 'missing')
  x = clone(); x.identity.none.block = 0.5; assert.equal(t(x).ok, true)
  x = clone(); x.search.strong.block = 0.5; assert.equal(code(t(x)), 'bands')
  x = clone(); x.private.none.hold = 2; assert.equal(code(t(x)), 'bands')
  assert.equal(t({ ...m.DEFAULT_THRESHOLDS, search: undefined }).ok, false)
  assert.equal(t(undefined).ok, false)
})

test('thresholds: golden thresholdChecks (the 7 cases the backend writes into golden.json)', () => {
  const bad = []
  let x = clone(); x.public.strong.limit = 0.5; bad.push(x)
  x = clone(); x.public.strong.hold = 0.8; bad.push(x)
  x = clone(); x.public.strong.block = 1.2; bad.push(x)
  x = clone(); x.public.strong.nudge = 0; bad.push(x)
  x = clone(); x.public.strong.block = 1; bad.push(x)
  x = clone(); delete x.private; bad.push(x)
  x = clone(); x.public.strong.nudge = 'a'; bad.push(x)
  assert.deepEqual(bad.map((b) => { const r = m.validateThresholds(b); return { ok: r.ok, code: r.ok ? null : r.code } }),
    [{ ok: false, code: 'bands' }, { ok: false, code: 'bands' }, { ok: false, code: 'bands' }, { ok: false, code: 'bands' }, { ok: true, code: null }, { ok: false, code: 'missing' }, { ok: false, code: 'bands' }])
})

test('this copy of the rules is the backend textmod.ts: same constants, same answers on 3,000 random threshold tables (skipped without the backend)', async (t) => {
  if (!existsSync(BACKEND_TS)) return t.skip('backend not on this machine')
  const js = stripTypeScriptTypes(readFileSync(BACKEND_TS, 'utf8'))
  const ts = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
  assert.deepEqual(m.SURFACES, [...ts.SURFACES]); assert.deepEqual(m.LANGS, [...ts.LANGS]); assert.deepEqual(m.ACTIONS, [...ts.ACTIONS])
  assert.deepEqual(m.LEX_CATEGORIES, [...ts.LEX_CATEGORIES]); assert.equal(m.MAX_LEXICON, ts.MAX_LEXICON)
  assert.deepEqual(m.COVERAGE, ts.COVERAGE); assert.deepEqual(m.PROFILE_OF, ts.PROFILE_OF); assert.deepEqual(m.DEFAULT_THRESHOLDS, ts.DEFAULT_THRESHOLDS)
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const pickV = () => { const r = rnd(); return r < 0.25 ? null : r < 0.3 ? 'x' : r < 0.33 ? NaN : r < 0.36 ? -0.2 : r < 0.4 ? 1.5 : r < 0.43 ? 0 : r < 0.46 ? 1 : Math.round(rnd() * 20) / 20 }
  for (let i = 0; i < 3000; i++) {
    const tbl = clone()
    for (const p of m.PROFILES) for (const c of m.COVERAGES) for (const b of m.BANDS) if (rnd() < 0.4) tbl[p][c][b] = pickV()
    if (rnd() < 0.05) delete tbl[m.PROFILES[Math.floor(rnd() * 4)]]
    const a = m.validateThresholds(tbl), b = ts.validateThresholds(tbl)
    assert.equal(a.ok, b.ok, JSON.stringify(tbl)); if (!a.ok) assert.equal(a.code, b.code)
  }
})

// ───────────── settings form ─────────────
const cfgSample = () => ({ configVersion: 3, surfaces: Object.fromEntries(m.SURFACES.map((s) => [s, { mode: 'shadow', rolloutPercent: 10 }])), thresholds: clone(), strikeDays: 90, guardAllUncovered: true, guardFrom: 0.5 })

test('settings: the thresholds are sent ONLY with the "I have a calibration report" tick, and only when they pass validateThresholds', () => {
  const form = m.configToForm(cfgSample())
  const plain = m.validateSettings(form, { calibrated: false })
  assert.ok(plain.ok); assert.equal('thresholds' in plain.payload, false); assert.equal('calibrationReport' in plain.payload, false)
  form.thresholds.public.strong.nudge = '0.9'   // typed but not ticked: still not sent
  assert.equal('thresholds' in m.validateSettings(form, { calibrated: false }).payload, false)
  const bad = m.validateSettings(form, { calibrated: true })   // 0.9 then limit 0.8: bands fall
  assert.equal(bad.ok, false); assert.ok(bad.errors.some((e) => e.field === 'thresholds' && /rise/.test(e.message)))
  form.thresholds.public.strong.nudge = '0.55'
  const good = m.validateSettings(form, { calibrated: true })
  assert.ok(good.ok); assert.equal(good.payload.calibrationReport, true); assert.equal(good.payload.thresholds.public.strong.nudge, 0.55)
  assert.equal(good.payload.thresholds.public.none.nudge, null, 'an empty box is a band that is off')
  assert.equal(m.validateThresholds(good.payload.thresholds).ok, true)
})

test('settings: mode, rollout percent, strike days and guard start are checked in plain words', () => {
  const f = () => m.configToForm(cfgSample())
  let form = f(); form.surfaces.chat.rolloutPercent = '101'; assert.match(m.validateSettings(form).errors[0].message, /0 to 100/)
  form = f(); form.surfaces.chat.rolloutPercent = '1.5'; assert.equal(m.validateSettings(form).ok, false)
  form = f(); form.surfaces.chat.rolloutPercent = ''; assert.equal(m.validateSettings(form).ok, false)
  form = f(); form.surfaces.chat.mode = 'on'; assert.equal(m.validateSettings(form).ok, false)
  form = f(); form.strikeDays = '0'; assert.ok(m.validateSettings(form).errors.some((e) => e.field === 'strikeDays'))
  form = f(); form.strikeDays = '366'; assert.equal(m.validateSettings(form).ok, false)
  form = f(); form.guardFrom = '1.2'; assert.ok(m.validateSettings(form).errors.some((e) => e.field === 'guardFrom'))
  form = f(); form.surfaces.chat.rolloutPercent = '100'; form.surfaces.chat.mode = 'enforce'; assert.ok(m.validateSettings(form).ok)
  assert.deepEqual(m.MODES, ['off', 'shadow', 'lexicon_only', 'enforce'])
  assert.equal(m.configToForm({}).surfaces.chat.mode, 'off', 'nothing is on until a lead turns it on')
})

// ───────────── word list: entry rules and CSV (BRIEF 5.4) ─────────────
const E = (term, match = 'word', over = {}) => ({ term, lang: 'en', category: 'profanity', severity: 1, match, ...over })

test('entry rules: word >= 2 letters and one token, prefix >= 3 letters, phrase >= 2 tokens, term <= 80, enums', () => {
  const c = (e) => code(m.validateEntry(e))
  assert.equal(c(E('placeholder-one')), 'word_tokens', 'two tokens are not a word')
  assert.equal(c(E('abc')), null); assert.equal(c(E('ab')), null); assert.equal(c(E('a')), 'word_short')
  assert.equal(c(E('ab', 'prefix')), 'prefix_short'); assert.equal(c(E('abc', 'prefix')), null); assert.equal(c(E('abc def', 'prefix')), 'prefix_tokens')
  assert.equal(c(E('alpha beta', 'phrase')), null); assert.equal(c(E('alpha', 'phrase')), 'phrase_tokens')
  assert.equal(c(E('   ')), 'term_empty'); assert.equal(c(E('x'.repeat(81))), 'term_long'); assert.equal(c(E('x'.repeat(80))), null)
  assert.equal(c(E('abc', 'word', { lang: 'xx' })), 'lang'); assert.equal(c(E('abc', 'word', { lang: 'any' })), null)
  assert.equal(c(E('abc', 'word', { category: 'rude' })), 'category'); assert.equal(c(E('abc', 'word', { severity: 4 })), 'severity'); assert.equal(c(E('abc', 'word', { severity: '2' })), null)
  assert.equal(c(E('abc', 'regex')), 'match')
  for (const cat of m.LEX_CATEGORIES) assert.equal(c(E('abc', 'word', { category: cat })), null)
  assert.equal(c(E('كتاب')), null, 'Arabic letters count as letters'); assert.equal(c(E('ک')), 'word_short')
  assert.equal(c(E('!!!')), 'word_tokens', 'no letters at all is refused')
})

const csv = (rows) => ['term,lang,category,severity,match', ...rows].join('\n')
test('CSV: the header must be exactly term,lang,category,severity,match; good rows pass; errors name a ROW and never the term', () => {
  const ok = m.parseLexiconCsv(csv(['placeholderone,en,profanity,1,word', 'alpha beta,ar,hate,2,phrase', 'abc,any,threat,3,prefix']))
  assert.ok(ok.ok, JSON.stringify(ok.errors)); assert.equal(ok.entries.length, 3); assert.deepEqual(ok.entries[1], { term: 'alpha beta', lang: 'ar', category: 'hate', severity: 2, match: 'phrase' })
  for (const h of ['term,lang,category,severity', 'lang,term,category,severity,match', 'term,lang,category,severity,match,extra', 'word,lang,category,severity,match']) assert.equal(m.parseLexiconCsv(h + '\nabc,en,hate,1,word').errors[0].code, 'header', h)
  assert.ok(m.parseLexiconCsv('Term, Lang ,CATEGORY,Severity,Match\nabc,en,hate,1,word').ok, 'header case and spaces are forgiven')
  const bad = m.parseLexiconCsv(csv(['secretterm,xx,profanity,1,word', 'a,en,profanity,1,word', 'abc,en,profanity,9,word', 'abc,en,rude,1,word', 'abc,en,hate,1,regex', 'one,two']))
  assert.equal(bad.ok, false); assert.equal(bad.errors.length, 6)
  assert.deepEqual(bad.errors.map((e) => e.row), [2, 3, 4, 5, 6, 7])
  assert.ok(bad.errors.every((e) => !/secretterm/.test(e.message)), 'a refused term is never echoed')
  assert.equal(m.parseLexiconCsv('').errors[0].code, 'empty'); assert.equal(m.parseLexiconCsv('term,lang,category,severity,match').ok, false)
})

test('CSV: quotes, commas and line breaks inside quotes, CRLF, BOM, blank lines, repeats and conflicts', () => {
  const t = '\uFEFFterm,lang,category,severity,match\r\n"alpha, beta",en,hate,2,phrase\r\n\r\n"say ""hi"" now",en,hate,1,phrase\r\n"line\nbreak words",ar,hate,1,phrase\r\n'
  const r = m.parseLexiconCsv(t)
  assert.ok(r.ok, JSON.stringify(r.errors)); assert.deepEqual(r.entries.map((e) => e.term), ['alpha, beta', 'say "hi" now', 'line break words'])
  const rep = m.parseLexiconCsv(csv(['abc,en,hate,1,word', 'ABC,en,hate,2,word']))
  assert.ok(rep.ok); assert.equal(rep.warnings.length, 1)
  const conf = m.parseLexiconCsv(csv(['abc,en,hate,1,word', 'abc,en,threat,1,word']))
  assert.equal(conf.ok, false); assert.equal(conf.errors[0].code, 'conflict')
  assert.ok(m.parseLexiconCsv(csv(['abc,en,hate,1,word', 'abc,ar,threat,1,word'])).ok, 'the same term in another language is not a conflict')
  assert.equal(m.parseLexiconCsv('term,lang,category,severity,match\n"abc,en,hate,1,word').errors[0].code, 'quote')
})

test('CSV: at most 20,000 entries and 2 MB', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => `w${String(i).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[d])},en,hate,1,word`)
  const exact = m.parseLexiconCsv(csv(rows(20000)))
  assert.ok(exact.ok, JSON.stringify(exact.errors.slice(0, 2))); assert.equal(exact.entries.length, 20000)
  const over = m.parseLexiconCsv(csv(rows(20001)))
  assert.equal(over.ok, false); assert.ok(over.errors.some((e) => e.code === 'too_many'))
  assert.equal(m.parseLexiconCsv('x'.repeat(2 * 1024 * 1024 + 1)).errors[0].code, 'file_big')
  assert.equal(m.MAX_LEXICON, 20000)
})

test('the must-stay-allowed set: parsed into lines, limited, and the test answer never needs the candidate text', () => {
  assert.equal(m.parseAllowedSet('').ok, false); assert.equal(m.parseAllowedSet('  \n \n').code, 'empty')
  assert.deepEqual(m.parseAllowedSet('one\r\n\r\n two \nthree').lines, ['one', 'two', 'three'])
  assert.equal(m.parseAllowedSet(Array(20001).fill('x').join('\n')).code, 'too_many'); assert.equal(m.parseAllowedSet('x'.repeat(501)).code, 'long')
  const body = m.testBody([E('abc')], ['line one']); assert.deepEqual(Object.keys(body).sort(), ['allowed', 'candidates'])
  const r = m.readTestAnswer({ ok: false, collisions: [{ candidate: 0, line: 1 }] }, ['a', 'b']); assert.equal(r.passed, false); assert.deepEqual(r.collisions, [{ candidate: 1, line: 2, lineText: 'b' }])
  assert.equal(m.readTestAnswer({ ok: true, collisions: [] }).passed, true); assert.equal(m.readTestAnswer({ ok: true, collisions: [{ candidate: 0, line: 0 }] }).passed, false); assert.equal(m.readTestAnswer(null).passed, false)
  assert.notEqual(m.fingerprint([E('abc')]), m.fingerprint([E('abd')]), 'a test belongs to the exact entries it tested')
})

test('Approve is disabled when the viewer wrote the entry (the server refuses it too)', () => {
  const mine = { id: 1, state: 'pending', authorId: ME }
  assert.match(m.approveBlockReason(mine, ME), /different person/)
  assert.match(m.approveBlockReason({ id: 2, state: 'pending', authorId: 'someone', authoredByMe: true }, ME), /different person/)
  assert.equal(m.approveBlockReason({ id: 3, state: 'pending', authorId: 'someone-else' }, ME), null)
  assert.ok(m.approveBlockReason({ id: 4, state: 'active', authorId: 'x' }, ME), 'only pending entries wait for approval')
  assert.equal(m.approveBlockReason({ id: 5, state: 'pending', authorId: 'x' }, null), null, 'unknown viewer: the server decides')
})

// ───────────── roles and abilities ─────────────
test('role gating: ADMIN only on this side; the reviewer, lead and child-safety tiers are what the SERVER says', () => {
  assert.equal(canUseTextModeration({ role: 'ADMIN' }), true); assert.equal(canUseTextModeration({ role: 'ROLE_ADMIN' }), true)
  for (const r of ['USER', 'MODERATOR', 'MODERATION_LEAD', 'CHILD_SAFETY_REVIEWER', '', undefined]) assert.equal(canUseTextModeration({ role: r }), false, String(r))
  assert.equal(canUseTextModeration(null), false); assert.equal(canManageReleases({ role: 'ADMIN' }), true)
  assert.deepEqual(m.ROLES, undefined); const roles = read('src/roles.js'); assert.match(roles, /ROLES = \['USER', 'ADMIN'\]/, 'still two roles only')
  const ids = (a) => m.tabsFor(a).map((t) => t.id)
  assert.deepEqual(ids({}), []); assert.deepEqual(ids(null), []); assert.deepEqual(ids({ review: 'yes' }), [], 'only true counts')
  assert.deepEqual(ids({ review: true }), ['queue', 'appeals', 'stats', 'status'])
  assert.deepEqual(ids({ lead: true }), ['words', 'config', 'stats', 'status'])
  assert.deepEqual(ids({ childSafety: true }), ['queue', 'stats', 'status'], 'child safety reads the queue only, no appeals, no word list')
  assert.deepEqual(ids({ review: true, lead: true, childSafety: true }), ['queue', 'appeals', 'words', 'config', 'stats', 'status'])
  assert.equal(m.firstTabFor({ lead: true }), 'words'); assert.equal(m.firstTabFor({}), null)
  assert.deepEqual(m.priorityChoicesFor({ childSafety: true }), [1]); assert.deepEqual(m.priorityChoicesFor({ childSafety: true, review: true }), [1, 2, 3]); assert.deepEqual(m.priorityChoicesFor({ review: true }), [1, 2, 3])
})

test('errors in plain words: 404 is "not available yet", 403 says who may, the server\'s own words are shown (appeal by the same reviewer)', () => {
  const e = (status, message, extra = {}) => ({ status, message: message || 'HTTP ' + status, body: message ? { message } : null, ...extra })
  assert.match(m.describeError(e(404), 'the review queue'), /Not available yet/); assert.equal(m.isNotAvailable(e(404)), true); assert.equal(m.isNotAvailable(e(403)), false)
  assert.match(m.describeError(e(403)), /on the text-moderation list/)
  assert.match(m.describeError(e(409, 'An appeal must be read by a different reviewer than the first decision.')), /different reviewer than the first decision/)
  assert.match(m.describeError(e(403, 'The author may not approve their own entry.')), /The server says: "The author may not approve their own entry\."/)
  assert.match(m.describeError(e(400, 'Thresholds refused')), /Thresholds refused/)
  assert.equal(m.describeError(null), '')
  assert.match(m.appealBlockReason({ firstReviewerIsMe: true }), /different reviewer/); assert.equal(m.appealBlockReason({ firstReviewerIsMe: false }), null)
})

// ───────────── queue, welfare, status ─────────────
test('queue item: score is a bucket 0..10 (never a raw score), no preview for child safety, chips name no word', () => {
  const it = m.normalizeQueueItem({ id: 'q1', priority: 2, lang: 'ar', surface: 'comment', action: 'hold', text: 'sample', signals: { scoreBucket: 7.4, category: 'harassment', guardVerdict: 'unsafe', score: 0.93, term: 'LEAK' } })
  assert.equal(it.scoreBucket, 7); assert.ok(!('score' in it) && !JSON.stringify(it).includes('LEAK'), 'only the known fields survive')
  assert.equal(m.normalizeQueueItem({ id: 'q', scoreBucket: 99 }).scoreBucket, 10); assert.equal(m.normalizeQueueItem({ id: 'q' }).scoreBucket, null)
  assert.deepEqual(m.signalChips(it).map((c) => c.label), ['Score band 7 of 10', 'Word list: Harassment', 'Second model: unsafe'])
  assert.equal(m.signalChips(m.normalizeQueueItem({ id: 'q' }))[0].key, 'none')
  const cs = m.normalizeQueueItem({ id: 'q', priority: 1, text: 'should not be shown' }); assert.equal(cs.noPreview, true)
  assert.deepEqual(m.resolveBody('overturned', '  because  '), { result: 'overturned', note: 'because' }); assert.deepEqual(m.resolveBody('upheld', ''), { result: 'upheld' })
  assert.throws(() => m.resolveBody('deleted')); assert.equal(m.validateNote('x'.repeat(500)).ok, true); assert.equal(m.validateNote('x'.repeat(501)).ok, false)
})

test('reviewer welfare: a break is due at every 20th resolved item until the reviewer confirms it; text starts hidden', () => {
  const due = (n, acked = 0) => m.breakDue(n, acked)
  assert.equal(m.BREAK_EVERY, 20)
  assert.equal(due(0), false); assert.equal(due(19), false); assert.equal(due(20), true); assert.equal(due(20, 20), false); assert.equal(due(21, 20), false); assert.equal(due(40, 20), true); assert.equal(due(40, 40), false)
  assert.equal(m.initialReveal(), false)
})

test('status: tolerant of a half-built server, "1 in 10" overturn rule of D14 with a minimum sample', () => {
  const s = m.normalizeStatus({ abilities: { review: true }, modes: { chat: 'enforce', search: 'nope' }, queue: { p1: { count: 2, oldestMinutes: 30 } }, overturn: [{ lang: 'ckb', appeals: 8, overturned: 3 }, { lang: 'ar', appeals: 40, overturned: 7 }, { lang: 'en', appeals: 120, overturned: 6 }, { lang: 'x' }] })
  assert.deepEqual(s.abilities, { review: true, lead: false, childSafety: false }); assert.equal(s.modes.chat, 'enforce'); assert.equal(s.modes.search, null); assert.equal(s.queue[0].count, 2); assert.equal(s.queue[1].count, null)
  assert.doesNotThrow(() => m.normalizeStatus(null)); assert.doesNotThrow(() => m.normalizeStatus('x'))
  const r = Object.fromEntries(m.overturnReport(s.overturn).map((x) => [x.lang, x]))
  assert.equal(r.ckb.stop, false, '3 of 8 is too few to judge'); assert.equal(r.ckb.enough, false)
  assert.equal(r.ar.stop, true, '7 of 40 is 17.5 percent, more than 1 in 10'); assert.equal(r.en.stop, false, '5 percent is fine')
  assert.equal(m.anyOverturnStop(s.overturn), true)
  assert.equal(m.overturnReport([{ lang: 'en', appeals: 100, overturned: 10 }])[0].stop, false, 'exactly 1 in 10 is not MORE than 1 in 10')
  assert.equal(m.overturnReport([{ lang: 'en', appeals: 100, overturned: 11 }])[0].stop, true)
  assert.equal(m.overturnReport([{ lang: 'en', appeals: 0, overturned: 0 }])[0].rate, null)
  assert.equal(m.fmtAge(null), 'none waiting'); assert.equal(m.fmtAge(5), '5 min'); assert.equal(m.fmtAge(200), '3 h 20 min'); assert.equal(m.fmtAge(180), '3 h'); assert.equal(m.fmtAge(60 * 72), '3 days')
  assert.equal(m.overTarget(241, m.TARGET_MINUTES[1]), true); assert.equal(m.overTarget(240, m.TARGET_MINUTES[1]), false); assert.equal(m.TARGET_MINUTES.appeals, 72 * 60)
})

test('stats: counts only, whatever else a row carries is dropped; pivot adds up', () => {
  const s = m.normalizeStats({ rows: [{ week: '2026-W50', lang: 'en', action: 'hold', count: 4, text: 'LEAK', term: 'LEAK' }, { week: '2026-W50', lang: 'en', action: 'block', count: 1 }, { week: '2026-W51', lang: 'ar', action: 'hold', count: 2 }, { week: '', action: 'x', count: 9 }] })
  assert.equal(s.rows.length, 3); assert.ok(!JSON.stringify(s).includes('LEAK'))
  const p = m.pivot(s.rows, 'lang', 'action', m.ACTIONS); assert.deepEqual(p.cols, ['hold', 'block']); assert.deepEqual(p.rows.map((r) => [r.key, r.cells, r.total]), [['ar', [2, 0], 2], ['en', [4, 1], 5]])
})

// ───────────── nothing is stored; nothing ships a word ─────────────
const sources = () => readdirSync(join(ROOT, 'src/pages/textmod')).map((f) => [f, read(`src/pages/textmod/${f}`)])
test('no text in storage: the pages never touch localStorage, sessionStorage, IndexedDB, cookies, the Cache API or the console', () => {
  const list = sources(); assert.ok(list.length >= 10)
  for (const [f, src] of list) {
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|\bcaches\b|navigator\.storage|BroadcastChannel|postMessage|console\.(log|info|debug|warn|error)/.test(src), `${f} must not store or log`)
    assert.ok(!/dangerouslySetInnerHTML|innerHTML|<a [^>]*href=\{[^}]*text/.test(src), `${f}: text is plain text, never HTML or a link`)
  }
  const api = read('src/api/index.js'); const block = api.slice(api.indexOf('Text moderation v2'))
  assert.ok(!/localStorage|sessionStorage/.test(block)); assert.ok((block.match(/cache: 'no-store'/g) || []).length >= 1)
  const css = read('src/styles.css'); assert.ok(!/#?(ffd|fc0|ffc|f5b|fbbf|facc|eab|ffeb)[0-9a-f]*\b/i.test(css.slice(css.indexOf('text moderation v2: reviewer tools'))), 'no yellow in the new styles')
})

test('the word-list screen ships no word: no seed list, no prefilled entry, the set is typed at run time, not persisted', () => {
  const words = read('src/pages/textmod/WordsPanel.jsx')
  assert.match(words, /const BLANK = \{ term: '', /, 'a new entry starts empty')
  assert.ok(!/fetch\(|import .* from '.*\.(json|csv|txt)'/.test(words), 'nothing is loaded from a file shipped with the app')
  assert.match(words, /autoComplete="off"/); assert.match(words, /Word-list entries are sensitive/)
  assert.ok(!/useEffect\([^)]*allowed/.test(words), 'the set is not synced anywhere')
  const files = readdirSync(join(ROOT, 'src/pages/textmod')).concat(readdirSync(join(ROOT, 'tests/textmod'))); assert.ok(!files.some((f) => /\.(csv|txt|json)$/.test(f)), 'no data files in the new folders')
  const mock = read('tests/textmod/mock-backend.mjs'); assert.match(mock, /lexicon: \[\]/, 'the mock word list starts empty')
})

// ───────────── components, rendered on the server through Vite ─────────────
async function vite() {
  const { createServer } = await import('vite')
  return createServer({ root: ROOT, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent', optimizeDeps: { noDiscovery: true, include: [] } })
}
test('blurred first: the text is rendered blurred with a Reveal button, nothing is shown by default; a break locks Reveal; no preview for child safety', async () => {
  const v = await vite()
  try {
    const Blurred = (await v.ssrLoadModule('/src/pages/textmod/Blurred.jsx')).default
    const BreakBanner = (await v.ssrLoadModule('/src/pages/textmod/BreakBanner.jsx')).default
    const h = (c, p) => renderToStaticMarkup(React.createElement(c, p))
    const open = h(Blurred, { text: 'Sample text one' })
    assert.match(open, /data-blurred="true"/); assert.match(open, /class="nb-tm-text blurred"/); assert.match(open, />Reveal text</); assert.ok(!/Hide again/.test(open))
    assert.ok(!/Sample text one/.test(open), 'the real text is NOT in the page while hidden (find-in-page, copy and screen readers get nothing)')
    assert.match(open, /aria-hidden="true"/)
    const locked = h(Blurred, { text: 'Sample text one', locked: true, lockedWhy: 'Take your break first.' })
    assert.ok(!/Sample text one/.test(locked))
    assert.match(locked, /<button[^>]*disabled[^>]*>Reveal text/); assert.match(locked, /Take your break first/)
    const none = h(Blurred, { text: null, empty: 'No preview for this item.' }); assert.match(none, /No preview/); assert.ok(!/Reveal/.test(none))
    const br = h(BreakBanner, { resolved: 20, onBack() {} }); assert.match(br, /Time for a short break/); assert.match(br, /resolved 20 items/); assert.match(br, /I took a break, continue/)
    // the CSS really blurs
    const css = read('src/styles.css'); assert.match(css, /\.nb-tm-text\.blurred[^{]*\{ filter: blur\(7px\)/)
  } finally { await v.close() }
})

test('a revealed text hides again: on the break reminder, after REVEAL_SECONDS, and when the tab is hidden', () => {
  const src = read('src/pages/textmod/Blurred.jsx')
  assert.equal(m.REVEAL_SECONDS, 60)
  assert.match(src, /useEffect\(\(\) => \{ if \(locked\) setShown\(false\) \}, \[locked\]\)/, 'locking resets what was revealed')
  assert.match(src, /setTimeout\(\(\) => setShown\(false\), REVEAL_SECONDS \* 1000\)/); assert.match(src, /visibilitychange/); assert.match(src, /document\.hidden/)
  assert.ok(!/\{text\}<\/div>\s*:/.test(src) || /visible\s*\?/.test(src))
  const words = read('src/pages/textmod/WordsPanel.jsx'); assert.match(words, /show \? e\.term : HIDDEN_TERM_DECOY/, 'a hidden word-list term is not in the page')
})

test('a passing word-list test counts only for the same entries AND the same must-stay-allowed set (Save disables when the set is cleared or changed)', () => {
  const entries = [E('abc')], set = 'An ordinary line.\nAnother line.'
  const lines = m.currentSetLines(set)
  const res = { state: 'passed', fp: m.fingerprint(entries, lines) }
  assert.equal(m.testStillValid(res, entries, set), true)
  assert.equal(m.testStillValid(res, entries, ''), false, 'set cleared')
  assert.equal(m.testStillValid(res, entries, '   \n '), false)
  assert.equal(m.testStillValid(res, entries, set + '\nOne more line.'), false, 'a line added')
  assert.equal(m.testStillValid(res, entries, 'An ordinary line.\nAnother lime.'), false, 'one letter changed')
  assert.equal(m.testStillValid(res, entries, 'Another line.\nAn ordinary line.'), false, 'reordered')
  assert.equal(m.testStillValid(res, [E('abd')], set), false, 'entry changed')
  assert.equal(m.testStillValid(res, entries, set + '\n\n'), true, 'blank lines do not matter')
  assert.equal(m.testStillValid({ state: 'refused', fp: res.fp }, entries, set), false); assert.equal(m.testStillValid(res, [], set), false); assert.equal(m.testStillValid(null, entries, set), false)
  assert.ok(!res.fp.includes('ordinary'), 'the result holds a hash of the set, not the set')
  const w = read('src/pages/textmod/WordsPanel.jsx'); assert.match(w, /testStillValid\(res, \[v\.value\], allowedText\)/); assert.match(w, /testStillValid\(res, parsed\.entries, allowedText\)/)
})

test('API client: paths, methods and bodies match DESIGN.md section 6; reads are no-store; nothing is written to storage', async () => {
  const v = await vite(); const writes = []; const calls = []
  const realFetch = globalThis.fetch
  const hadLS = 'localStorage' in globalThis
  globalThis.localStorage = { getItem: () => 'tok', setItem: (...a) => writes.push(a), removeItem: (...a) => writes.push(a) }
  globalThis.sessionStorage = { getItem: () => null, setItem: (...a) => writes.push(a), removeItem: () => writes.push('rm') }
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined, cache: init.cache }); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  try {
    const { TextModApi: T } = await v.ssrLoadModule('/src/api/index.js')
    await T.status(); await T.queue({ lang: 'ar', priority: 2, cursor: 'c1' }); await T.resolve('q1', { result: 'upheld' }); await T.appeals({ lang: 'en' }); await T.resolveAppeal('a1', { result: 'overturned' })
    await T.lexicon({ state: 'pending' }); await T.addLexicon({ term: 'abc' }); await T.approveLexicon('l1'); await T.disableLexicon('l1'); await T.importLexicon({ entries: [] }); await T.testLexicon({ candidates: [], allowed: ['x'] })
    await T.config(); await T.putConfig({ expectedVersion: 3 }); await T.stats({ weeks: 8 }); await T.stopEverything({ reason: 'x' })
    await T.resolve('a/b?c', { result: 'upheld' }); await T.approveLexicon('x y')
    assert.ok(calls.slice(-2).every((c) => !/a\/b\?c|x y/.test(c.url)) && /a%2Fb%3Fc/.test(calls.at(-2).url) && /x%20y/.test(calls.at(-1).url), 'ids are URI-encoded')
    calls.length -= 2
    const P = '/api/v1/admin/moderation/text'
    assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace(/\?.*/, '')}`), [
      `GET ${P}/status`, `GET ${P}/queue`, `POST ${P}/queue/q1/resolve`, `GET ${P}/appeals`, `POST ${P}/appeals/a1/resolve`, `GET ${P}/lexicon`, `POST ${P}/lexicon`, `POST ${P}/lexicon/l1/approve`,
      `POST ${P}/lexicon/l1/disable`, `POST ${P}/lexicon/import`, `POST ${P}/lexicon/test`, `GET ${P}/config`, `PUT ${P}/config`, `GET ${P}/stats`, `POST ${P}/stop-everything`])
    assert.match(calls[1].url, /lang=ar/); assert.match(calls[1].url, /priority=2/); assert.match(calls[1].url, /cursor=c1/)
    assert.deepEqual(calls[10].body, { candidates: [], allowed: ['x'] })
    assert.ok(calls.filter((c) => c.method === 'GET').every((c) => c.cache === 'no-store'), 'reads are never served from the browser cache')
    assert.deepEqual(writes, [], 'nothing was written to localStorage or sessionStorage')
  } finally { globalThis.fetch = realFetch; if (!hadLS) { delete globalThis.localStorage } delete globalThis.sessionStorage; await v.close() }
})

// ───────────── the mock backend applies the rules the pages rely on ─────────────
test('mock backend: same author cannot approve, same reviewer cannot answer an appeal, a collision is refused, a bad table is refused, stop-everything works', async () => {
  const mock = await startTextModMock(5196); const B = 'http://127.0.0.1:5196/api/v1/admin/moderation/text'
  const j = async (method, path, body) => { const r = await fetch(B + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) } }
  try {
    assert.deepEqual((await j('GET', '/lexicon?state=pending')).body.items, [], 'the word list is empty at start')
    await j('POST', '/lexicon', { term: 'placeholder', lang: 'en', category: 'profanity', severity: 1, match: 'word' })
    const id = (await j('GET', '/lexicon?state=pending')).body.items[0].id
    assert.equal((await j('POST', `/lexicon/${id}/approve`)).status, 403)
    assert.equal((await j('POST', '/appeals/ap-2/resolve', { result: 'overturned' })).status, 409)
    assert.equal((await j('POST', '/appeals/ap-1/resolve', { result: 'overturned' })).status, 200)
    const hit = (await j('POST', '/lexicon/test', { candidates: [{ term: 'placeholder', match: 'word' }], allowed: ['an ordinary line', 'a placeholder inside'] })).body
    assert.equal(hit.ok, false); assert.deepEqual(hit.collisions, [{ candidate: 0, line: 1 }])
    assert.equal((await j('POST', '/lexicon/test', { candidates: [{ term: 'placeholder', match: 'word' }], allowed: ['an ordinary line'] })).body.ok, true)
    const bad = clone(); bad.public.strong.limit = 0.5
    const cfg = (await j('GET', '/config')).body
    assert.equal((await j('PUT', '/config', { ...cfg, expectedVersion: cfg.configVersion, thresholds: bad, calibrationReport: true })).status, 400)
    await j('POST', '/stop-everything', {}); const st = (await j('GET', '/status')).body; assert.ok(Object.values(st.modes).every((x) => x === 'lexicon_only'))
    await fetch('http://127.0.0.1:5196/__mock', { method: 'POST', body: JSON.stringify({ unavailable: true }) }); assert.equal((await j('GET', '/status')).status, 404)
  } finally { await mock.close() }
})
