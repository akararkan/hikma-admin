#!/usr/bin/env node
// Investigate one page: node tests/visual/probe.mjs <path> <W>x<H> [--role ADMIN] [--js 'expr'] [--shot file.png]
// Same mock backend + production build + headless Chrome as run.mjs, kept alive for a single evaluation.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, sleep } from './cdp.mjs'
import { startMockServer } from './mock-server.mjs'
import { PRELUDE, collect } from './diagnostics.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const [path = '/', size = '1280x720', ...rest] = process.argv.slice(2)
const opt = (n, d) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : d }
const [W, H] = size.split('x').map(Number)
const role = opt('role', 'ADMIN')
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = `${b64({ alg: 'none' })}.${b64({ sub: 'visual-test', username: 'admin.test', role, exp: 4102444800 })}.sig`

const mock = await startMockServer(5192)
const dist = mkdtempSync(join(tmpdir(), 'nibras-admin-probe-'))
const b = spawnSync(join(ROOT, 'node_modules/.bin/vite'), ['build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT })
if (b.status !== 0) { console.error(String(b.stderr)); process.exit(2) }
const prev = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--outDir', dist, '--port', '5191', '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, env: { ...process.env, VITE_PROXY_TARGET: 'http://127.0.0.1:5192' }, stdio: 'ignore' })
for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:5191/')).ok) break } catch { /* wait */ } await sleep(100) }
const { browser, close } = await launchChrome(9312)
try {
  const page = await browser.newPage()
  await page.send('Page.enable'); await page.send('Runtime.enable')
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE })
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 768 })
  await page.send('Page.navigate', { url: 'http://127.0.0.1:5191/login' }); await sleep(500)
  await page.eval(`localStorage.setItem('ikh.access', ${JSON.stringify(token)}); true`)
  if (rest.includes('--warm')) { await page.send('Page.navigate', { url: 'http://127.0.0.1:5191' + path }); await sleep(2500); await page.send('Page.navigate', { url: 'about:blank' }); await sleep(100) }
  await page.send('Page.navigate', { url: 'http://127.0.0.1:5191' + path })
  const early = opt('early')
  if (early) {
    for (const ms of early.split(',').map(Number)) {
      await sleep(ms)
      console.log(ms, JSON.stringify(await page.eval(`[...document.querySelectorAll('.content > *, .content > * > *')].slice(0, 12).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 30) + '@' + Math.round(e.getBoundingClientRect().top) + '+' + Math.round(e.getBoundingClientRect().height))`).catch((e) => String(e))))
    }
  }
  await sleep(2500)
  const js = opt('js')
  console.log(JSON.stringify(js ? await page.eval(js) : await page.eval(`(${collect.toString()})()`), null, 1))
  const shot = opt('shot')
  if (shot) {
    const { cssContentSize } = await page.send('Page.getLayoutMetrics')
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(cssContentSize.width), height: Math.min(Math.ceil(cssContentSize.height), 12000), scale: 1 } })
    writeFileSync(shot, Buffer.from(data, 'base64'))
  }
} finally { await close(); prev.kill('SIGTERM'); await mock.close(); rmSync(dist, { recursive: true, force: true }) }
