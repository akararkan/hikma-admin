// Minimal Chrome DevTools Protocol client — no dependencies (Node ≥ 22: global WebSocket + fetch).
// Test-only: never imported by the app, so `vite build` never sees it.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Launch headless Chrome with its own throw-away profile on `port`. */
export async function launchChrome(port = 9302) {
  const profile = mkdtempSync(join(tmpdir(), 'nibras-admin-visual-'))
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions',
    '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-features=Translate,MediaRouter',
    '--hide-scrollbars=false', '--lang=en-US', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  let wsUrl = null
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl } catch { await sleep(100) }
  }
  if (!wsUrl) { proc.kill('SIGKILL'); throw new Error('Chrome did not start') }
  const browser = await connect(wsUrl)
  const close = async () => {
    try { await browser.send('Browser.close') } catch { /* already gone */ }
    await sleep(300)
    try { proc.kill('SIGKILL') } catch { /* noop */ }
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* noop */ }
  }
  return { browser, close }
}

/** One browser-level connection; `session(targetId)` gives a page-scoped send/on. */
export async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  const listeners = new Map() // `${sessionId}|${method}` → Set(fn)
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id != null && pending.has(msg.id)) {
      const { res, rej, method } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) rej(new Error(`${method}: ${msg.error.message}`)); else res(msg.result)
      return
    }
    const key = `${msg.sessionId || ''}|${msg.method}`
    for (const fn of listeners.get(key) || []) { try { fn(msg.params) } catch { /* listener bug must not kill the socket */ } }
  }
  // Every call has a deadline: a hung evaluate (e.g. a promise that never settles) must fail the step, not stall the run.
  const send = (method, params = {}, sessionId, timeoutMs = 20000) => new Promise((res, rej) => {
    const mid = ++id
    const timer = setTimeout(() => { pending.delete(mid); rej(new Error(`${method}: timed out after ${timeoutMs} ms`)) }, timeoutMs)
    pending.set(mid, { res: (v) => { clearTimeout(timer); res(v) }, rej: (e) => { clearTimeout(timer); rej(e) }, method })
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
  const on = (method, fn, sessionId = '') => {
    const key = `${sessionId}|${method}`
    if (!listeners.has(key)) listeners.set(key, new Set())
    listeners.get(key).add(fn)
    return () => listeners.get(key).delete(fn)
  }
  return {
    send, on, ws,
    async newPage() {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const page = {
        targetId, sessionId,
        send: (m, p) => send(m, p, sessionId),
        on: (m, fn) => on(m, fn, sessionId),
        close: () => send('Target.closeTarget', { targetId }),
        async eval(expr, timeoutMs = 15000) {
          const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, timeout: timeoutMs - 1000 }, sessionId, timeoutMs)
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
          return r.result.value
        },
      }
      return page
    },
  }
}

export { sleep }
