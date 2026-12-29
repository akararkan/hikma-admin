// Mock of the text-moderation admin endpoints (nibras-backend docs/moderation/DESIGN.md section 6), in memory.
// Test-only: never imported by the app. Every text here is a PLACEHOLDER ("sample text one", "placeholder-one"): no real insult,
// slur or threat is in this repository, and the "word list" is empty at start-up (a reviewer types entries at run time).
// It applies the real rules where the page relies on them: validateThresholds, a different person must approve, a different
// reviewer must read an appeal, the test against the reviewer's set refuses a collision, stop-everything sets every place to lexicon_only.
// Run alone:  node tests/textmod/mock-backend.mjs [port]      Control: POST /__mock {abilities?, down?, unavailable?, reset?}
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { validateThresholds, DEFAULT_THRESHOLDS, SURFACES, MODES } from '../../src/pages/textmod/textmodModel.js'

export const ME = 'aaaaaaaa-0000-4000-8000-000000000001'
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002'
const now = () => new Date().toISOString()
const ago = (min) => new Date(Date.now() - min * 60000).toISOString()

function fresh() {
  const surfaces = Object.fromEntries(SURFACES.map((s) => [s, { mode: 'off', rolloutPercent: 0 }]))
  surfaces.comment = { mode: 'shadow', rolloutPercent: 10 }; surfaces.caption = { mode: 'shadow', rolloutPercent: 10 }
  const langs = ['ckb', 'ar', 'en', 'kmr']
  const texts = {
    ckb: 'ئەمە نموونەیەکی تاقیکردنەوەیە (دەقی نموونە ١)', ar: 'هذا نص تجريبي للعرض فقط (نموذج ٢)', en: 'Sample text one, only here to test the screen.', kmr: 'Ev nivîseke nimûne ye (nimûne 4).',
  }
  const queue = Array.from({ length: 26 }, (_, i) => {
    const priority = i % 9 === 0 ? 1 : i % 3 === 0 ? 3 : 2
    const lang = langs[i % 4]
    return {
      id: `q-${String(i + 1).padStart(3, '0')}`, priority, lang, surface: ['comment', 'caption', 'reply', 'bio'][i % 4], action: ['hold', 'block', 'limit', 'escalate'][priority === 1 ? 3 : priority === 2 ? i % 2 : 2],
      createdAt: ago(600 - i * 17), text: priority === 1 ? null : `${texts[lang]} #${i + 1}`, noPreview: priority === 1,
      signals: { scoreBucket: (i * 3) % 11, category: i % 5 === 0 ? 'harassment' : null, guardVerdict: i % 4 === 0 ? 'unsafe' : i % 4 === 1 ? 'controversial' : null },
    }
  })
  const appeals = [
    { appealId: 'ap-1', decisionId: 'd-1', surface: 'comment', lang: 'en', createdAt: ago(300), originalAction: 'block', note: 'Sample note from the author: this was a quote.', text: 'Sample text two, a quote in a comment.', firstReviewerIsMe: false, status: 'open' },
    { appealId: 'ap-2', decisionId: 'd-2', surface: 'caption', lang: 'ar', createdAt: ago(900), originalAction: 'hold', note: null, text: 'نص تجريبي آخر (نموذج ٣)', firstReviewerIsMe: true, status: 'open' },
    { appealId: 'ap-3', serverRefuses: true, decisionId: 'd-3', surface: 'reply', lang: 'ckb', createdAt: ago(100), originalAction: 'limit', note: null, text: 'دەقێکی نموونە بۆ تێبینی', firstReviewerIsMe: false, status: 'open' },
  ]
  return {
    abilities: { review: true, lead: true, childSafety: true }, down: false, unavailable: false,
    queue, appeals, lexicon: [], nextLex: 1, configVersion: 3, strikeDays: 90, guardAllUncovered: true, guardFrom: 0.5, surfaces,
    thresholds: JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)),
    history: [
      { version: 3, at: ago(2000), by: 'lead.one', summary: 'Rollout for comments set to 10 percent' },
      { version: 2, at: ago(9000), by: 'lead.one', summary: 'Captions to shadow' },
      { version: 1, at: ago(20000), by: 'system', summary: 'Created, everything off' },
    ],
    overturn: [{ lang: 'ckb', appeals: 8, overturned: 3 }, { lang: 'ar', appeals: 40, overturned: 7 }, { lang: 'en', appeals: 120, overturned: 6 }, { lang: 'kmr', appeals: 12, overturned: 1 }],
    log: [], seen: [],
  }
}

export function startTextModMock(port = 5198) {
  let S = fresh()
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)) }
  const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => { try { r(b ? JSON.parse(b) : {}) } catch { r({}) } }) })
  const queueAge = (p) => { const xs = S.queue.filter((q) => q.priority === p); return xs.length ? Math.round((Date.now() - Math.min(...xs.map((q) => +new Date(q.createdAt)))) / 60000) : null }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const path = url.pathname; const m = req.method
    if (path === '/__mock') { const b = await readBody(req); if (b.reset) S = fresh(); Object.assign(S, Object.fromEntries(['abilities', 'down', 'unavailable'].filter((k) => k in b).map((k) => [k, b[k]]))); return json(res, 200, { ok: true }) }
    if (path === '/__mock/log') return json(res, 200, S.log)
    if (path === '/__mock/seen') return json(res, 200, S.seen)
    if (path.startsWith('/api/v1/admin/audit/stream')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('event: connected\ndata: {}\n\n'); setTimeout(() => res.end(), 8000).unref(); return }
    if (path === '/api/v1/admin/ops/health') return json(res, 200, { postgres: { status: 'UP' }, redis: { status: 'UP' } })
    const T = '/api/v1/admin/moderation/text'
    if (!path.startsWith(T)) return json(res, 200, {})
    const sub = path.slice(T.length)
    S.seen.push(`${m} ${sub}`)
    const body = ['POST', 'PUT'].includes(m) ? await readBody(req) : {}
    if (m !== 'GET') S.log.push({ m, sub, keys: Object.keys(body || {}) })
    if (S.unavailable) return json(res, 404, { message: 'Not Found' })
    const A = S.abilities
    const need = (ok) => { if (!ok) { json(res, 403, { message: 'You are not on the list for this.' }); return false } return true }
    if (sub === '/status' && m === 'GET') {
      if (S.down) return json(res, 500, { message: 'Internal error' })
      return json(res, 200, { abilities: A, modes: Object.fromEntries(SURFACES.map((s) => [s, S.surfaces[s].mode])), modelReady: true, guardReady: false, configVersion: S.configVersion,
        queue: { p1: { count: S.queue.filter((q) => q.priority === 1).length, oldestMinutes: queueAge(1) }, p2: { count: S.queue.filter((q) => q.priority === 2).length, oldestMinutes: queueAge(2) }, p3: { count: S.queue.filter((q) => q.priority === 3).length, oldestMinutes: queueAge(3) } },
        appealsOpen: S.appeals.length, appealsOldestMinutes: S.appeals.length ? 900 : null, overturn: S.overturn })
    }
    if (sub === '/queue' && m === 'GET') {
      if (!need(A.review || A.childSafety)) return
      const lang = url.searchParams.get('lang'); const pr = url.searchParams.get('priority'); const cur = url.searchParams.get('cursor')
      const keyOf = (q) => `${q.priority}|${q.createdAt}|${q.id}`
      // the server's order: priority, then age. A keyset cursor (the key of the last item sent) stays right while items are being resolved.
      let xs = S.queue.filter((q) => (!lang || q.lang === lang) && (!pr || String(q.priority) === pr) && (A.review || q.priority === 1)).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))
      if (cur) xs = xs.filter((q) => keyOf(q) > cur)
      const page = xs.slice(0, 8)
      return json(res, 200, { items: page, nextCursor: xs.length > 8 ? keyOf(page[page.length - 1]) : null })
    }
    let mm = sub.match(/^\/queue\/([^/]+)\/resolve$/)
    if (mm && m === 'POST') {
      if (!need(A.review || A.childSafety)) return
      if (!['upheld', 'overturned', 'escalated'].includes(body.result)) return json(res, 400, { message: 'Unknown result' })
      if (typeof body.note === 'string' && [...body.note].length > 500) return json(res, 400, { message: 'The note is too long.' })
      const i = S.queue.findIndex((q) => q.id === mm[1]); if (i < 0) return json(res, 404, { message: 'Not found' })
      S.queue.splice(i, 1); return json(res, 200, { ok: true })
    }
    if (sub === '/appeals' && m === 'GET') { if (!need(A.review)) return; return json(res, 200, { items: S.appeals, nextCursor: null }) }
    mm = sub.match(/^\/appeals\/([^/]+)\/resolve$/)
    if (mm && m === 'POST') {
      if (!need(A.review)) return
      const a = S.appeals.find((x) => x.appealId === mm[1]); if (!a) return json(res, 404, { message: 'Not found' })
      if (a.firstReviewerIsMe || a.serverRefuses) return json(res, 409, { errorCode: 'SAME_REVIEWER', message: 'An appeal must be read by a different reviewer than the first decision.' })
      S.appeals = S.appeals.filter((x) => x !== a); return json(res, 200, { ok: true })
    }
    if (sub === '/lexicon' && m === 'GET') {
      if (!need(A.lead)) return
      const st = url.searchParams.get('state') || 'pending'; return json(res, 200, { items: S.lexicon.filter((e) => e.state === st), nextCursor: null })
    }
    if (sub === '/lexicon' && m === 'POST') {
      if (!need(A.lead)) return
      const id = `lx-${S.nextLex++}`; S.lexicon.push({ id, term: body.term, lang: body.lang, category: body.category, severity: body.severity, match: body.match, state: 'pending', authorId: ME, authoredByMe: true, createdAt: now() })
      return json(res, 201, { id })
    }
    if (sub === '/lexicon/import' && m === 'POST') {
      if (!need(A.lead)) return
      const es = Array.isArray(body.entries) ? body.entries : []
      es.forEach((e) => S.lexicon.push({ id: `lx-${S.nextLex++}`, ...e, state: 'pending', authorId: ME, authoredByMe: true, createdAt: now() }))
      return json(res, 200, { created: es.length })
    }
    if (sub === '/lexicon/test' && m === 'POST') {
      if (!need(A.lead)) return
      const lines = Array.isArray(body.allowed) ? body.allowed : []; const cand = Array.isArray(body.candidates) ? body.candidates : []
      const collisions = []
      cand.forEach((c, ci) => lines.forEach((l, li) => { const t = String(c.term).toLowerCase(); const toks = l.toLowerCase().split(/[^\p{L}\p{N}]+/u); if (c.match === 'prefix' ? toks.some((x) => x.startsWith(t)) : toks.join(' ').includes(t)) collisions.push({ candidate: ci, line: li }) }))
      return json(res, 200, { ok: collisions.length === 0, collisions })
    }
    mm = sub.match(/^\/lexicon\/([^/]+)\/(approve|disable)$/)
    if (mm && m === 'POST') {
      if (!need(A.lead)) return
      const e = S.lexicon.find((x) => x.id === mm[1]); if (!e) return json(res, 404, { message: 'Not found' })
      if (mm[2] === 'approve') { if (e.authorId === ME) return json(res, 403, { message: 'The author may not approve their own entry.' }); e.state = 'active'; e.approverId = ME } else e.state = 'disabled'
      return json(res, 200, { ok: true })
    }
    if (sub === '/config' && m === 'GET') { if (!need(A.lead)) return; return json(res, 200, { configVersion: S.configVersion, updatedAt: ago(2000), updatedBy: 'lead.one', surfaces: S.surfaces, thresholds: S.thresholds, strikeDays: S.strikeDays, guardAllUncovered: S.guardAllUncovered, guardFrom: S.guardFrom, history: S.history }) }
    if (sub === '/config' && m === 'PUT') {
      if (!need(A.lead)) return
      if (body.expectedVersion !== S.configVersion) return json(res, 409, { message: 'The settings changed since you opened them.' })
      for (const s of SURFACES) if (!MODES.includes(body.surfaces?.[s]?.mode)) return json(res, 400, { message: 'Bad mode' })
      if (body.thresholds) { const v = validateThresholds(body.thresholds); if (!v.ok) return json(res, 400, { code: v.code, message: 'Thresholds refused: ' + v.code }); if (body.calibrationReport !== true) return json(res, 400, { message: 'A calibration report is needed.' }); S.thresholds = body.thresholds }
      S.surfaces = body.surfaces; S.strikeDays = body.strikeDays; S.guardAllUncovered = body.guardAllUncovered; S.guardFrom = body.guardFrom
      S.configVersion += 1; S.history.unshift({ version: S.configVersion, at: now(), by: 'you', summary: 'Settings saved' })
      return json(res, 200, { configVersion: S.configVersion })
    }
    if (sub === '/stats' && m === 'GET') {
      const weeks = ['2026-W49', '2026-W50', '2026-W51', '2026-W52']; const rows = []
      weeks.forEach((w, wi) => ['ckb', 'ar', 'en', 'kmr'].forEach((l, li) => ['allow', 'nudge', 'limit', 'hold', 'block'].forEach((a, ai) => rows.push({ week: w, lang: l, action: a, surface: 'comment', count: (wi + 1) * (5 - ai) * (li + 2) * 3 }))))
      return json(res, 200, { rows })
    }
    if (sub === '/stop-everything' && m === 'POST') {
      if (!need(A.lead)) return
      for (const s of SURFACES) S.surfaces[s] = { ...S.surfaces[s], mode: 'lexicon_only' }
      S.configVersion += 1; S.history.unshift({ version: S.configVersion, at: now(), by: 'you', summary: 'Stop everything: every place set to lexicon_only' })
      return json(res, 200, { ok: true, effectiveWithinSeconds: 60 })
    }
    return json(res, 404, { message: 'Not Found' })
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) })))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const p = Number(process.argv[2] || 5198); await startTextModMock(p); console.log(`text-moderation mock on ${p}`) }
