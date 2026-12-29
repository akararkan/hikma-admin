// Release management (the admin page for the app update policy, docs/update/BRIEF.md 5.9 / 6.3 / AC20).
// The pure model is tested here; the pages are checked as source text (this repository has no browser test runner).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as u from '../src/lib/update/update.js'
import * as m from '../src/pages/release/releaseModel.js'
import { canManageReleases } from '../src/roles.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const golden = JSON.parse(read('src/lib/update/golden.json'))
const NOW = Date.UTC(2026, 11, 29, 12, 0, 0)

const SAMPLE = {   // BRIEF 6.1
  platform: 'android', latest: '2.1.0', recommended: '2.1.0', minSupported: '1.8.0', blocked: ['2.0.3'],
  nextMin: { version: '1.9.0', after: 1799755200000 }, minOs: '8.0', rolloutPercent: 50, requireVersionHeader: false,
  notes: { en: ['Faster reels', 'Better chat on small screens', 'Fixes for sharing'] },
}
const form = (over = {}) => ({ ...m.policyToForm(SAMPLE), ...over })
const code = (f, platform = 'android') => { const v = m.validateForm(f, platform); return v.ok ? null : v.code }

// ───────────── form <-> policy ─────────────
test('a policy goes into the form and comes back out unchanged', () => {
  const f = m.policyToForm(SAMPLE)
  assert.equal(f.latest, '2.1.0'); assert.equal(f.blocked, '2.0.3'); assert.equal(f.rolloutPercent, '50'); assert.equal(f.notes.en, 'Faster reels\nBetter chat on small screens\nFixes for sharing'); assert.equal(f.notes.ckb, '')
  const v = m.validateForm(f, 'android')
  assert.ok(v.ok, v.message)
  assert.deepEqual(v.payload, { ...SAMPLE })
  assert.deepEqual(Object.keys(v.payload).sort(), ['blocked', 'latest', 'minOs', 'minSupported', 'nextMin', 'notes', 'platform', 'recommended', 'requireVersionHeader', 'rolloutPercent'])
})

test('empty fields become null or empty, not empty strings', () => {
  const v = m.validateForm(form({ recommended: '', minOs: '', blocked: '', nextMinVersion: '', nextMinAfter: '', nextMinMs: null, notes: { ckb: '', ar: '', kmr: '', en: '' } }), 'android')
  assert.ok(v.ok)
  assert.equal(v.payload.recommended, null); assert.equal(v.payload.minOs, null); assert.equal(v.payload.nextMin, null); assert.deepEqual(v.payload.blocked, []); assert.deepEqual(v.payload.notes, {})
})

test('every policy the server accepts (golden) fills the form and validates back to the very same policy', () => {
  let n = 0
  for (const c of golden.policies) {
    if (!c.parsed.ok) continue
    const v = m.validateForm(m.policyToForm(c.parsed.value), 'android')
    assert.ok(v.ok, JSON.stringify(c.input)); assert.deepEqual(JSON.parse(JSON.stringify(v.payload)), c.parsed.value); n++
  }
  assert.ok(n >= 3)
})

test('the blocked list takes lines, commas and spaces, and a repeat is saved once', () => {
  assert.deepEqual(m.splitVersionList('2.0.3, 2.0.4\n2.0.3  1.9'), ['2.0.3', '2.0.4', '1.9'])
  assert.ok(m.formWarnings(form({ blocked: '2.0.3\n2.0.3' }), 'android').some((w) => /more than once/.test(w)))
})

test('a new policy starts safe: latest = minimum supported = what was typed, rollout 0, nothing else', () => {
  const v = m.validateForm(m.defaultForm(' 1.4.0 '), 'ios')
  assert.ok(v.ok)
  assert.deepEqual(v.payload, { platform: 'ios', latest: '1.4.0', recommended: null, minSupported: '1.4.0', blocked: [], nextMin: null, minOs: null, rolloutPercent: 0, requireVersionHeader: false, notes: {} })
  assert.ok(code(m.defaultForm('x')) !== null)
})

// ───────────── validation (the shared parsePolicy, shown in plain words) ─────────────
test('validation errors carry the server code, the field and plain words', () => {
  const cases = [
    [{ latest: 'v2' }, 'latest', 'latest'], [{ latest: '2.1.0-beta' }, 'latest', 'latest'], [{ latest: '' }, 'latest', 'latest'],
    [{ minSupported: '1.08' }, 'min_supported', 'minSupported'], [{ minSupported: '2.1.1' }, 'min_above_latest', 'minSupported'],
    [{ recommended: '2.1.1' }, 'recommended', 'recommended'], [{ recommended: 'abc' }, 'recommended', 'recommended'],
    [{ blocked: '2.1.0' }, 'blocked_latest', 'blocked'], [{ blocked: '2.2' }, 'blocked_latest', 'blocked'], [{ blocked: 'x' }, 'blocked', 'blocked'],
    [{ nextMinVersion: '2.1.1' }, 'next_min', 'nextMin'], [{ nextMinVersion: 'x' }, 'next_min', 'nextMin'],
    [{ minOs: '14.' }, 'min_os', 'minOs'], [{ minOs: 'Android 14' }, 'min_os', 'minOs'],
    [{ rolloutPercent: '101' }, 'rollout', 'rollout'], [{ rolloutPercent: '1.5' }, 'rollout', 'rollout'], [{ rolloutPercent: '' }, 'rollout', 'rollout'], [{ rolloutPercent: '-1' }, 'rollout', 'rollout'], [{ rolloutPercent: '5e1' }, 'rollout', 'rollout'],
  ]
  for (const [over, want, field] of cases) {
    const v = m.validateForm(form(over), 'android')
    assert.equal(v.ok, false, JSON.stringify(over)); assert.equal(v.code, want, JSON.stringify(over)); assert.equal(v.field, field)
    assert.ok(v.message.length > 20 && !/undefined|\[object/.test(v.message), v.message)
  }
})

test('51 blocked versions are refused, 50 are fine', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => `1.0.${i}`).join('\n')
  assert.equal(code(form({ blocked: list(50) })), null)
  const v = m.validateForm(form({ blocked: list(51) }), 'android')
  assert.equal(v.code, 'blocked'); assert.match(v.message, /51/)
})

test('a half-filled next minimum is refused by the form, and the date must be a real date', () => {
  assert.equal(code(form({ nextMinAfter: '' , nextMinMs: null })), 'next_min_incomplete')
  assert.equal(code(form({ nextMinVersion: '', })), 'next_min_incomplete')
  assert.equal(code(form({ nextMinAfter: '2026-02-30T10:00', nextMinMs: null })), 'next_min_date')
  assert.equal(code(form({ nextMinAfter: 'soon', nextMinMs: null })), 'next_min_date')
  assert.equal(code(form({ nextMinVersion: '', nextMinAfter: '', nextMinMs: null })), null)
})

test('the platform of the tab is part of the check', () => {
  const { policy } = m.formToPolicy(form(), 'ios')
  assert.equal(u.parsePolicy(policy, 'android').code, 'platform')
})

test('warnings: a passed deadline, a rollback, a missing English text, a cut line', () => {
  const saved = SAMPLE
  assert.ok(m.formWarnings(form({ nextMinAfter: m.epochToLocalInput(NOW - 86_400_000), nextMinMs: null }), 'android', { now: NOW }).some((w) => /already passed/.test(w)))
  assert.ok(m.formWarnings(form({ latest: '2.0.5', minSupported: '1.8.0', recommended: '', blocked: '', nextMinVersion: '', nextMinAfter: '' }), 'android', { saved }).some((w) => /rollback/.test(w)))
  assert.ok(m.formWarnings(form({ notes: { ckb: 'x', ar: '', kmr: '', en: '' } }), 'android').some((w) => /no English/i.test(w)))
  assert.ok(m.formWarnings(form({ notes: { ckb: '', ar: '', kmr: '', en: 'x'.repeat(200) } }), 'android').some((w) => /cut/.test(w)))
  assert.deepEqual(m.formWarnings(form(), 'android', { now: NOW - 10 * 86_400_000 * 1000, saved }), [])
})

// ───────────── notes: the cleaning preview is the server's cleaner ─────────────
test('notes are cleaned like the server does: control, bidi and zero-width characters, spaces, 140 characters, 5 lines', () => {
  assert.equal(m.cleanNoteLine('  a\u0000\u200Bb \t\n c\u202E  '), 'a b c')
  assert.equal(m.cleanNoteLine('x'.repeat(200)).length, 140)
  assert.equal(Array.from(m.cleanNoteLine('😀'.repeat(141))).length, 140)
  const p = m.previewNotes('1\n\n2\n3\n4\n5\n6\n7')
  assert.deepEqual(p.kept.map((l) => l.clean), ['1', '2', '3', '4', '5']); assert.equal(p.dropped, 2)
  const v = m.validateForm(form({ notes: { ckb: '', ar: '', kmr: '', en: '1\n2\n3\n4\n5\n6' } }), 'android')
  assert.deepEqual(v.payload.notes.en, ['1', '2', '3', '4', '5'])
})

test('notes are plain text: markup stays as the text it is and is only ever shown as text', () => {
  assert.equal(m.cleanNoteLine('<script>alert(1)</script> <b>New</b> https://evil.example'), '<script>alert(1)</script> <b>New</b> https://evil.example')
  const l = m.previewNotes('  spaced   out ').kept[0]
  assert.equal(l.clean, 'spaced out'); assert.equal(l.changed, true)
  assert.equal(m.previewNotes('clean').kept[0].changed, false)
  assert.equal(m.previewNotes('x'.repeat(150)).kept[0].cut, true)
  assert.equal(m.previewNotes('x'.repeat(140)).kept[0].cut, false)
})

// ───────────── nextMin: date-time picker <-> epoch milliseconds ─────────────
test('the picker value becomes epoch milliseconds in the viewer\'s time zone, and back', () => {
  assert.equal(m.localInputToEpoch('2026-12-29T14:30'), new Date(2026, 11, 29, 14, 30).getTime())
  assert.equal(m.localInputToEpoch('2026-12-29T14:30:15'), new Date(2026, 11, 29, 14, 30, 15).getTime())
  assert.equal(m.epochToLocalInput(new Date(2026, 11, 29, 14, 30).getTime()), '2026-12-29T14:30')
  for (const ms of [0, 1799755200000, NOW, new Date(2027, 2, 28, 3, 15).getTime()]) assert.equal(m.localInputToEpoch(m.epochToLocalInput(ms)), Math.floor(ms / 60000) * 60000)
  assert.equal(m.localInputToEpoch(''), null); assert.equal(m.localInputToEpoch('  '), null)
  for (const bad of ['2026-02-30T10:00', '2026-13-01T10:00', '2026-12-29', '2026-12-29 14:30', 'x', '2026-12-29T25:00']) assert.ok(Number.isNaN(m.localInputToEpoch(bad)), bad)
})

test('the policy carries nextMin.after as a whole number of milliseconds, picked from the form', () => {
  const f = form({ nextMinVersion: '1.9.0', nextMinAfter: '2026-12-29T14:30', nextMinMs: null })
  const v = m.validateForm(f, 'android')
  assert.ok(v.ok)
  assert.deepEqual(v.payload.nextMin, { version: '1.9.0', after: new Date(2026, 11, 29, 14, 30).getTime() })
  assert.ok(Number.isSafeInteger(v.payload.nextMin.after))
})

test('saving without touching the date keeps the exact stored milliseconds (the picker only shows minutes)', () => {
  const exact = SAMPLE.nextMin.after + 12_345
  const f = m.policyToForm({ ...SAMPLE, nextMin: { version: '1.9.0', after: exact } })
  assert.equal(m.validateForm(f, 'android').payload.nextMin.after, exact)
  const moved = { ...f, nextMinAfter: m.epochToLocalInput(exact + 3_600_000) }
  assert.equal(m.validateForm(moved, 'android').payload.nextMin.after, m.localInputToEpoch(moved.nextMinAfter))
})

test('"14 days from now" is a minute-aligned local time 14 days ahead', () => {
  const t = m.localInputToEpoch(m.inDaysInput(14, NOW))
  assert.ok(t >= NOW + 14 * 86_400_000 && t < NOW + 14 * 86_400_000 + 60_000)
})

// ───────────── what changed ─────────────
test('the change summary names each field once, and the first write is marked', () => {
  const after = { ...SAMPLE, latest: '2.2.0', rolloutPercent: 100, blocked: [], notes: { en: ['A'], ar: ['ب'] } }
  const d = m.diffPolicy(SAMPLE, after)
  assert.deepEqual(d.map((x) => x.field), ['latest', 'blocked', 'rolloutPercent', 'notes.ar', 'notes.en'])
  assert.deepEqual(d.find((x) => x.field === 'latest'), { field: 'latest', label: 'Latest', from: '2.1.0', to: '2.2.0' })
  assert.equal(d.find((x) => x.field === 'blocked').to, 'none')
  assert.deepEqual(m.diffPolicy(SAMPLE, SAMPLE), [])
  assert.ok(m.diffPolicy(null, SAMPLE).length >= 6)
  assert.equal(m.isFirstWrite({ before: null, after: SAMPLE }), true); assert.equal(m.isFirstWrite({ before: SAMPLE }), false)
  assert.match(m.diffPolicy(SAMPLE, { ...SAMPLE, nextMin: { version: '1.9.1', after: 0 } })[0].to, /^1\.9\.1 after 1970-01-01T00:00:00Z$/)
})

test('the change summary survives hostile audit rows (it only builds text)', () => {
  for (const bad of [{ latest: { a: 1 }, blocked: 'x', notes: 5 }, [], 'x', 7, undefined]) assert.doesNotThrow(() => m.diffPolicy(bad, bad))
  assert.equal(typeof m.diffPolicy(null, { latest: '<img src=x onerror=alert(1)>' })[0].to, 'string')
})

test('a loaded policy that is older than the newest audit row is noticed', () => {
  const newer = { ...SAMPLE, rolloutPercent: 100 }
  assert.equal(m.loadedIsBehind(SAMPLE, [{ after: newer }, { after: SAMPLE }], 'android'), true)
  assert.equal(m.loadedIsBehind(SAMPLE, [{ after: SAMPLE }], 'android'), false)
  assert.equal(m.loadedIsBehind(SAMPLE, [], 'android'), false)
  assert.equal(m.loadedIsBehind(null, [{ after: SAMPLE }], 'android'), false)
})

// ───────────── Stop everything ─────────────
test('Stop everything sets exactly the five fields of playbook step 10 and keeps the rest', () => {
  const p = m.stopEverythingPayload(u.parsePolicy({ ...SAMPLE, requireVersionHeader: true }, 'android').value)
  assert.equal(p.rolloutPercent, 0); assert.equal(p.recommended, null); assert.equal(p.nextMin, null); assert.deepEqual(p.blocked, []); assert.equal(p.minSupported, '0')
  assert.equal(p.latest, '2.1.0'); assert.equal(p.minOs, '8.0'); assert.equal(p.requireVersionHeader, true); assert.deepEqual(p.notes, SAMPLE.notes); assert.equal(p.platform, 'android')
  assert.ok(u.parsePolicy(p, 'android').ok, 'the server accepts it')
})

test('after Stop everything nobody is asked to update and nobody is forced', () => {
  const p = m.stopEverythingPayload(u.parsePolicy(SAMPLE, 'android').value)
  for (const version of ['0.1', '1.0.0', '1.8.0', '2.0.3', '2.0.9']) {
    for (const installId of ['sample0000000000000001', null]) {
      const d = u.decideUpdate({ platform: 'android', version, osVersion: null, installId }, p, u.UPDATE_START, { now: NOW, store: 'confirmed', busy: false })
      assert.ok(d.level === 'none', `${version} ${d.level}`)
    }
    assert.equal(u.serverGate(version, p, NOW).allow, true)
  }
})

test('the Stop everything dialog lists what changes and what stays', () => {
  const plan = m.stopEverythingPlan(u.parsePolicy({ ...SAMPLE, requireVersionHeader: true }, 'android').value)
  assert.deepEqual(plan.changes.map((c) => c.field), ['recommended', 'minSupported', 'blocked', 'nextMin', 'rolloutPercent'])
  assert.deepEqual(plan.changes.find((c) => c.field === 'minSupported'), { field: 'minSupported', label: 'Minimum supported', from: '1.8.0', to: '0' })
  assert.equal(plan.headerStillOn, true)
  assert.ok(plan.stays.some((s) => s.label === 'Latest' && s.value === '2.1.0'))
  const already = m.stopEverythingPlan(plan.payload)
  assert.equal(already.changes.length, 0)
})

// ───────────── what will people see ─────────────
test('levels for a typed version: force, soft, nudge, nothing', () => {
  const policy = u.parsePolicy({ ...SAMPLE, rolloutPercent: 100, nextMin: null, blocked: [], recommended: '2.0.0', minSupported: '1.5.0' }, 'android').value
  const level = (v, os) => m.whatPeopleSee(policy, 'android', { version: v, os }, NOW).rows[0].level
  assert.equal(level('1.4.0'), 'force'); assert.equal(level('1.9.0'), 'soft'); assert.equal(level('2.0.5'), 'nudge'); assert.equal(level('2.1.0'), 'none'); assert.equal(level('3.0'), 'none')
  assert.equal(m.whatPeopleSee(policy, 'android', { version: '1.9.0', os: '7' }, NOW).rows[0].level, 'none')
  assert.equal(m.whatPeopleSee(policy, 'android', { version: '1.4.0', os: '7' }, NOW).rows[0].headline.includes('no Update button'), true)
})

test('a deadline reads "soft with a deadline until ..., then force", and a row shows the day after it', () => {
  const policy = u.parsePolicy({ ...SAMPLE, rolloutPercent: 100, recommended: null, minSupported: '1.0.0', blocked: [], nextMin: { version: '1.9.0', after: NOW + 14 * 86_400_000 } }, 'android').value
  const r = m.whatPeopleSee(policy, 'android', { version: '1.8.0' }, NOW)
  assert.equal(r.rows[0].level, 'soft'); assert.match(r.rows[0].headline, /^Soft with a deadline until 2027-01-12T12:00:00Z, then force$/)
  const after = r.rows.find((x) => x.key === 'after')
  assert.equal(after.level, 'force'); assert.match(after.label, /2027-01-12T12:00:00Z/)
})

test('rollout: inside and outside rows, a blocked version, and the server gate', () => {
  const policy = u.parsePolicy({ ...SAMPLE, rolloutPercent: 10, recommended: '2.1.0', blocked: ['2.0.3'], nextMin: null, requireVersionHeader: true }, 'android').value
  const r = m.whatPeopleSee(policy, 'android', { version: '2.0.0' }, NOW)
  assert.deepEqual(r.rows.map((x) => x.key), ['in', 'out']); assert.equal(r.rows[0].level, 'soft'); assert.equal(r.rows[1].level, 'none')
  const blocked = m.whatPeopleSee(policy, 'android', { version: '2.0.3' }, NOW)
  assert.deepEqual(blocked.rows.map((x) => x.level), ['force', 'force']); assert.match(blocked.gate.withHeader, /426.*2\.1\.0/)
  assert.match(blocked.gate.noHeader, /426/)
  const zero = m.whatPeopleSee({ ...policy, rolloutPercent: 0 }, 'android', { version: '2.0.0' }, NOW)
  assert.deepEqual(zero.rows.map((x) => x.key), ['out'])
  const all = m.whatPeopleSee({ ...policy, rolloutPercent: 100 }, 'android', { version: '2.0.0' }, NOW)
  assert.deepEqual(all.rows.map((x) => x.key), ['in'])
})

test('the sample installs really are inside and outside the rollout', () => {
  for (const pct of [1, 10, 50, 99]) {
    const s = m.sampleInstalls('2.1.0', pct)
    assert.ok(u.INSTALL_ID_RE.test(s.inside) && u.INSTALL_ID_RE.test(s.outside))
    assert.ok(u.inRollout(s.inside, '2.1.0', pct)); assert.ok(!u.inRollout(s.outside, '2.1.0', pct))
  }
  assert.equal(m.sampleInstalls('2.1.0', 0).inside, null); assert.equal(m.sampleInstalls('2.1.0', 100).outside, null)
})

test('a typed version that is not a version asks for a version instead of guessing', () => {
  const policy = u.parsePolicy(SAMPLE, 'android').value
  for (const v of ['', 'x', '1.2.3-beta', '1.2 (412)']) assert.equal(m.whatPeopleSee(policy, 'android', { version: v }, NOW).ok, false)
  assert.equal(m.whatPeopleSee(policy, 'android', { version: '1.0', os: 'Android 14' }, NOW).ok, false)
})

// ───────────── server answers in plain words ─────────────
test('server errors are read from the body code (the shared client keeps errorCode first)', () => {
  const e400 = { status: 400, errorCode: 'APP_VERSION_POLICY_INVALID', body: { code: 'min_above_latest', errorCode: 'APP_VERSION_POLICY_INVALID', message: 'The policy is not valid: min_above_latest' } }
  assert.equal(m.serverCode(e400), 'min_above_latest')
  assert.match(m.describeServerError(e400), /Minimum supported is above latest/)
  const e404 = { status: 404, errorCode: 'no_policy', body: { code: 'no_policy' } }
  assert.equal(m.serverCode(e404), 'no_policy'); assert.match(m.describeServerError(e404), /No policy has been saved/)
  assert.match(m.describeServerError({ status: 403 }), /may not change the release policy/)
  assert.match(m.describeServerError({ status: 500, message: 'Boom' }), /Boom/)
  assert.equal(m.describeServerError(null), '')
  assert.match(m.explainCode('something_new'), /refused \(something_new\)/)
})

test('the playbook has the ten steps of BRIEF 5.9 in order', () => {
  assert.deepEqual(m.PLAYBOOK.map((p) => p.step), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.match(m.PLAYBOOK[9].doit, /rollout 0.*recommended empty.*next minimum empty.*blocked empty.*minimum supported 0/i)
  assert.match(m.PLAYBOOK[7].doit, /95%/); assert.match(m.HEADER_WARNING, /95%/); assert.match(m.HEADER_WARNING, /X-App-Version/)
})

// ───────────── role gating, routes, and the source-text rules ─────────────
test('only ADMIN may manage releases', () => {
  assert.equal(canManageReleases({ role: 'ADMIN' }), true); assert.equal(canManageReleases({ role: 'ROLE_ADMIN' }), true)
  for (const user of [{ role: 'USER' }, { role: 'MODERATOR' }, { role: '' }, {}, null, undefined, { role: 'ADMINISTRATOR' }]) assert.equal(canManageReleases(user), false, JSON.stringify(user))
})

test('the menu entry and the route exist, the entry is for ADMIN, and the page checks the role before it loads anything', () => {
  const layout = read('src/components/Layout.jsx'), app = read('src/App.jsx'), page = read('src/pages/release/ReleasePage.jsx')
  const entry = layout.split('\n').find((l) => l.includes("to: '/release'"))
  assert.ok(entry, 'nav entry'); assert.match(entry, /label: 'Release management'/); assert.match(entry, /roles: \[A\]/)
  assert.match(app, /<Route path="\/release" element=\{<ReleasePage \/>\} \/>/)
  assert.match(page, /canManageReleases\(user\)/)
  assert.ok(page.indexOf('canManageReleases(user)') < page.indexOf('<ReleaseBody />'), 'the role check comes before the body')
  assert.ok(!/ReleaseApi|PlatformPanel/.test(page.split('export default function ReleasePage')[1]), 'ReleasePage itself loads nothing')
  assert.match(layout, /n\.roles\.includes\(user\?\.role\)/, 'the menu filters by role')
})

test('the API client talks to the documented routes (read the policy with no token and no cache; PUT with the admin token)', () => {
  const api = read('src/api/index.js')
  const block = api.slice(api.indexOf('export const ReleaseApi'), api.indexOf('/* ================= Break-glass'))
  assert.match(block, /get\('\/api\/v1\/app\/version-policy', \{ platform \}, \{ auth: false, cache: 'no-store' \}\)/)
  assert.match(block, /put\(`\$\{V\}\/\$\{platform\}`, policy\)/)
  assert.match(block, /\$\{V\}\/\$\{platform\}\/audit/)
  assert.match(api, /const V = '\/api\/v1\/admin\/app\/version-policy'/)
  assert.match(read('src/api/client.js'), /cache: opts\.cache/)
})

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* sources(p)
    else if (/\.(jsx?|mjs)$/.test(name)) yield p
  }
}
test('no dangerouslySetInnerHTML, innerHTML or raw-HTML sink anywhere in the new code', () => {
  const files = [...sources(join(ROOT, 'src/pages/release')), ...sources(join(ROOT, 'src/lib/update')), join(ROOT, 'scripts/sync-update-core.mjs')]
  assert.ok(files.length >= 4)
  for (const f of files) {
    const text = readFileSync(f, 'utf8')
    assert.ok(!/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|__html|createContextualFragment|\beval\(|new Function\(/.test(text), f)
  }
  assert.ok(!/<a [^>]*href=\{/.test(read('src/pages/release/PlatformPanel.jsx')), 'no link is built from server text')
})

test('no yellow and no physical left/right in the new styles', () => {
  const css = read('src/styles.css')
  const block = css.slice(css.indexOf('.field.has-error > input')).replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(block.length > 500)
  assert.ok(!/#[0-9a-f]{3,8}\b|yellow|amber|gold|orange/i.test(block), 'only the panel\'s colour tokens (var(--...)) are used')
  assert.ok(!/(margin|padding|border)-(left|right)|text-align:\s*(left|right)|\b(left|right):/.test(block))
})
