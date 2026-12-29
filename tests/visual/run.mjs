#!/usr/bin/env node
// Visual-integrity audit runner for the admin app (no dependencies).
//   node tests/visual/run.mjs --label before            full matrix, screenshots + diagnostics
//   node tests/visual/run.mjs --label after --assert    same, then fail on regressions (exit 1)
//   node tests/visual/run.mjs --quick --assert          Tier-1 subset only (CI-sized)
// It builds the production bundle into a temp dir (so CSS order matches production), serves it with
// `vite preview` proxying /api to a deterministic mock backend, and drives headless Chrome over CDP.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, sleep } from './cdp.mjs'
import { startMockServer } from './mock-server.mjs'
import { PRELUDE, collect, hitTests, focusCheck } from './diagnostics.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const args = process.argv.slice(2)
const flag = (n) => args.includes(`--${n}`)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const LABEL = opt('label', 'run')
const OUT = opt('out', join('/Users/khi/Documents/nibras-backups/ui-audit-evidence-2026-12-20/admin', LABEL))
const SHOTS = !flag('no-shots')
const APP_PORT = 5181, MOCK_PORT = 5182, CDP_PORT = 9302
const ORIGIN = `http://127.0.0.1:${APP_PORT}`
const ID = '00000100-2222-3333-4444-555555555555'

const TIER1 = ['/login', '/', '/users', '/moderation/review', `/moderation/review/${ID}`, '/moderation/media-review', `/moderation/media-review/${ID}`,
  '/moderation/second-opinion', '/safety', `/safety/reports/${ID}`, '/chat/reports', '/search/tags', '/media/pipelines', '/privacy/erasure', '/feed/v2']
const TIER2 = ['/users/new', '/users/analytics', `/users/${ID}`, '/moderation', '/moderation/content', '/moderation/blocklist', '/moderation/sounds',
  '/moderation/health', '/moderation/settings', '/moderation/dataset', '/moderation/model', '/safety/strikes', '/safety/record', '/safety/analytics',
  '/research', '/qna', '/tags', '/knowledge', '/chat', '/chat/legal-holds', '/media', '/media/storage', '/notifications', '/notifications/announcements',
  '/notifications/email', '/search', '/feed', '/feed/suggestions', '/logs', '/logs/audit', '/analytics', '/ops', '/activity', '/discovery', '/no-such-page']
const VP_ALL = [[320, 568], [360, 640], [390, 844], [430, 932], [844, 390], [768, 1024], [1024, 1366], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]]
const VP_T2 = [[360, 640], [768, 1024], [1440, 900]]
const QUICK = flag('quick')
const log = (...a) => { if (flag('verbose')) console.error(new Date().toISOString().slice(11, 19), ...a) }

const ONLY = opt('only') ? opt('only').split(',') : null
const ONLY_VP = opt('vps') ? opt('vps').split(',').map((v) => v.split('x').map(Number)) : null
const matrix = []
for (const path of TIER1) for (const vp of (QUICK ? [[320, 568], [390, 844], [1280, 720]] : VP_ALL)) matrix.push({ path, vp, role: path === '/login' ? null : 'ADMIN', tier: 1 })
if (!QUICK) for (const path of TIER2) for (const vp of VP_T2) matrix.push({ path, vp, role: 'ADMIN', tier: 2 })
// (There is no moderator role any more — USER | ADMIN only — so the old moderator-role scenario is gone.)

if (ONLY || ONLY_VP) { const keep = matrix.filter((m) => (!ONLY || ONLY.includes(m.path)) && (!ONLY_VP || ONLY_VP.some(([w, h]) => m.vp[0] === w && m.vp[1] === h))); matrix.length = 0; matrix.push(...keep) }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const tokenFor = (role) => `${b64({ alg: 'none' })}.${b64({ sub: 'visual-test', username: 'admin.test', role, exp: 4102444800 })}.sig`
const slug = (p) => (p === '/' ? 'home' : p.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_')).slice(0, 60)

function buildApp() {
  const dist = mkdtempSync(join(tmpdir(), 'nibras-admin-visual-dist-'))
  const r = spawnSync(join(ROOT, 'node_modules/.bin/vite'), ['build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) throw new Error('vite build failed:\n' + r.stderr)
  return dist
}

async function startPreview(dist) {
  const proc = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--outDir', dist, '--port', String(APP_PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, env: { ...process.env, VITE_PROXY_TARGET: `http://127.0.0.1:${MOCK_PORT}` }, stdio: ['ignore', 'pipe', 'pipe'] })
  for (let i = 0; i < 100; i++) { try { if ((await fetch(ORIGIN + '/')).ok) return proc } catch { /* not yet */ } await sleep(100) }
  proc.kill('SIGKILL'); throw new Error('vite preview did not start')
}

async function settle(page, inflight) {
  const t0 = Date.now()
  let busy = true
  while (Date.now() - t0 < 6000) {
    busy = await page.eval(`!!document.querySelector('.loading, .empty.loading')`).catch(() => true)
    if (inflight.size === 0 && !busy) break
    await sleep(100)
  }
  if (Date.now() - t0 >= 6000) log('  settle timeout; busy=' + busy + ' inflight=' + JSON.stringify([...inflight.values()].slice(0, 5)))
  await page.eval('Promise.race([document.fonts.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 3000))])').catch(() => null)
  // Quiet period so late async UI (health chips, audit ticker) lands inside the layout-shift measurement.
  await sleep(1200)
}

async function shot(page, file) {
  const { cssContentSize } = await page.send('Page.getLayoutMetrics')
  const height = Math.min(Math.ceil(cssContentSize.height), 16000)
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(cssContentSize.width), height, scale: 1 } })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, Buffer.from(data, 'base64'))
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const mock = await startMockServer(MOCK_PORT)
  const dist = buildApp()
  const preview = await startPreview(dist)
  const { browser, close } = await launchChrome(CDP_PORT)
  const results = []
  try {
    const page = await browser.newPage()
    await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Network.enable'); await page.send('Log.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE })
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }] })
    // Freeze time-dependent UI (impersonation countdowns, relative times) — the mock data uses fixed timestamps.
    const problems = []
    const inflight = new Map()
    // Only the app's own API calls gate "settled" (third-party font CDNs can keep a request open for prefetch).
    page.on('Network.requestWillBeSent', (p) => { if (p.request.url.startsWith(ORIGIN + '/api/') && !/audit\/stream/.test(p.request.url)) inflight.set(p.requestId, p.request.url) })
    page.on('Network.loadingFinished', (p) => inflight.delete(p.requestId))
    page.on('Network.loadingFailed', (p) => { const u = inflight.get(p.requestId); inflight.delete(p.requestId); if (u && !p.canceled && u.startsWith(ORIGIN)) problems.push(`requestfailed ${p.errorText} ${u}`) })
    page.on('Network.responseReceived', (p) => { if (p.response.status >= 400 && p.response.url.startsWith(ORIGIN)) problems.push(`${p.response.status} ${p.response.url}`) })
    page.on('Runtime.exceptionThrown', (p) => problems.push('pageerror: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n')[0]))
    page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') problems.push('console: ' + p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)) })
    let currentRole
    const setRole = async (role) => {
      if (role === currentRole) return
      await page.send('Page.navigate', { url: ORIGIN + '/login' }); await sleep(300)
      await page.eval(role ? `localStorage.setItem('ikh.access', ${JSON.stringify(tokenFor(role))}); true` : `localStorage.clear(); true`)
      currentRole = role
    }
    for (const t of matrix) {
      log('→', t.path, t.vp.join('x'), t.role)
      let done = false
      for (let attempt = 1; attempt <= 2 && !done; attempt++) {
        try {
          await (async () => {
            await setRole(t.role)
            const [w, h] = t.vp
            await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 })
            await page.send('Emulation.setTouchEmulationEnabled', { enabled: w < 768 })
            // Leave the page first: re-navigating to the same URL makes Chrome restore the previous scroll offset (left
            // over from the focus walk), which shows up as a bogus layout shift. Every load must start like a fresh visit.
            await page.send('Page.navigate', { url: 'about:blank' }); await sleep(50)
            inflight.clear()
            problems.length = 0
            const loaded = new Promise((r) => { const off = page.on('Page.loadEventFired', () => { off(); r() }) })
            await page.send('Page.navigate', { url: ORIGIN + t.path })
            await Promise.race([loaded, sleep(8000)])
            await settle(page, inflight)
            log('  settled')
            const diag = await page.eval(`(${collect.toString()})()`)
            log('  collected')
            const hits = await page.eval(`(${hitTests.toString()})()`)
            const rec = { ...t, vp: `${w}x${h}`, diag, hits, problems: [...new Set(problems)] }
            // Keyboard focus walk on the desktop pass of Tier-1 pages (focus visible, never under the sticky bar).
            if (t.tier === 1 && w === 1280) {
              const focus = []
              for (let i = 0; i < 30; i++) {
                await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
                await sleep(30)
                const f = await page.eval(`(${focusCheck.toString()})()`)
                if (f && (f.obscuredBy || !f.ring)) focus.push(f)
              }
              rec.focusIssues = focus
            }
            if (SHOTS) await shot(page, join(OUT, slug(t.path), `${w}x${h}.png`))
            results.push(rec)
            process.stdout.write(`${rec.problems.length || rec.diag.hScroll ? '!' : '.'}`)
                })()
          done = true
        } catch (e) {
          log('  attempt', attempt, 'failed:', e.message)
          currentRole = undefined // force a clean re-login on the retry
          if (attempt === 2) { results.push({ ...t, vp: `${t.vp[0]}x${t.vp[1]}`, diag: { hScroll: false, offscreen: [], undefinedVars: [], cls: 0, shifts: [], lowContrastCount: 0, smallTargetCount: 0, nameless: [], unlabeled: [], arabicLetterSpacingCount: 0, arabicUnisolatedCount: 0, yellowCount: 0 }, hits: [], problems: ['harness: load failed twice — ' + e.message] }); process.stdout.write('x') }
        }
      }
    }

    // State snapshots: mobile drawer open, a dialog open, forced colours, text-spacing override, 200 % zoom equivalent.
    const states = []
    const goto = async (path, [w, h]) => {
      await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 })
      await page.send('Page.navigate', { url: 'about:blank' }); await sleep(50)
      const loaded = new Promise((r) => { const off = page.on('Page.loadEventFired', () => { off(); r() }) })
      await page.send('Page.navigate', { url: ORIGIN + path }); await Promise.race([loaded, sleep(8000)]); await settle(page, inflight)
    }
    await setRole('ADMIN')
    // drawer
    await goto('/', [390, 844])
    await page.eval(`document.querySelector('.hamburger')?.click(); true`); await sleep(400)
    // With the drawer open the page behind is meant to be covered; the drawer's own links must be reachable.
    states.push({ state: 'drawer-open 390x844', hits: await page.eval(`(${hitTests.toString()})('.sidebar')`), diag: await page.eval(`(${collect.toString()})()`) })
    if (SHOTS) await shot(page, join(OUT, 'states', 'drawer-open-390x844.png'))
    // dialog on the media case page (Approve/Reject open the decision modal)
    for (const vp of [[320, 568], [1280, 720]]) {
      await goto(`/moderation/media-review/${ID}`, vp)
      const opened = await page.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(Approve|Reject|Run scan again)/i.test(x.innerText.trim())); if (!b) return false; b.click(); return true })()`)
      await sleep(400)
      const modal = await page.eval(`(() => { const m = document.querySelector('.modal'); if (!m) return null; const r = m.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 20); return { top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight, onTop: !!hit && m.contains(hit) } })()`)
      states.push({ state: `dialog ${vp.join('x')}`, opened, modal, diag: await page.eval(`(${collect.toString()})()`) })
      if (SHOTS) await shot(page, join(OUT, 'states', `dialog-${vp.join('x')}.png`))
      await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`)
    }
    // forced colours + dark preference (admin is light-only: nothing should half-switch)
    for (const [name, features] of [['forced-colors', [{ name: 'forced-colors', value: 'active' }]], ['prefers-dark', [{ name: 'prefers-color-scheme', value: 'dark' }]]]) {
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...features] })
      await goto('/moderation/media-review', [1280, 720])
      states.push({ state: name, diag: await page.eval(`(${collect.toString()})()`) })
      if (SHOTS) await shot(page, join(OUT, 'states', `${name}-1280x720.png`))
    }
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }] })
    // WCAG 1.4.12 text-spacing override on Tier-1 pages at a phone width
    for (const path of TIER1.filter((p) => p !== '/login')) {
      await goto(path, [390, 844])
      await page.eval(`(() => { const s = document.createElement('style'); s.textContent = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }'; document.head.appendChild(s); return true })()`)
      await sleep(200)
      const d = await page.eval(`(${collect.toString()})()`)
      states.push({ state: `text-spacing ${path}`, hScroll: d.hScroll, clipped: d.clipped, offscreen: d.offscreen.slice(0, 5) })
    }
    globalThis.__states = states
    await page.close()
  } finally {
    await close()
    preview.kill('SIGTERM')
    await mock.close()
    rmSync(dist, { recursive: true, force: true })
  }
  const summary = summarise(results)
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ label: LABEL, at: new Date().toISOString(), unmatchedApi: [...mock.unmatched].sort(), summary, results, states: globalThis.__states }, null, 1))
  console.log('\n' + JSON.stringify(summary, null, 1))
  if (flag('assert')) process.exit(assertRegressions(results) ? 0 : 1)
}

function summarise(results) {
  const s = { loads: results.length, hScroll: 0, pagesWithProblems: 0, undefinedVars: new Set(), maxCls: 0, lowContrast: 0, smallTargets: 0, nameless: 0, unlabeled: 0, arabicLetterSpacing: 0, arabicUnisolated: 0, covered: 0, focus: 0, yellow: 0 }
  for (const r of results) {
    if (r.diag.hScroll) s.hScroll++
    if (r.problems.length) s.pagesWithProblems++
    r.diag.undefinedVars.forEach((v) => s.undefinedVars.add(v))
    s.maxCls = Math.max(s.maxCls, r.diag.cls)
    s.lowContrast += r.diag.lowContrastCount
    s.smallTargets += r.diag.smallTargetCount
    s.nameless += r.diag.nameless.length
    s.unlabeled += r.diag.unlabeled.length
    s.arabicLetterSpacing += r.diag.arabicLetterSpacingCount
    s.arabicUnisolated += r.diag.arabicUnisolatedCount
    s.covered += r.hits.length
    s.focus += (r.focusIssues || []).length
    s.yellow += r.diag.yellowCount || 0
  }
  s.undefinedVars = [...s.undefinedVars]
  return s
}

/** The regression gate: the S0/S1 classes found in this audit must stay at zero. */
function assertRegressions(results) {
  const fails = [], warns = []
  for (const r of results) {
    const where = `${r.path} @ ${r.vp}`
    if (r.diag.hScroll) fails.push(`horizontal scroll ${r.diag.scrollWidth}>${r.diag.clientWidth}: ${where} ${JSON.stringify(r.diag.offscreen.slice(0, 2))}`)
    if (r.problems.length) fails.push(`console/network: ${where}: ${r.problems.slice(0, 3).join(' | ')}`)
    if (r.diag.undefinedVars.length) fails.push(`undefined CSS variables ${r.diag.undefinedVars.join(',')}: ${where}`)
    // Spec target (CLS ≤ 0.1) is for key pages: enforced on Tier 1, reported for Tier 2.
    if (r.diag.cls > 0.1) (r.tier === 1 ? fails : warns).push(`layout shift ${r.diag.cls}: ${where}`)
    if (r.hits.length) fails.push(`covered controls: ${where}: ${JSON.stringify(r.hits.slice(0, 2))}`)
    if (r.diag.arabicLetterSpacingCount) fails.push(`letter-spacing on Arabic-script text: ${where}: ${JSON.stringify(r.diag.arabicLetterSpacing.slice(0, 2))}`)
    if (r.diag.arabicUnisolatedCount) fails.push(`Arabic-script text without direction isolation: ${where}: ${JSON.stringify(r.diag.arabicUnisolated.slice(0, 2))}`)
    if ((r.focusIssues || []).some((f) => f.obscuredBy)) fails.push(`focus hidden under a sticky bar: ${where}`)
    if (r.diag.yellowCount) fails.push(`yellow/amber colour (brand rule): ${where}: ${JSON.stringify(r.diag.yellow.slice(0, 2))}`)
    if (r.diag.unlabeled.length) fails.push(`form controls without an accessible name: ${where}: ${r.diag.unlabeled.slice(0, 3).join(', ')}`)
    if (r.diag.nameless.length) fails.push(`controls without an accessible name: ${where}: ${r.diag.nameless.slice(0, 3).join(', ')}`)
  }
  for (const s of globalThis.__states || []) {
    if (s.modal && (!s.modal.onTop || s.modal.left < 0 || s.modal.right > s.modal.vw || s.modal.top < 0)) fails.push(`dialog not on top / off-screen: ${s.state} ${JSON.stringify(s.modal)}`)
    if (s.hits && s.hits.length) fails.push(`covered controls in ${s.state}: ${JSON.stringify(s.hits.slice(0, 2))}`)
    if (s.diag && s.diag.hScroll) fails.push(`horizontal scroll in ${s.state}`)
    if (s.state && s.state.startsWith('text-spacing') && s.hScroll) fails.push(`horizontal scroll with the WCAG text-spacing override: ${s.state}`)
  }
  if (warns.length) console.log(`\nWARNINGS (${warns.length}, Tier 2):\n- ` + warns.join('\n- '))
  if (fails.length) { console.log(`\nREGRESSIONS (${fails.length}):\n- ` + fails.slice(0, 60).join('\n- ')); return false }
  console.log('\nNo regressions.')
  return true
}

main().catch((e) => { console.error(e); process.exit(2) })
