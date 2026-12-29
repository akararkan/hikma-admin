#!/usr/bin/env node
// Browser run of the text-moderation reviewer pages against tests/textmod/mock-backend.mjs (no real backend, no real text).
//   node tests/textmod/browser-run.mjs [shotsDir]
// Builds the app to a throw-away folder, serves it with `vite preview` on 5197 (proxy to the mock on 5198), drives headless Chrome on 9322.
// Writes screenshots to shotsDir and prints PASS / FAIL lines. Stops only what it started.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, sleep } from '../visual/cdp.mjs'
import { startTextModMock, ME } from './mock-backend.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SHOTS = process.argv[2] || join(tmpdir(), 'textmod-admin-shots')
mkdirSync(SHOTS, { recursive: true })
const APP = 5197, MOCK = 5198, CHROME = 9322
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const tokenFor = (role) => `${b64({ alg: 'none' })}.${b64({ uid: ME, sub: ME, username: 'reviewer.test', role, exp: 4102444800 })}.sig`

const results = []
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`) }

const mock = await startTextModMock(MOCK)
const dist = mkdtempSync(join(tmpdir(), 'nibras-admin-textmod-'))
const b = spawnSync(join(ROOT, 'node_modules/.bin/vite'), ['build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT })
if (b.status !== 0) { console.error(String(b.stderr)); await mock.close(); process.exit(2) }
const prev = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--outDir', dist, '--port', String(APP), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, env: { ...process.env, VITE_PROXY_TARGET: `http://127.0.0.1:${MOCK}` }, stdio: 'ignore' })
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${APP}/`)).ok) break } catch { /* wait */ } await sleep(100) }
const ctl = (body) => fetch(`http://127.0.0.1:${MOCK}/__mock`, { method: 'POST', body: JSON.stringify(body) })
const { browser, close } = await launchChrome(CHROME)
const consoleErrors = []
try {
  const page = await browser.newPage()
  await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Log.enable')
  page.on('Runtime.exceptionThrown', (p) => consoleErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text))
  page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push(p.args?.map((a) => a.value || a.description).join(' ')) })
  page.on('Log.entryAdded', (p) => { if (p.entry.level === 'error' && !/favicon|404|409|403|500/.test(p.entry.text + (p.entry.url || ''))) consoleErrors.push(p.entry.text) })
  // test-only: the 60 s auto-hide timer runs in 300 ms so the run can see it
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 60000 ? 300 : ms, ...a)' })
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const size = (w, h) => page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 })
  await size(1280, 900)
  const url = (p) => `http://127.0.0.1:${APP}${p}`
  const go = async (p, wait = 1200) => { await page.send('Page.navigate', { url: url(p) }); await sleep(wait) }
  const login = async (role) => { await page.send('Page.navigate', { url: url('/login') }); await sleep(400); await page.eval(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('ikh.access', ${JSON.stringify(tokenFor(role))}); true`) }
  const shot = async (name, full = true) => {
    const { cssContentSize } = await page.send('Page.getLayoutMetrics')
    const clip = full ? { x: 0, y: 0, width: Math.ceil(cssContentSize.width), height: Math.min(Math.ceil(cssContentSize.height), 6000), scale: 1 } : undefined
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(clip ? { clip } : {}) })
    writeFileSync(join(SHOTS, name + '.png'), Buffer.from(data, 'base64'))
  }
  const body = () => page.eval(`document.body.innerText`)
  const text = () => page.eval(`document.querySelector('.content')?.innerText || document.body.innerText`)
  const q = (sel) => page.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
  // click the first element matching a selector whose text contains `label`
  const click = (label, sel = 'button', nth = 0) => page.eval(`(() => { const xs = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.innerText.trim().includes(${JSON.stringify(label)}) && !e.disabled); const e = xs[${nth}]; if (!e) return false; e.click(); return true })()`)
  const setVal = (sel, value, nth = 0) => page.eval(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${nth}]; if (!e) return false; const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
  const check1 = (name, cond, extra) => check(name, !!cond, extra)

  // ───────── 1. a USER: refused, nothing requested ─────────
  await ctl({ reset: true })
  await login('USER'); await go('/moderation/text')
  check1('USER sees a refusal on the page', /Only administrators/.test(await text()))
  const seenUser = await (await fetch(`http://127.0.0.1:${MOCK}/__mock/seen`)).json()
  check1('USER: no text-moderation request was sent', seenUser.length === 0, JSON.stringify(seenUser))
  await shot('01-user-refused', false)

  // ───────── 2. ADMIN with every ability: queue ─────────
  await ctl({ reset: true })
  await login('ADMIN'); await go('/moderation/text')
  check1('redirects to the first tab (queue)', (await page.eval('location.pathname')) === '/moderation/text/queue')
  const tabs = await page.eval(`[...document.querySelectorAll('.tabs button')].map((b) => b.innerText)`)
  check1('all six tabs are shown to a lead who is also a reviewer', tabs.join('|') === 'Review queue|Appeals|Word list|Settings|Numbers|Status', tabs.join('|'))
  check1('nav entry exists', await page.eval(`!!document.querySelector('a[href="/moderation/text"]')`))
  check1('queue cards start BLURRED', (await q('.nb-tm-text[data-blurred="true"]')) >= 5 && (await q('.nb-tm-text[data-blurred="false"]')) === 0)
  check1('the counter starts at 0', /Resolved in this session: 0/.test(await text()))
  check1('priority 1 card has no preview and no Reveal', /Child-safety item: no preview/.test(await text()))
  await shot('02-queue-blurred')
  check1('Reveal shows ONE card', (await click('Reveal text')) && (await q('.nb-tm-text[data-blurred="false"]')) === 1)
  await sleep(700)
  check1('a revealed text hides again by itself after the timeout', (await q('.nb-tm-text[data-blurred="false"]')) === 0)
  await click('Reveal text'); await shot('03-queue-revealed-tmp', false)
  await shot('03-queue-revealed')
  // Escalate asks first
  check1('Escalate opens a confirm', (await click('Escalate', 'button', 0)) && /Escalate this item\?/.test(await body()) && (await q('.modal')) === 1)
  await shot('04-escalate-confirm', false)
  await click('Cancel'); await sleep(500)
  check1('cancelling the confirm resolves nothing', /Resolved in this session: 0/.test(await text()))
  // language filter
  await setVal('.filters select', 'ar'); await sleep(900)
  const arOnly = await page.eval(`[...document.querySelectorAll('.nb-tm-itemhead')].every((h) => /Language guess: ar/.test(h.innerText))`)
  check1('language filter shows only that language', arOnly)
  await setVal('.filters select', ''); await sleep(900)
  // resolve 19: no break yet; 20th: break
  const resolveOne = async (label = 'Uphold') => { for (let t = 0; t < 30; t++) { if (await click(label, '.nb-tm-item button')) return true; if (await click('Show more')) await sleep(400); else await sleep(150) } return false }
  let ok19 = true
  for (let i = 0; i < 19; i++) { ok19 = ok19 && (await resolveOne(i % 2 ? 'Overturn' : 'Uphold')); await sleep(120) }
  await sleep(500)
  check1('19 resolves: counter says 19, no break banner', ok19 && /Resolved in this session: 19/.test(await text()) && (await q('[data-testid="break-banner"]')) === 0)
  check1('the server received the resolves with a result only (no text)', (await (await fetch(`http://127.0.0.1:${MOCK}/__mock/log`)).json()).filter((l) => /resolve/.test(l.sub)).every((l) => l.keys.join() === 'result'))
  await click('Reveal text'); check1('a card is revealed before the break', (await q('.nb-tm-text[data-blurred="false"]')) === 1)
  const revealedText = await page.eval(`document.querySelector('.nb-tm-text[data-blurred="false"]').innerText`)
  await resolveOne('Uphold'); await sleep(600)
  check1('the 20th resolve shows the break reminder', (await q('[data-testid="break-banner"]')) === 1 && /Resolved in this session: 20/.test(await text()))
  check1('while it is up, Reveal is off', await page.eval(`[...document.querySelectorAll('.nb-tm-textbar button')].every((b) => b.disabled)`))
  await shot('05-break-reminder', false)
  check1('when the break reminder comes up, every revealed text hides again and is gone from the page', (await q('.nb-tm-text[data-blurred="false"]')) === 0 && !(await body()).includes(revealedText))
  check1('no real text is in the page while cards are hidden', !/Sample text one|#\d+/.test(await page.eval(`[...document.querySelectorAll('.nb-tm-text[data-blurred="true"]')].map((e) => e.innerText).join(' ')`)))
  await click('I took a break'); await sleep(300)
  check1('after the break the banner is gone and Reveal works again', (await q('[data-testid="break-banner"]')) === 0 && (await click('Reveal text')))
  // storage
  const store = await page.eval(`JSON.stringify({ ls: Object.keys(localStorage), ss: Object.keys(sessionStorage), dump: JSON.stringify(localStorage) + JSON.stringify(sessionStorage) })`)
  const sj = JSON.parse(store)
  check1('storage holds only the sign-in token: nothing from these pages', sj.ls.join() === 'ikh.access' && sj.ss.length === 0 && !/Sample text|نموونە|نموذج|nimûne/.test(sj.dump), store.slice(0, 160))
  // mobile
  await size(390, 800); await go('/moderation/text/queue', 1500)
  check1('mobile: no sideways scroll', await page.eval(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
  await shot('06-queue-mobile', false)
  await size(1280, 900)

  // ───────── 3. appeals ─────────
  await go('/moderation/text/appeals')
  const t3 = await text()
  check1('appeals list shows 3, the one I decided first has a clear reason and disabled buttons', (await q('article.nb-tm-item')) === 3 && /You made the first decision/.test(t3) && (await page.eval(`(() => { const a = [...document.querySelectorAll('article')].find((x) => x.querySelector('[data-testid="same-reviewer"]')); return [...a.querySelectorAll('.nb-tm-actions button')].every((b) => b.disabled) })()`)))
  await shot('07-appeals')
  // the server's own refusal (ap-3): shown in words
  await page.eval(`(() => { const a = [...document.querySelectorAll('article')][2]; [...a.querySelectorAll('.nb-tm-actions button')][0].click() })()`); await sleep(700)
  check1('a refusal by the server is shown clearly on the card', /different reviewer than the first decision/.test(await text()))
  await shot('08-appeal-server-refusal')
  await page.eval(`(() => { const a = [...document.querySelectorAll('article')][0]; [...a.querySelectorAll('.nb-tm-actions button')][0].click() })()`); await sleep(700)
  check1('overturning appeal 1 works and it leaves the list', (await q('article.nb-tm-item')) === 2)

  // ───────── 4. word list ─────────
  await go('/moderation/text/words')
  check1('word list: empty, sensitive warning, no entry shipped', /Word-list entries are sensitive/.test(await text()) && /Nothing is waiting for approval/.test(await text()))
  await shot('09-words-empty')
  await click('+ Add an entry')
  await setVal('[data-testid="allowed-set"] textarea', 'An ordinary line that is fine.\nA line with the placeholder inside it.\nAnother ordinary sentence.')
  await setVal('[data-testid="entry-form"] input', 'placeholder')
  await click('Test against my set'); await sleep(700)
  check1('a collision with the set is refused and names the line', (await q('[data-testid="test-refused"]')) === 1 && /line 2/.test(await text()))
  check1('Save is disabled after a refusal', await page.eval(`[...document.querySelectorAll('[data-testid="entry-form"] button')].find((b) => /Save for approval/.test(b.innerText)).disabled`))
  await shot('10-words-collision')
  await setVal('[data-testid="entry-form"] input', 'qqqzzz')
  check1('editing the term clears the old test result (Save disabled again)', await page.eval(`[...document.querySelectorAll('[data-testid="entry-form"] button')].find((b) => /Save for approval/.test(b.innerText)).disabled`))
  await click('Test against my set'); await sleep(700)
  check1('no collision: test passed', (await q('[data-testid="test-passed"]')) === 1)
  // clear the set after the pass: Save must disable and the result must say it is stale
  await setVal('[data-testid="allowed-set"] textarea', '')
  check1('clearing the set after a passing test disables Save and asks for a new test', (await page.eval(`[...document.querySelectorAll('[data-testid="entry-form"] button')].find((b) => /Save for approval/.test(b.innerText)).disabled`)) && (await q('[data-testid="test-stale"]')) === 1)
  await setVal('[data-testid="allowed-set"] textarea', 'An ordinary line that is fine.\nA line with the placeholder inside it.\nAnother ordinary sentence.')
  check1('putting back a different-hash set is judged by content (same text = valid again)', (await q('[data-testid="test-stale"]')) === 0)
  await setVal('[data-testid="allowed-set"] textarea', 'An ordinary line that is fine.\nA line with the placeholder inside it.\nAnother ordinary sentence!')
  check1('changing one character of the set disables Save', await page.eval(`[...document.querySelectorAll('[data-testid="entry-form"] button')].find((b) => /Save for approval/.test(b.innerText)).disabled`))
  await setVal('[data-testid="allowed-set"] textarea', 'An ordinary line that is fine.\nA line with the placeholder inside it.\nAnother ordinary sentence.')
  await click('Save for approval'); await sleep(900)
  const t4 = await text()
  check1('saved as waiting; I wrote it so Approve is disabled with a reason', /Waiting for approval/.test(t4) && /You wrote this entry/.test(t4) && (await page.eval(`[...document.querySelectorAll('[data-testid="lexicon-table"] button')].find((b) => /^Approve/.test(b.innerText)).disabled`)))
  check1('terms are blurred until Show words, and the real term is not in the page', (await q('.nb-tm-term[data-blurred="true"]')) === 1 && !(await body()).includes('qqqzzz'))
  await shot('11-words-pending')
  await click('Show words'); check1('Show words reveals them', (await q('.nb-tm-term[data-blurred="false"]')) === 1)
  // CSV
  await click('Import a CSV'); await sleep(300)
  await setVal('[data-testid="import-form"] textarea', 'term,lang,category,severity\nabc,en,hate,1,word')
  check1('CSV with a wrong header is refused with a message', /first line must be exactly/.test(await text()))
  await setVal('[data-testid="import-form"] textarea', 'term,lang,category,severity,match\nsample-one-ab,xx,hate,1,word\nq,en,hate,1,word\nabcdef,en,hate,5,word\nabcdef,en,hate,1,regex')
  await sleep(200)
  check1('CSV row errors name rows, not terms', /Row 2/.test(await text()) && /Row 5/.test(await text()) && !/sample-one-ab/.test(await page.eval(`document.querySelector('[data-testid="csv-errors"]').innerText`)))
  await shot('12-words-csv-errors')
  await setVal('[data-testid="import-form"] textarea', 'term,lang,category,severity,match\nqqqone,en,hate,1,word\nqqq two,ar,harassment,2,phrase\nqqqthr,any,profanity,1,prefix')
  await sleep(200)
  check1('good CSV: valid, Send disabled until the test passed', (await q('[data-testid="csv-ok"]')) === 1 && (await page.eval(`[...document.querySelectorAll('[data-testid="import-form"] button')].find((b) => /Send for approval/.test(b.innerText)).disabled`)))
  await click('Test all against my set'); await sleep(700); await click('Send for approval'); await sleep(900)
  await click('Close'); await sleep(300)
  check1('imported entries wait for approval', (await q('[data-testid="lexicon-table"] tbody tr')) === 4)
  check1('the pasted set is not in storage', !/ordinary line/.test(await page.eval(`JSON.stringify(localStorage) + JSON.stringify(sessionStorage)`)))
  await shot('13-words-after-import')

  // ───────── 5. settings ─────────
  await go('/moderation/text/config')
  check1('settings: version shown, modes table, thresholds read-only until the tick', /Version 3/.test(await text()) && (await page.eval(`[...document.querySelectorAll('[data-testid="thresholds-table"] input')].every((i) => i.disabled)`)))
  await shot('14-config')
  await click('Save settings'); await sleep(600)
  check1('saving without the tick sends no thresholds and bumps the version', /Version 4/.test(await text()) && !(await (await fetch(`http://127.0.0.1:${MOCK}/__mock/log`)).json()).filter((l) => l.sub === '/config').some((l) => l.keys.includes('thresholds')))
  await page.eval(`document.querySelector('[data-testid="calibrated"]').click(); true`); await sleep(200)
  check1('ticking the box unlocks the numbers', await page.eval(`[...document.querySelectorAll('[data-testid="thresholds-table"] input')].every((i) => !i.disabled)`))
  await setVal('[data-testid="thresholds-table"] input', '0.95', 4) // public.strong.nudge? (row order identity x3 then public)
  await click('Save settings'); await sleep(500)
  check1('bands that do not rise are refused in plain words before anything is sent', /Bands must rise/.test(await text()))
  await shot('15-config-bad-thresholds')
  await click('Discard changes'); await sleep(600)
  // mode change
  await setVal('[data-testid="modes-table"] select', 'enforce', 0); await setVal('[data-testid="modes-table"] input', '100', 0)
  await click('Save settings'); await sleep(700)
  check1('mode and percent saved (version 5)', /Version 5/.test(await text()))
  await click('Stop everything', 'button.danger'); await sleep(300)
  check1('Stop everything asks you to type STOP, and says 60 seconds', /type[\s\S]*STOP/i.test(await body()) && /within 60 seconds/.test(await page.eval(`document.querySelector('.modal').innerText`)) && (await page.eval(`[...document.querySelectorAll('.modal button')].find((b) => /^Stop everything/.test(b.innerText)).disabled`)))
  await shot('16-stop-everything-confirm', false)
  await setVal('.modal input', 'STOP'); await click('Stop everything', '.modal button'); await sleep(900)
  const t5 = await text()
  check1('after stopping: banner "takes effect within 60 seconds", every place is lexicon_only, a new version is in the history', /takes effect within 60 seconds/.test(t5) && (await page.eval(`[...document.querySelectorAll('[data-testid="modes-table"] select')].every((s) => s.value === 'lexicon_only')`)) && /Stop everything: every place set to lexicon_only/.test(t5))
  await shot('17-config-stopped')

  // ───────── 6. numbers and status ─────────
  await go('/moderation/text/stats', 1500)
  check1('numbers: counts per language and week, no text field', /By language and action/.test(await text()) && (await q('table')) >= 2)
  await shot('18-stats')
  await go('/moderation/text/status', 1500)
  const t6 = await text()
  check1('status: modes, queue ages, overturn warning for the language above 1 in 10 (ar), not for the small sample (ckb)', /Stop and look/.test(t6) && /Arabic/.test(await page.eval(`document.querySelector('[data-testid="overturn-stop"]').innerText`)) && !/Sorani Kurdish[^.]*more than 1 in 10/.test(await page.eval(`document.querySelector('[data-testid="overturn-stop"]').innerText`)) && /too few to judge/.test(t6))
  await shot('19-status')

  // ───────── 7. other accounts ─────────
  await ctl({ abilities: { review: true, lead: false, childSafety: false } }); await go('/moderation/text/words', 1200)
  const tabsR = await page.eval(`[...document.querySelectorAll('.tabs button')].map((b) => b.innerText).join('|')`)
  check1('reviewer only: no Word list / Settings tabs; a typed /words URL falls back to the first tab', tabsR === 'Review queue|Appeals|Numbers|Status' && (await page.eval('location.pathname')) === '/moderation/text/queue', tabsR)
  await shot('20-reviewer-only', false)
  await ctl({ reset: true, abilities: { review: false, lead: false, childSafety: true } }); await go('/moderation/text/queue', 1200)
  check1('child-safety only: queue is priority 1 only, no priority filter', (await page.eval(`[...document.querySelectorAll('article')].every((a) => a.dataset.priority === '1')`)) && (await q('article')) >= 1 && /child-safety items \(priority 1\) only/.test(await text()))
  await shot('21-child-safety-only', false)
  await ctl({ abilities: { review: false, lead: false, childSafety: false } }); await go('/moderation/text', 1200)
  check1('no ability: told plainly, nothing else shown', /not on any text-moderation list/.test(await text()) && (await q('.tabs')) === 0)
  await shot('22-no-ability', false)
  await ctl({ unavailable: true }); await go('/moderation/text', 1200)
  check1('server without the feature (404): "Not available yet"', /Not available yet/.test(await text()))
  await shot('23-not-available', false)
  await ctl({ unavailable: false, down: true }); await go('/moderation/text', 1200)
  check1('server error: message and Try again', /Try again/.test(await text()))
  await ctl({ down: false })
  check1('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} finally { await close(); prev.kill('SIGTERM'); await mock.close(); rmSync(dist, { recursive: true, force: true }) }
console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed. Screenshots: ${SHOTS}`)
process.exit(results.every(Boolean) ? 0 : 1)
