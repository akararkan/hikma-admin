// The update rules the release form uses, generated from nibras-backend/docs/update/code/update.ts (npm run update:sync).
// They are replayed against the server's golden answers, so the form validates exactly like the server's parsePolicy,
// and compared with the backend's own copy of golden.json when the backend repository is next to this one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as u from '../src/lib/update/update.js'

const golden = JSON.parse(readFileSync(new URL('../src/lib/update/golden.json', import.meta.url), 'utf8'))
const generated = readFileSync(new URL('../src/lib/update/update.js', import.meta.url), 'utf8')
const BACKEND_GOLDEN = '/Users/khi/Documents/nibras-backend/src/test/resources/update/golden.json'
/* Compare through JSON, exactly as golden.json was written. */
const same = (actual, expected, label) => assert.deepEqual(JSON.parse(JSON.stringify(actual ?? null)), expected, label)
const NOW = golden.now

test('the generated module is browser-safe: no Node API, no import', () => {
  assert.ok(!/\bBuffer\b|\brequire\(|\bprocess\.|^import /m.test(generated.replace(/\/\*[\s\S]*?\*\//g, '')), 'update.js must not need Node')
  assert.match(generated, /^\/\* GENERATED from nibras-backend\/docs\/update\/code\/update\.ts/)
})

test('golden has every section at the size the backend wrote', () => {
  for (const k of ['now', 'versions', 'compare', 'policies', 'rollout', 'inRollout', 'decisions', 'later', 'checks', 'gate']) assert.ok(k in golden, k)
  assert.equal(golden.versions.length, 20)
  assert.equal(golden.compare.length, 169)
  assert.equal(golden.policies.length, 17)
  assert.equal(golden.gate.length, 50)
})

test('golden: versions and comparisons', () => {
  for (const c of golden.versions) same(u.parseVersion(c.input), c.parsed, `parse ${JSON.stringify(c.input)}`)
  for (const c of golden.compare) assert.equal(u.compareVersions(u.parseVersion(c.a), u.parseVersion(c.b)), c.result, `${c.a} vs ${c.b}`)
})

test('golden: parsePolicy (the form validates with this), including note cleaning to 140 characters and 5 lines', () => {
  for (const c of golden.policies) same(u.parsePolicy(c.input, 'android'), c.parsed, `policy ${JSON.stringify(c.input)}`)
})

test('golden: rollout, decision (what people see) and the server gate', () => {
  for (const c of golden.rollout) assert.equal(u.rolloutBucket(c.id, c.version), c.bucket)
  for (const c of golden.inRollout) assert.equal(u.inRollout(c.id, '2.0.0', c.percent), c.result)
  for (const c of golden.decisions) same(u.decideUpdate(c.inst, c.policy, c.state, c.ctx), c.decision, JSON.stringify(c.inst) + JSON.stringify(c.policy))
  for (const c of golden.gate) same(u.serverGate(c.client, c.policy, NOW), c.result, JSON.stringify(c))
  for (const c of golden.later) same(u.afterLater(c.state && { ...u.UPDATE_START, snoozedVersion: '2.0.0', snoozeCount: c.count }, '2.0.0', NOW, c.deadline), c.state)
})

test('this copy of golden.json is byte for byte the backend\'s own (skipped when the backend is not on this machine)', { skip: !existsSync(BACKEND_GOLDEN) }, () => {
  assert.equal(readFileSync(new URL('../src/lib/update/golden.json', import.meta.url), 'utf8'), readFileSync(BACKEND_GOLDEN, 'utf8'))
})

test('npm run update:check: the generated module matches update.ts (skipped without the backend)', { skip: !existsSync('/Users/khi/Documents/nibras-backend/docs/update/code/update.ts') }, () => {
  const r = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(new URL('../scripts/sync-update-core.mjs', import.meta.url)), '--check'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
})
