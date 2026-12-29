// Deterministic mock of the backend for visual tests. Synthetic, neutral data only — no real people.
// Shapes follow the backend controllers / DTOs the admin pages read (see src/api/index.js comments).
// Content deliberately mixes English, Arabic, Kurdish Sorani and Kurmanji, very long words/URLs and big numbers,
// because that is where layouts break.
import http from 'node:http'

const U = (n) => `${String(n).padStart(8, '0')}-2222-3333-4444-555555555555`
const now = '2026-12-19T10:00:00Z'
const LONG_URL = 'https://example.org/a/very/long/path/that/never/breaks/because/it/has/no/spaces/' + 'x'.repeat(80)
const NAMES = ['ڕێبوار ئەحمەد', 'Hêvî Şêxo', 'سارا محمد', 'Alexandra Konstantinopoulou-Wellington', 'ئاوات', 'Zana Çiya', 'ليلى', 'test.user.with.a.really.long.handle.name']
const TEXTS = [
  'ئەمە دەقێکی تاقیکردنەوەیە بۆ پشکنینی ڕێکخستنی لاپەڕە — ڕ ڵ ێ ۆ ە ڤ ژ گ پ چ ک ی',
  'هذا نص تجريبي لاختبار اتجاه الكتابة من اليمين إلى اليسار مع رقم ١٢٣ و @handle',
  'Ev nivîsek ceribandinê ye: ç ê î û ş Ç Ê Î Û Ş',
  'Plain English text with a very long unbroken token ' + 'Supercalifragilistic'.repeat(4),
  LONG_URL,
]
const pick = (arr, i) => arr[i % arr.length]
const page = (content, extra = {}) => ({ content, totalElements: content.length * 7, totalPages: 7, number: 0, size: content.length, ...extra })

const users = Array.from({ length: 25 }, (_, i) => ({
  id: U(i + 1), username: pick(['rebwar', 'hevi.sexo', 'sara_m', 'alexandra.konstantinopoulou.wellington', 'awat', 'zana', 'layla', 'x'], i) + i,
  displayName: pick(NAMES, i), role: pick(['USER', 'USER', 'ADMIN', 'USER'], i), status: pick(['ACTIVE', 'LOCKED', 'PENDING_DELETION', 'ACTIVE'], i),
  email: `user${i}@example.org`, emailVerified: i % 2 === 0, createdAt: now, lastLoginAt: now,
}))

const wf = (i) => ({ id: U(100 + i), ownerId: U(i + 1), surface: pick(['POST_MEDIA', 'AVATAR', 'STORY', 'CHAT_MEDIA'], i), kind: pick(['IMAGE', 'VIDEO'], i),
  status: pick(['REVIEW', 'SCAN_FAILED', 'REJECTED', 'PENDING_SCAN'], i), version: 3, modelsAgree: pick([false, true, null], i),
  categories: pick([['SEXUAL'], ['VIOLENCE', 'DANGEROUS'], []], i), appealStatus: pick(['OPEN', 'NONE', 'UPHELD'], i), attempts: i % 4,
  thresholdVersion: 1, reviewer: null, createdAt: now, updatedAt: now, decidedAt: null })

const tag = (id, name, status, extra = {}) => ({ id, canonical_key: name.toLowerCase().replace(/ /g, '_'), loose_key: name.toLowerCase(), display_name: name, kind: 'USER', language: 'ckb', status, merged_into: null, created_at: now, post_count: 12_345_678, ...extra })

const reports = Array.from({ length: 12 }, (_, i) => ({
  groupKey: `g${i}`, targetType: pick(['POST', 'MESSAGE', 'GROUP', 'USER', 'COMMENT'], i), targetRef: U(200 + i), reason: pick(['HARASSMENT', 'SELF_HARM', 'SPAM', 'HATE_SPEECH'], i),
  reporterCount: i + 1, reportCount: i * 3 + 1, firstSeen: '2026-12-18 10:00:00.1', lastSeen: '2026-12-19 12:00:00.1', state: pick(['SUBMITTED', 'TRIAGED', 'ACTIONED', 'DISMISSED'], i),
  reportId: U(300 + i), latestReportId: U(300 + i),
}))

/** [method, RegExp, body|fn(url,match)] — first match wins. */
const ROUTES = [
  ['GET', /^\/api\/v1\/admin\/audit\/stream/, 'SSE'],
  ['GET', /^\/api\/v1\/admin\/analytics\/overview$/, { totalUsers: 1234567, signupsToday: 321, dauToday: 45678, mau30d: 234567, onlineNow: 987, openReports: 54, appealBacklog: 7, publishedResearch: 4321, totalResearch: 5000, questions: 8765, storageBytes: 9.8e12, conversationsByType: { DIRECT: 120000, GROUP: 4500, SAVED: 900 } }],
  ['GET', /^\/api\/v1\/admin\/ops\/health$/, { postgres: { status: 'UP', latencyMs: 3 }, redis: { status: 'UP', latencyMs: 1 }, cassandra: { status: 'UP', latencyMs: 7 }, rabbitmq: { status: 'DOWN', error: 'connection refused' }, elasticsearch: { status: 'DEGRADED', latencyMs: 230 }, 'image-inference': { status: 'UP', latencyMs: 40 } }],
  ['GET', /^\/api\/v1\/admin\/users\/analytics/, { totals: { users: 1234567 }, series: { '2026-12-01': 10, '2026-12-02': 400, '2026-12-03': 9000 } }],
  ['GET', /^\/api\/v1\/admin\/users\/([^/]+)$/, (u, m) => ({ ...users[0], id: m[1], bio: TEXTS[0], phone: '+964 750 123 4567', twoFactorEnabled: true, strikes: 2, sessions: 3 })],
  ['GET', /^\/api\/v1\/admin\/users$/, () => page(users)],
  ['GET', /^\/api\/v1\/admin\/moderation\/review\/metrics/, { inReview: 12, pending: 3, slaBreached: 1 }],
  ['GET', /^\/api\/v1\/admin\/moderation\/review\/([^/]+)$/, (u, m) => ({ caseId: m[1], status: 'IN_REVIEW', entityType: 'POST', entityLabel: 'Post', entityRef: U(400), authorId: U(1), reasonCode: 'MODEL', topLabel: 'toxic', topScore: 0.83, holdDeadline: now, slaBreached: false, review: { status: 'IN_REVIEW' },
    fields: [{ fieldName: 'text', text: TEXTS[1] + '\n' + TEXTS[0], verdict: 'REVIEW', topLabel: 'toxic', topScore: 0.83, blocklistHit: false, scores: { toxic: 0.83, obscene: 0.2, threat: 0.05, insult: 0.4, identity_hate: 0.01, severe_toxic: 0.1 } }],
    thresholds: { toxic: { review: 0.3, reject: 0.8 } }, effective: {}, summary: 'held for review' })],
  ['GET', /^\/api\/v1\/admin\/moderation\/review$/, () => ({ counts: { inReview: 12, pending: 3, slaBreached: 1 }, items: Array.from({ length: 15 }, (_, i) => ({ caseId: U(500 + i), status: 'IN_REVIEW', entityType: pick(['POST', 'COMMENT', 'MEDIA_IMAGE', 'RESEARCH'], i), entityLabel: 'Post', entityRef: U(600 + i), authorId: U(i), authorPriorRejections: i % 3, preview: pick(TEXTS, i), reasonCode: 'MODEL', topLabel: 'toxic', topScore: 0.5 + (i % 5) / 10, holdDeadline: now, slaBreached: i % 4 === 0, blocklistHit: i % 5 === 0, outcome: null })), note: null, warning: null })],
  // ModerationApi.queue → bare array (QueuePage renders rows={data || []}).
  ['GET', /^\/api\/v1\/admin\/moderation\/queue/, () => (Array.from({ length: 20 }, (_, i) => ({ id: U(700 + i), source: pick(['REPORT', 'KEYWORD'], i), state: 'OPEN', targetType: 'POST', targetRef: U(800 + i), outcome: null, preview: pick(TEXTS, i), createdAt: now })))],
  ['GET', /^\/api\/v1\/admin\/moderation\/workflow\/stats/, { windowDays: 30, bySurfaceAndThreshold: [{ surface: 'POST_MEDIA', autoStatus: 'REVIEW', thresholdVersion: 1, flagged: 10, reviewed: 4, overturned: 1, confirmed: 3, overturnRate: 0.25, precisionAmongReviewed: 0.75 }], byCategory: [{ category: 'SEXUAL', autoStatus: 'REVIEW', flagged: 3, reviewed: 0, overturned: 0, confirmed: 0, overturnRate: null, precisionAmongReviewed: null }], byModelVersion: [], appeals: { opened: 2, overturned: 1, upheld: 0, open: 1 }, reviewQueue: { inReview: 4, scanFailed: 1, inFlight: 2, oldestReviewMinutes: 95 }, timeToDecisionSeconds: { p50: 2, p95: 9, n: 40 }, humanTimeToDecisionSeconds: { p50: 600, p95: 4000, n: 4 }, note: 'Measured only over items a person reviewed.' }],
  ['GET', /^\/api\/v1\/admin\/moderation\/workflow\/health/, { mode: 'ENFORCE', grandfatherBefore: '2026-12-01T00:00:00Z', malwareScanner: 'DOWN', outboxBacklog: 3, outboxOldestDueSeconds: 400, scanFailed: 1, inReview: 4 }],
  ['GET', /^\/api\/v1\/admin\/moderation\/safety\/health/, { enabled: true, mode: 'SHADOW', degradedMode: 'HOLD', active: false, service: { up: true }, stats: { calls: 5, failures: 0 } }],
  ['GET', /^\/api\/v1\/admin\/moderation\/safety\/config/, { mode: 'SHADOW', requiredSurfaces: ['AVATAR'], skipSurfaces: [], shadowSampleRate: 0.5, monitoringSampleRate: 0.05, video: { maxFrames: 12 }, fusion: { version: 1 } }],
  ['GET', /^\/api\/v1\/admin\/moderation\/safety\/stats/, { byState: { HELD: 2, APPROVED: 9 }, compared: 5, agreed: 4, disagreed: 1, agreementRate: 0.8, clearedUncertainBySg2: 1, oldestPendingMinutes: 12, latencyMs: { p50: 800, p95: 2000 }, reviewLabels: [{ category: 'SEXUAL', verdict: 'FALSE_POSITIVE', count: 1 }] }],
  ['GET', /^\/api\/v1\/admin\/moderation\/safety$/, () => ({ items: Array.from({ length: 10 }, (_, i) => ({ assetId: U(900 + i), ownerId: U(i), surface: pick(['AVATAR', 'POST_MEDIA'], i), kind: 'IMAGE', state: pick(['HELD', 'APPROVED', 'REVIEW_REQUIRED'], i), mode: 'FULL', enforcing: true, reported: i % 3 === 0, firstModelScore: 0.7, modelsAgree: i % 2 === 0, categories: ['SEXUAL'], fusionVersion: 1, caseId: null, attempts: 1, revision: 2, createdAt: now, scannedAt: now, decidedBy: 'system' })), page: 0, size: 25 })],
  ['GET', /^\/api\/v1\/admin\/moderation\/safety\/([^/]+)$/, (u, m) => ({ assetId: m[1], state: 'HELD', revision: 2, surface: 'AVATAR', kind: 'IMAGE', results: [], fusion: { outcome: 'REVIEW_REQUIRED' } })],
  ['GET', /^\/api\/v1\/admin\/moderation\/([0-9a-f-]{36})$/, (u, m) => ({ ...wf(0), id: m[1], fusion: { ruleFired: 'S2', outcome: 'REVIEW_REQUIRED' }, coverage: { planned: 5, evaluated: 4 }, decisionReason: TEXTS[0], lastError: 'clamd timeout after 30000 ms while scanning a very large file ' + 'z'.repeat(60),
    appeal: { status: 'OPEN', text: TEXTS[1], at: now, appealedDecision: 'REJECTED' },
    scores: [{ model: 'image-scorer', modelVersion: 'v1', policyHash: null, category: 'SEXUAL', score: 0.82, frameMs: null }, { model: 'shieldgemma-2-4b-it', modelVersion: 'rev1', policyHash: 'abc', category: 'VIOLENCE', score: 0.9, frameMs: 4200 }],
    jobs: [{ id: 1, version: 1, kind: 'SCAN', status: 'DONE', attempts: 1, claimedBy: 'w1', claimedAt: now, lastError: null }],
    timeline: [{ id: 1, at: now, actorType: 'SYSTEM', actor: 'system', action: 'AUTO_REVIEW', fromStatus: 'SCANNING', toStatus: 'REVIEW', reason: 'band', modelVersion: 'v1', thresholdVersion: 1, scores: '{"SEXUAL":0.8}', detail: '{"override":false}' },
      { id: 2, at: now, actorType: 'ADMIN', actor: 'admin.test', action: 'MANUAL_APPROVE', fromStatus: 'REJECTED', toStatus: 'APPROVED', reason: TEXTS[2], scores: null, detail: '{"override":true}' }] })],
  ['GET', /^\/api\/v1\/admin\/moderation$/, () => ({ items: Array.from({ length: 25 }, (_, i) => wf(i)), total: 125, page: 0, size: 25 })],
  ['GET', /^\/api\/v1\/admin\/media\/images\/stats/, { mode: 'SHADOW', rolloutPercent: 10, processingVersion: 1, configHash: 'abcdef0123456789abcdef0123456789abcdef0123456789', byStatus: { READY: 5, FAILED: 1 }, bytesByFormat: { 'webp (5 files)': 12345, 'avif (2 files)': 6789 }, aliasedVariants: 2, noGainVariants: 1, legacyVsOptimized: { images: 3, legacyFeedJpegBytes: 1000000, optimizedLargeWebpBytes: 600000, savedPercent: 40.0 } }],
  ['GET', /^\/api\/v1\/admin\/media\/videos\/stats/, { mode: 'ACTIVE', rolloutPercent: 100, processingVersion: 1, configHash: 'x', maxUploadBytes: 31457280, limitEnforced: false, worker: false, byStatus: { READY: 2, REJECTED: 1 }, rejectedByCode: { VIDEO_TOO_LARGE: 1 }, readyVideos: 2, readyOriginalBytes: 20000000, readyMp4RenditionBytes: 12000000, qualityFallbacks: 1, sizeFactorExceeded: 0, noGainRenditions: 1, timeToPlayableSecondsP50: 3.2, timeToPlayableSecondsP95: 5.5 }],
  ['GET', /^\/api\/v1\/admin\/media\/videos\/[^/]+\/captions$/, [{ language: 'ckb', label: 'کوردی (سۆرانی)', sizeBytes: 2048, source: 'OWNER', createdBy: U(1), writtenByOwner: true, updatedAt: now }, { language: 'en', label: 'English', sizeBytes: 1024, source: 'ADMIN', createdBy: U(2), writtenByOwner: false, updatedAt: now }]],
  ['GET', /^\/api\/v1\/media\/videos\/limits/, { enforced: true, maxBytes: 31457280, maxDisplay: '30 MB', maxDurationSeconds: 180, pipelineMode: 'OFF' }],
  ['GET', /^\/api\/v1\/media\/capabilities/, { version: 1, images: { mode: 'SHADOW', uploadApi: 'LEGACY', optimizedForMe: false, maxUploadBytes: 26214400, acceptedMime: ['image/jpeg', 'image/png', 'image/webp'], heicAccepted: false }, videos: { mode: 'OFF', enforced: true, maxUploadBytes: { post: 31457280, chat: 31457280 }, maxDisplay: { post: '30 MB', chat: '30 MB' }, maxDurationSeconds: { post: 300, chat: 300 } }, chat: { flags: { attachments: true, voice: true, staticLocation: true, liveLocation: true, linkPreviews: false }, limits: { voiceMaxSeconds: 900, photosPerSend: 10, photoMaxBytes: 26214400, videoMaxBytes: 31457280, fileMaxBytes: 52428800, audioFileMaxBytes: 52428800, attachmentsPerMessage: 10, captionMaxChars: 1024 } }, moderation: { workflowMode: 'OFF', newUploadsHeldUntilApproved: false } }],
  ['GET', /^\/api\/v1\/admin\/feed\/v2\/metrics/, { windowHours: 24, storiesDelivered: 100, byStoryType: { FRIEND_LIKED: 40, FOLLOWED: 60 }, friendActivityShare: 0.4, impressions: 500, qualifiedImpressions: 300, hideRate: 0.01, socialStoryHideRate: 0.03, activitySharingOptOuts: 2, activitySharingSettingsRows: 10, socialActivityRows: 20, degradedNote: 'x' }],
  ['GET', /^\/api\/v1\/admin\/feed\/v2\/config/, { enabled: true, social: { slotBudget: 0.25, tau: 1.0, sensitiveTopicSlugs: ['a-very-long-topic-slug-without-any-spaces-' + 'q'.repeat(40)] }, ranking: { wLike: 1 }, mix: { followed: 0.4 }, session: {}, reels: { batchSize: 10 }, trending: { windowHours: 24 }, note: 'Set app.feed.*' }],
  ['GET', /^\/api\/v1\/admin\/reels\/test-pools/, [{ reelId: U(1), creatorId: U(2), stage: 2, durationBucket: '15-30', language: 'ckb', topicId: 1, impressions: 100, qualifiedViews: 60, completions: 30, shares: 2, saves: 3, follows: 0, hides: 1, reports: 0, fastSkips: 10, completionLcb: 0.31, shareRate: 0.02, hideRate: 0.01, heldReason: TEXTS[0] }]],
  ['GET', /^\/api\/v1\/admin\/search\/tags\/audit/, [{ id: 5, tag_id: 1, admin_id: U(1), action: 'RESTRICTED', details: '{"from":"ACTIVE","reason":"spam wave"}', created_at: now }]],
  ['GET', /^\/api\/v1\/admin\/search\/tags/, [tag(1, 'ڕێبوار', 'ACTIVE'), tag(2, 'Hawar', 'PENDING_REVIEW', { language: 'kmr' }), tag(3, 'spamtag' + 'x'.repeat(50), 'BANNED', { merged_into: 1 }), tag(4, 'كتاب', 'RESTRICTED', { language: 'ar' }), tag(5, 'Çiyayên Kurdistanê', 'HIDDEN', { language: 'kmr' })]],
  ['GET', /^\/api\/v1\/admin\/search\/aliases/, [{ alias_key: 'rebwar', alias_kind: 'TRANSLITERATION', approved: false, proposed_by: 'SYSTEM', created_at: now, tag_id: 1, display_name: 'ڕێبوار' }, { alias_key: 'رێبوار', alias_kind: 'MISSPELLING', approved: true, proposed_by: 'ADMIN', created_at: now, tag_id: 1, display_name: 'ڕێبوار' }]],
  ['GET', /^\/api\/v1\/admin\/search\/trending/, [{ tag_id: 2, display_name: 'Hawar', language: 'kmr', score: 4.2, posts_recent: 30, authors_recent: 12, state: 'HELD', hold_reason: 'fast growth' }, { tag_id: 1, display_name: 'ڕێبوار', language: 'ALL', score: 0, posts_recent: 0, authors_recent: 0, state: 'PINNED', hold_reason: null }]],
  ['GET', /^\/api\/v1\/admin\/search\/quality/, { searches: 340, zeroResultRate: 0.081, topQueries: [{ query: 'ڕێبوار', searches: 40, users: 22 }, { query: TEXTS[1], searches: 3, users: 3 }], zeroResultQueries: [{ query: 'xyz' + 'w'.repeat(70), language: 'en', searches: 6 }], reformulationRate: 0.12, clickThroughRate: 0.31, abandonmentRate: 0.4, meanClickPosition: 2.4, note: 'Aggregates only.' }],
  ['GET', /^\/api\/v1\/admin\/search\/judgments/, [{ id: 1, query_text: 'گەشت', language: 'ckb', content_type: 'POST', content_id: U(1), grade: 3, judged_by: 'admin.test', synthetic: true, created_at: now }]],
  ['GET', /^\/api\/v1\/admin\/search\/engine-health/, { engine: 'postgres', up: true, documents: 133, trigram: true, detail: 'ok', tags: 52, pendingAliasReview: 1, reindex: { state: 'DONE' } }],
  ['GET', /^\/api\/v1\/admin\/search\/reindex/, { state: 'RUNNING', processed: 800, hasCursor: true, startedAt: now, updatedAt: now, running: true }],
  ['GET', /^\/api\/v1\/admin\/search\/config/, { enabled: true, engine: 'postgres', rankingActiveVersion: 1, index: { reconcileMaxRepairs: 1000 }, limits: { maxQueryLength: 100 }, ranking: { wText: 0.3 }, suggest: { minUsers: 3 }, trending: { minAuthors: 5 }, enrichment: { ocr: false }, tags: { maxPerItem: 30 }, note: 'Set nibras.search.*' }],
  ['GET', /^\/api\/v1\/admin\/search\/sensitive-terms/, { terms: [{ term: 'خۆکوشتن', supportKey: 'self_harm', source: 'ADMIN', createdAt: now }, { term: 'self harm', supportKey: 'self_harm', source: 'CONFIG', createdAt: now }], supportCards: { self_harm: { en: { title: 'You are not alone', body: 'Help is available.', linkUrl: 'tel:000', linkLabel: 'Call' }, ckb: { title: 'تۆ تەنها نیت', body: TEXTS[0], linkUrl: 'tel:000', linkLabel: 'پەیوەندی' } } }, languages: ['en', 'ar', 'ckb', 'kmr'] }],
  ['GET', /^\/api\/v1\/admin\/safety\/reports\/([^/]+)$/, (u, m) => ({ report: { ...reports[1], id: m[1], reporterId: U(9), details: TEXTS[1], createdAt: now, triagedAt: now, triagedBy: 'admin.test', moderatorNote: TEXTS[3], resolution: null }, group: reports.slice(0, 3), evidence: { contentText: TEXTS[0] + '\n' + LONG_URL }, contextEvidence: [{ messageId: U(1), senderId: U(2), text: TEXTS[1], createdAt: now }], linkedStrikes: [] })],
  ['GET', /^\/api\/v1\/admin\/safety\/reports$/, (u) => { const t = u.searchParams.get('targetType'); return t ? reports.filter((r) => r.targetType === t) : reports }],
  ['GET', /^\/api\/v1\/admin\/safety\/analytics/, { openQueue: 3, appealBacklog: 1, byReason: { HARASSMENT: 4, SPAM: 9 } }],
  ['GET', /^\/api\/v1\/admin\/chat\/live-locations\/stats/, { activeSessions: 4, activeUsers: 3, endedLast24h: 17 }],
  ['GET', /^\/api\/v1\/admin\/chat\/search\/reindex/, [{ id: U(1), kind: 'CHAT_SEARCH_REINDEX', status: 'RUNNING', cursor: 'x', processed: 12000, failed: 2, perSecond: 200, startedBy: U(2), error: null, createdAt: now, updatedAt: now, finishedAt: null }]],
  ['GET', /^\/api\/v1\/admin\/chat\/config/, { media: { flags: { attachments: true, voice: true, staticLocation: true, liveLocation: false, linkPreviews: true }, limits: { voiceMaxSeconds: 900 } }, groups: { enabled: true, maxMembers: 256 }, extras: { viewOnce: { windowDays: 14 } }, workerLane: { enabled: true, queue: 'irc.queue.chat.attachment', dlq: 'irc.queue.chat.attachment.dlq', workerId: 'w-1' } }],
  ['GET', /^\/api\/v1\/admin\/chat\/overview/, { conversations: { DIRECT: 120000, GROUP: 4500 }, messagesToday: 98765, activeGroups: 321 }],
  ['GET', /^\/api\/v1\/admin\/privacy\/erasure\/users\//, { userId: U(1), steps: [{ userId: U(1), phase: 'DEACTIVATE', step: 'feed', status: 'DONE', attempts: 1, lastError: null }, { userId: U(1), phase: 'ERASE', step: 'media', status: 'FAILED', attempts: 5, lastError: 'storage timeout ' + 'y'.repeat(60) }] }],
  ['GET', /^\/api\/v1\/admin\/privacy\/erasure/, { counts: { PENDING: 1, RUNNING: 0, RETRY: 2, DONE: 40, FAILED: 1 }, open: Array.from({ length: 6 }, (_, i) => ({ userId: U(i + 1), phase: 'ERASE', steps: 6, done: 4, failed: 1, retrying: 1, pending: 0, running: 0, lastError: 'storage timeout', updatedAt: now })) }],
]

// Endpoints the pages read as bare arrays (anything else falls back to an empty page object).
const ARRAY_PATHS = [/\/knowledge\/(madhhabs|topics)$/, /\/logs\/views$/, /\/content\/blocklist$/, /\/notifications\/(types|announcements)$/, /\/search\/indices$/,
  /\/trending\/overrides$/, /\/moderation\/model\/(versions|training-examples)$/, /\/safety\/strikes$/, /\/sounds$/, /\/breakglass\/cases$/, /\/chat\/legal-holds$/]
const DEFAULT_GET = { content: [], items: [], totalElements: 0, totalPages: 0, total: 0, page: 0, size: 25 }

export function startMockServer(port = 5182) {
  const unmatched = new Set()
  // Realistic, deterministic latency: layout shift only shows up when data arrives after the first paint, as it
  // does in production. The health chips come last on purpose (they load late in the real top bar too).
  const delayFor = (path) => (/ops\/health/.test(path) ? 700 : /audit\/stream/.test(path) ? 900 : 300)
  const server = http.createServer((req, res) => setTimeout(() => handle(req, res), delayFor(req.url)))
  const handle = (req, res) => {
    const url = new URL(req.url, 'http://x')
    const path = url.pathname
    for (const [method, re, body] of ROUTES) {
      if (method !== req.method && !(method === 'GET' && req.method === 'HEAD')) continue
      const m = path.match(re)
      if (!m) continue
      if (body === 'SSE') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
        res.write('event: connected\ndata: {}\n\n')
        res.write(`event: audit\ndata: ${JSON.stringify({ id: 1, username: 'admin.test', operation: 'POST', path: '/api/v1/admin/search/tags/1/status', statusCode: 200, createdAt: now })}\n\n`)
        // End the stream after a while so abandoned connections can never exhaust the browser's 6-per-host pool.
        setTimeout(() => res.end(), 10000).unref()
        return
      }
      const json = typeof body === 'function' ? body(url, m) : body
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(json))
    }
    if (req.method === 'GET') {
      unmatched.add(path)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(ARRAY_PATHS.some((re) => re.test(path)) ? [] : DEFAULT_GET))
    }
    // Mutations are acknowledged but change nothing.
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{}')
  }
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, unmatched, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) })))
}
