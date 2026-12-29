// Complete admin API surface (~250 endpoints) — one namespace per domain.
// Paths and payload shapes follow docs/admin/api/* exactly.
import { api, get, post, put, patch, del, BASE } from './client'

/**
 * Resolve a media link that came back from the server for use in an <audio>/<img> tag.
 * Files we host are stored as media-proxy links, and the server emits them relative
 * (e.g. `/api/v1/media/sounds/audio/…`) whenever no absolute media prefix is configured.
 * A relative link would resolve against the dashboard's own origin, which is wrong as soon
 * as the dashboard talks to the backend cross-origin (VITE_API_BASE). Links that already
 * carry a scheme — CDN links pasted by hand — are returned untouched.
 */
export const mediaUrl = (u) => (!u || /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//') ? u : BASE + u)

/* ================= Auth & step-up ================= */
export const AuthApi = {
  login: (username, password) => post('/api/v1/auth/login', { username, password }, { auth: false, allowStepUp: false }),
  // Leg 2 of a two-factor login. `code` takes the 6-digit authenticator code OR a
  // single-use recovery code — the server tries TOTP first, then recovery.
  loginTwoFactor: (mfaToken, code) => post('/api/v1/auth/login/2fa', { mfaToken, code }, { auth: false, allowStepUp: false }),
  refresh: (refreshToken) => post('/api/v1/auth/refresh', { refreshToken }, { auth: false, allowStepUp: false }),
  logout: () => post('/api/v1/auth/logout', undefined, { allowStepUp: false }),
  logoutAll: () => post('/api/v1/auth/logout-all', undefined, { allowStepUp: false }),
  // arm the step-up window: {password} or {code}
  stepUp: (body) => post('/api/v1/security/step-up', body, { allowStepUp: false }),
}

/* ================= Users & roles (AdminUserController, 32 routes) ================= */
const U = '/api/v1/admin/users'
export const UsersApi = {
  list: (params) => get(U, params), // q, role, status, verified, from, to, page, size
  detail: (id) => get(`${U}/${id}`),
  pii: (id) => get(`${U}/${id}/pii`),
  create: (body) => post(U, body),
  edit: (id, body) => patch(`${U}/${id}`, body),
  passwordReset: (id, body) => post(`${U}/${id}/password/reset`, body || {}),
  twoFaReset: (id, reason) => post(`${U}/${id}/2fa/reset`, { reason }),
  emailVerify: (id) => post(`${U}/${id}/email/verify`),
  changeRole: (id, role, reason) => patch(`${U}/${id}/role`, { role, reason }),
  disable: (id, reason) => post(`${U}/${id}/disable`, { reason }),
  enable: (id) => post(`${U}/${id}/enable`),
  lock: (id, reason) => post(`${U}/${id}/lock`, { reason }),
  unlock: (id) => post(`${U}/${id}/unlock`),
  sessions: (id) => get(`${U}/${id}/sessions`),
  revokeSession: (id, sid) => del(`${U}/${id}/sessions/${sid}`),
  revokeAllSessions: (id) => post(`${U}/${id}/sessions/revoke-all`),
  deletionRequest: (id, reason) => post(`${U}/${id}/deletion/request`, { reason }),
  deletionCancel: (id) => post(`${U}/${id}/deletion/cancel`),
  purgeNow: (id) => post(`${U}/${id}/purge/now`),
  purgeHold: (id, days) => api(`${U}/${id}/purge/hold`, { method: 'POST', params: { days } }),
  loginEvents: (id, params) => get(`${U}/${id}/login-events`, params),
  settingsAudit: (id, params) => get(`${U}/${id}/settings-audit`, params),
  moderation: (id) => get(`${U}/${id}/moderation`),
  data: (id) => get(`${U}/${id}/data`),
  analytics: (window) => get(`${U}/analytics`, { window }),
  issueStrike: (id, body) => post(`${U}/${id}/strikes`, body), // {reportId?, reason}
  bulkCreate: (rows) => post(`${U}/bulk`, { rows }),
  bulkAction: (body) => post(`${U}/bulk-action`, body), // {ids, action, role?, reason?}
  invite: (email, role) => post(`${U}/invite`, { email, role }),
  inviteResend: (inviteId) => post(`${U}/invite/${inviteId}/resend`),
  inviteRevoke: (inviteId) => del(`${U}/invite/${inviteId}`),
  impersonate: (id, reason) => post(`${U}/${id}/impersonate`, { reason }),
  endImpersonation: () => del('/api/v1/admin/impersonation'),
}

/* ================= Content moderation (AdminContentController) ================= */
const C = '/api/v1/admin/content'
export const ContentApi = {
  posts: (params) => get(`${C}/posts`, params), // authorId!, status, cursor, pageSize
  post: (postId) => get(`${C}/posts/${postId}`),
  removePost: (postId, body) => post(`${C}/posts/${postId}/remove`, body || {}),
  restorePost: (postId, body) => post(`${C}/posts/${postId}/restore`, body || {}), // {reason} — every moderation action carries one
  deleteComment: (commentId, body) => del(`${C}/comments/${commentId}`, body || {}),
  deleteStory: (storyId, body) => del(`${C}/stories/${storyId}`, body || {}),
  unpinHighlight: (highlightId, storyId, body) => del(`${C}/highlights/${highlightId}/stories/${storyId}`, body || {}),
  blocklist: () => get(`${C}/blocklist`),
  blocklistAdd: (body) => post(`${C}/blocklist`, body), // {keyword, severity, note}
  blocklistUpdate: (id, body) => patch(`${C}/blocklist/${id}`, body),
  blocklistDelete: (id) => del(`${C}/blocklist/${id}`),
  blocklistTest: (text) => post(`${C}/blocklist/test`, { text }),
}

/* ================= Unified moderation queue + bulk ================= */
const M = '/api/v1/admin/moderation'
export const ModerationApi = {
  queue: (params) => get(`${M}/queue`, params), // source, targetType, page, pageSize
  resolveKeywordHit: (hitId) => post(`${M}/queue/keywords/${hitId}/resolve`),
  bulk: (body) => post(`${M}/bulk`, body), // {action, targets[{type,id}], reason}
}

/* ================= Automated text moderation — review queue (AdminAutoModerationController) =================
   The classifier's queue. Deliberately NOT the reports inbox above: that one asks "was this report
   valid?" about live content; this one asks "is this over the line?" about content nobody but its
   author has seen, so deciding it releases or buries rather than takes down.
   ADMIN only (there are two platform roles: USER | ADMIN). Docs: docs/moderation/api.md §1. */
export const AutoModApi = {
  // status(IN_REVIEW) | entityType | slaBreached | sort(risk|oldest) | page | pageSize
  review: (params) => get(`${M}/review`, params),
  case: (caseId) => get(`${M}/review/${caseId}`),
  decide: (caseId, body) => post(`${M}/review/${caseId}/decide`, body), // {action: APPROVE|REJECT, reason, teachModel} — no step-up
  bulk: (body) => post(`${M}/review/bulk`, body),                       // {action, caseIds[1..100], reason, teachModel} — step-up
  rescore: (caseId) => post(`${M}/review/${caseId}/rescore`),
  metrics: (windowHours) => get(`${M}/review/metrics`, { windowHours }),
}

/* ================= Automated moderation — policy settings (AdminModerationSettingsController) =================
   ADMIN only. */
export const AutoModSettingsApi = {
  settings: () => get(`${M}/settings`),                                  // overrides + resolved `effective` + model health
  thresholds: (entityType) => get(`${M}/settings/thresholds`, { entityType }),
  putThresholds: (body) => put(`${M}/settings/thresholds`, body),        // {entityType?, labels:{label:{low?,high?}}} — step-up
  putHoldDurations: (body) => put(`${M}/settings/hold-durations`, body), // {entityType?, holdMs?, inlineMs?, fallback?, enabled?} — step-up
  dryRun: (body) => post(`${M}/settings/dry-run`, body),                 // {entityType, labels, caseIds?} — replays stored scores, writes nothing
  putRaw: (key, value) => put(`${M}/settings/raw`, { key, value }),      // ADMIN — step-up
  deleteRaw: (key) => del(`${M}/settings/raw/${encodeURIComponent(key)}`), // ADMIN — step-up
  reset: () => post(`${M}/settings/reset`),                              // ADMIN — step-up; drops every override
}

/* ================= Automated moderation — dataset & model registry (AdminModerationModelController) =================
   ADMIN only. */
export const AutoModModelApi = {
  examples: (params) => get(`${M}/model/training-examples`, params),     // source, page, pageSize
  addExample: (body) => post(`${M}/model/training-examples`, body),      // {text, labels, note} — dedup on normalized SHA-256
  addWord: (body) => post(`${M}/model/training-examples/word`, body),    // {word, labels, note} — expanded server-side
  deleteExample: (id) => del(`${M}/model/training-examples/${id}`),
  // CSV bulk import (multipart, step-up): kind=sentences|words; dryRun tests without saving;
  // allowPartial keeps good rows when some rows are bad. Word rows with blocklist=yes also
  // land on the platform blocklist.
  importExamples: (file, { kind, dryRun, allowPartial } = {}) => {
    const fd = new FormData()
    fd.append('file', file)
    if (kind) fd.append('kind', kind)
    if (dryRun != null) fd.append('dryRun', String(dryRun))
    if (allowPartial != null) fd.append('allowPartial', String(allowPartial))
    return api(`${M}/model/training-examples/import`, { method: 'POST', body: fd })
  },
  goldenCases: (params) => get(`${M}/model/golden-cases`, params),
  addGoldenCase: (body) => post(`${M}/model/golden-cases`, body),        // ADMIN
  deleteGoldenCase: (id) => del(`${M}/model/golden-cases/${id}`),        // ADMIN
  versions: (params) => get(`${M}/model/versions`, params),
  retrain: (body) => post(`${M}/model/retrain`, body || {}),             // {baseVersion?, notes} — step-up, 202
  retrainRefresh: () => post(`${M}/model/retrain/refresh`),
  promote: (id, force) => post(`${M}/model/versions/${id}/promote`, { force: !!force }), // step-up; reloads container first
  shadow: (id) => post(`${M}/model/versions/${id}/shadow`),
  rollback: () => post(`${M}/model/rollback`),                           // step-up; re-promotes the newest RETIRED
  scoreProbe: (text) => post(`${M}/model/score-probe`, { text }),        // ADMIN
}

/* ================= Safety & reports (AdminSafetyController) ================= */
const S = '/api/v1/admin/safety'
export const SafetyApi = {
  reports: (params) => get(`${S}/reports`, params), // state, targetType, reason, page, pageSize
  report: (id) => get(`${S}/reports/${id}`),
  triage: (id, body) => post(`${S}/reports/${id}/triage`, body || {}),
  dismiss: (id, body) => post(`${S}/reports/${id}/dismiss`, body || {}),
  action: (id, body) => post(`${S}/reports/${id}/action`, body), // {resolution, note?, issueStrike?, strikeReason?, wholeGroup?}
  appealUphold: (reportId, note) => post(`${S}/appeals/${reportId}/uphold`, { note }),
  appealReverse: (reportId, note) => post(`${S}/appeals/${reportId}/reverse`, { note }),
  issueStrike: (userId, body) => post(`${S}/users/${userId}/strikes`, body), // {reportId?, reason}
  revokeStrike: (strikeId, note) => del(`${S}/strikes/${strikeId}`, { note }),
  strikes: (params) => get(`${S}/strikes`, params), // userId, active, page, size
  userRecord: (userId) => get(`${S}/users/${userId}/record`),
  consent: (userId, params) => get(`${S}/users/${userId}/consent`, params), // scope? | page,size
  blockStats: (params) => get(`${S}/stats/blocks`, params), // days, top
  analytics: (params) => get(`${S}/analytics`, params), // from, to
}

/* ================= Audit log (AuditLogController) ================= */
const AU = '/api/v1/admin/audit'
export const AuditApi = {
  search: (params) => get(AU, params), // userId!, operation, outcome, from, to, pageSize, cursor
  byUser: (userId, params) => get(`${AU}/users/${userId}`, params),
  byResource: (type, id, params) => get(`${AU}/resources/${type}/${id}`, params),
}

/* ================= Research (AdminResearchController) ================= */
const R = '/api/v1/admin/research'
export const ResearchApi = {
  list: (params) => get(R, params), // status, researcherId, ircId, q, page, size
  top: (params) => get(`${R}/top`, params), // by=downloads|citations
  flags: (params) => get(`${R}/flags`, params),
  detail: (id) => get(`${R}/${id}`),
  downloads: (id, limit) => get(`${R}/${id}/downloads`, { limit }),
  unpublish: (id, reason) => post(`${R}/${id}/unpublish`, { reason }),
  retract: (id, reason) => post(`${R}/${id}/retract`, { reason }),
  remove: (id, reason) => del(`${R}/${id}`, { reason }),
  flag: (id, body) => post(`${R}/${id}/flags`, body), // {type, note}
  resolveFlag: (flagId, reason) => post(`${R}/flags/${flagId}/resolve`, { reason }),
}

/* ================= QnA (AdminQnaController) ================= */
const Q = '/api/v1/admin/qna'
export const QnaApi = {
  questions: (params) => get(`${Q}/questions`, params), // status, authorId, q, unanswered, lockedOnly, page, size
  close: (id, reason) => post(`${Q}/questions/${id}/close`, { reason }),
  reopen: (id, reason) => post(`${Q}/questions/${id}/reopen`, { reason }),
  archive: (id, reason) => post(`${Q}/questions/${id}/archive`, { reason }),
  deleteQuestion: (id, reason) => del(`${Q}/questions/${id}`, { reason }),
  deleteAnswer: (answerId, reason) => del(`${Q}/answers/${answerId}`, { reason }),
}

/* ================= Trending overrides + tag maintenance ================= */
const TR = '/api/v1/admin/trending'
export const TrendingApi = {
  overrides: (active) => get(`${TR}/overrides`, { active }),
  createOverride: (body) => post(`${TR}/overrides`, body), // {tag, scope?, type, rank?, expiresAt?, reason?}
  deleteOverride: (id) => del(`${TR}/overrides/${id}`),
  rebuild: () => post(`${TR}/rebuild`),
}
const TG = '/api/v1/admin/tags'
export const TagsApi = {
  backfillPosts: () => post(`${TG}/backfill-posts`),
  hide: (tag, scope) => api(`${TG}/${encodeURIComponent(tag)}/hide`, { method: 'POST', params: { scope } }),
  unhide: (tag, scope) => api(`${TG}/${encodeURIComponent(tag)}/hide`, { method: 'DELETE', params: { scope } }),
  merge: (from, to) => api(`${TG}/merge`, { method: 'POST', params: { from, to } }),
}

/* ================= Knowledge vocabulary ================= */
const K = '/api/v1/admin/knowledge'
export const KnowledgeApi = {
  topics: () => get(`${K}/topics`),
  madhhabs: () => get(`${K}/madhhabs`),
  addTopic: (body) => post(`${K}/topics`, body),
  addMadhhab: (body) => post(`${K}/madhhabs`, body),
  editTopic: (id, body) => patch(`${K}/topics/${id}`, body),
  editMadhhab: (id, body) => patch(`${K}/madhhabs/${id}`, body),
  retireTopic: (id) => post(`${K}/topics/${id}/retire`),
  retireMadhhab: (id) => post(`${K}/madhhabs/${id}/retire`),
  evictCache: () => post(`${K}/cache/evict`),
}

/* ================= Chat metadata (AdminChatController) ================= */
const CH = '/api/v1/admin/chat'
export const ChatApi = {
  conversations: (params) => get(`${CH}/conversations`, params), // type, q, ownerId, includeDeleted, page, size
  overview: () => get(`${CH}/overview`),
  messageRequestStats: (params) => get(`${CH}/message-requests/stats`, params),
}

/* ================= Chat operations (AdminChatOpsController, BF1) =================
   ADMIN only. Mutations take {reason} and are audited server-side.
   Nothing here returns file bytes, message text or coordinates. */
export const ChatOpsApi = {
  liveStats: () => get(`${CH}/live-locations/stats`), // → {activeSessions, activeUsers, endedLast24h}
  stopLiveForUser: (userId, reason) => post(`${CH}/live-locations/users/${userId}/stop`, { reason }), // → {ended}
  stopLiveForConversation: (conversationId, reason) => post(`${CH}/live-locations/conversations/${conversationId}/stop`, { reason }), // → {ended}
  attachment: (id) => get(`${CH}/attachments/${id}`), // → {attachment: AttachmentView, uploaderId, messageId, scanResult, viewOnce, deletedAt}
  takeDown: (id, reason) => post(`${CH}/attachments/${id}/take-down`, { reason }), // → {attachmentId, takenDown}
  groupAudit: (conversationId, params) => get(`${CH}/groups/${conversationId}/audit`, params), // before (id), limit → [AuditRow]
  config: () => get(`${CH}/config`), // ADMIN → {media, groups, extras, workerLane}
  reindexJobs: () => get(`${CH}/search/reindex`), // ADMIN → [Job]
  reindexStart: (perSecond) => api(`${CH}/search/reindex`, { method: 'POST', body: perSecond ? { perSecond } : {} }), // 202 Job; 409 JOB_ALREADY_RUNNING
  reindexControl: (jobId, action, perSecond) => api(`${CH}/search/reindex/${jobId}/${action}`, { method: 'POST', body: perSecond ? { perSecond } : {} }), // pause|resume|cancel|rate → {changed, job}
}

/* ================= Account erasure (AdminErasureController) — ADMIN only, status only ================= */
const ER = '/api/v1/admin/privacy/erasure'
export const ErasureApi = {
  overview: (limit) => get(ER, { limit }), // → {counts:{PENDING,RUNNING,RETRY,DONE,FAILED}, open:[OpenRun]}
  user: (userId) => get(`${ER}/users/${userId}`), // → {userId, steps:[{userId,phase,step,status,attempts,lastError}]}
  retry: (userId, phase, reason) => post(`${ER}/users/${userId}/${phase}/retry`, { reason }), // DEACTIVATE|ERASE
}

/* What the apps are told about upload paths and limits (MediaCapabilitiesController) — the signed-in admin's own view. */
export const CapabilitiesApi = {
  get: () => get('/api/v1/media/capabilities'),
}

/* ================= Legal holds (LegalHoldController) ================= */
const LH = '/api/v1/admin/chat/legal-holds'
export const LegalHoldsApi = {
  list: (params) => get(LH, params), // status, page, size
  open: (conversationId, reason) => post(LH, { conversationId, reason }),
  approve: (id, note) => post(`${LH}/${id}/approve`, note ? { note } : {}),
  reject: (id, note) => post(`${LH}/${id}/reject`, note ? { note } : {}),
  execute: (id) => post(`${LH}/${id}/execute`),
}

/* ================= Sounds (AdminSoundController) =================
   ADMIN at the class level; takedown and hard-delete additionally step up. These are MODERATION actions
   (take down / restore with a reason) — the panel never edits what a user published.
   Sounds are admin-curated only since 2026-08-08 — `create` and `importOfficial` are the only
   ways into the library and both land straight on APPROVED. The legacy `POST /api/v1/sounds`
   upload alias is deprecated and deliberately absent here: the dashboard must not call it. */
const SN = '/api/v1/admin/sounds'
export const SoundsApi = {
  // {title!, audioUrl!, artistName?, coverArtUrl?, durationSeconds?, category=PLATFORM_MUSIC, official=false}
  create: (body) => post(SN, body), // 201 → AdminSoundRow, always status=APPROVED
  // Multipart variant of `create`: the audio bytes themselves (+ optional cover image) instead of a
  // URL. Bytes land in R2 under sounds/; the row stores media-proxy URLs, so the picker streams them
  // with range support. Same result as `create` — 201 → AdminSoundRow, status=APPROVED.
  // meta: {title!, artistName?, durationSeconds?, category?, official?}
  upload: (file, cover, meta = {}) => {
    const fd = new FormData()
    fd.append('file', file)
    if (cover) fd.append('cover', cover)
    for (const k of ['title', 'artistName', 'durationSeconds', 'category', 'official']) {
      const v = meta[k]
      if (v !== undefined && v !== null && v !== '') fd.append(k, String(v))
    }
    return api(SN + '/upload', { method: 'POST', body: fd })
  },
  list: (params) => get(SN, params), // status, uploaderId, cursor, pageSize
  statusCounts: () => get(`${SN}/status-counts`),
  byUploader: (userId, params) => get(`${SN}/uploaders/${userId}`, params),
  detail: (id) => get(`${SN}/${id}`),
  approve: (id) => post(`${SN}/${id}/approve`),
  reject: (id, body) => post(`${SN}/${id}/reject`, body || {}), // {reasonCode, note}
  archive: (id, reason) => post(`${SN}/${id}/archive`, { reason }),
  restore: (id, reason) => post(`${SN}/${id}/restore`, { reason }),
  takedown: (id, body) => post(`${SN}/${id}/takedown`, body || {}), // {reason, muteAdoptingPosts, rightsClaimId}
  hardDelete: (id, reason) => del(`${SN}/${id}`, { reason }),
  setCategory: (id, category) => post(`${SN}/${id}/category`, { category }),
  edit: (id, body) => patch(`${SN}/${id}`, body), // {title?, artistName?, coverArtUrl?}
  importOfficial: (items) => post(`${SN}/import`, { items }),
  trendingExclude: (id, excluded) => post(`${SN}/${id}/trending-exclude`, { excluded }),
  trending: (params) => get(`${SN}/trending`, params), // days, limit
}

/* ================= Media + storage ================= */
const MD = '/api/v1/admin/media'
export const MediaApi = {
  list: (params) => get(MD, params), // status, type, ownerId, from, to, page, size
  detail: (assetId) => get(`${MD}/${assetId}`),
  reprocess: (assetId) => post(`${MD}/${assetId}/reprocess`),
  remove: (assetId, reason) => del(`${MD}/${assetId}`, { reason }),
  purgeRawRun: (dryRun) => api(`${MD}/purge-raw/run`, { method: 'POST', params: { dryRun } }),
  reconcile: (params) => api(`${MD}/reconcile`, { method: 'POST', params }), // prefix, dryRun, maxObjects
  quotas: () => get(`${MD}/quotas`),
  setQuota: (role, body) => put(`${MD}/quotas/${role}`, body), // {dailyUploads?, dailyBytes?, enabled?}
  statusSummary: () => get(`${MD}/status-summary`),
  ops: () => get(`${MD}/ops`),
}
export const StorageApi = {
  usage: (top) => get('/api/v1/admin/storage/usage', { top }),
}

/* ================= Notifications & announcements ================= */
const N = '/api/v1/admin/notifications'
export const NotificationsApi = {
  stats: (params) => get(`${N}/stats`, params), // from, to
  types: () => get(`${N}/types`),
  compose: (body) => post(`${N}/announcements`, body),
  announcements: (params) => get(`${N}/announcements`, params),
  cancelAnnouncement: (id) => del(`${N}/announcements/${id}`),
  digestRun: () => post(`${N}/digest/run`), // takes no params — always runs for the current day
  emailStats: (params) => get(`${N}/email/stats`, params), // from, to, tail
  emailTest: (subject, body) => post(`${N}/email/test`, { subject, body }),
  purgePushToken: (id) => del(`${N}/push-tokens/${id}`),
}

/* ================= Logs (AdminLogsController) ================= */
const L = '/api/v1/admin/logs'
export const LogsApi = {
  explore: (params) => get(`${L}/explore`, params), // q | store,userId,ip,outcome,since,until,text,pageSize
  loginEvents: (params) => get(`${L}/login-events`, params),
  exportCsv: (query) => api(`${L}/export`, { method: 'POST', body: { query }, blob: true }),
  views: () => get(`${L}/views`),
  saveView: (name, query) => post(`${L}/views`, { name, query }),
  deleteView: (id) => del(`${L}/views/${id}`),
  alerts: () => get(`${L}/alerts`),
  createAlert: (body) => post(`${L}/alerts`, body),
  updateAlert: (id, body) => patch(`${L}/alerts/${id}`, body),
  deleteAlert: (id) => del(`${L}/alerts/${id}`),
  firings: (params) => get(`${L}/alerts/firings`, params), // since, ruleId, page, size
  retention: () => get(`${L}/retention`),
  otpStats: (params) => get(`${L}/otp-stats`, params), // windowHours, burstThreshold
}

/* ================= Analytics ================= */
const AN = '/api/v1/admin/analytics'
export const AnalyticsApi = {
  overview: () => get(`${AN}/overview`),
  content: (window) => get(`${AN}/content`, { window }),
  engagement: (window) => get(`${AN}/engagement`, { window }),
  trending: (scope, limit) => get(`${AN}/trending`, { scope, limit }),
  series: (metric, window) => get(`${AN}/series`, { metric, window }),
  funnel: (cohort) => get(`${AN}/funnel`, { cohort }),
  retention: (weeks) => get(`${AN}/retention`, { weeks }),
  rollupRun: (date) => post(`${AN}/rollup/${date}/run`),
  backfill: (from, to) => api(`${AN}/backfill`, { method: 'POST', params: { from, to } }),
  eventsSample: (params) => get(`${AN}/events/sample`, params), // day, type, limit
  alertsConfig: () => get(`${AN}/alerts-config`),
  setAlert: (metric, body) => put(`${AN}/alerts/${metric}`, body), // {zWarn, zAlert, minVolume, enabled}
  anomalies: (params) => get(`${AN}/anomalies`, params),
  exportCsv: (dataset, window) => api(`${AN}/export`, { params: { dataset, window }, blob: true }),
}

/* ================= Feed tuning + PYMK ================= */
const F = '/api/v1/admin/feed'
export const FeedApi = {
  weights: () => get(`${F}/weights`),
  explain: (userId, limit) => get(`${F}/explain/${userId}`, { limit }),
  affinity: (userId, limit) => get(`${F}/affinity/${userId}`, { limit }),
  config: () => get(`${F}/config`),
  patchConfig: (body) => patch(`${F}/config`, body),
  preview: (body) => post(`${F}/preview`, body), // {userId, limit?, overrides?}
}
const SG = '/api/v1/admin/suggestions'
export const SuggestionsApi = {
  knobs: () => get(`${SG}/knobs`),
  explain: (userId) => get(`${SG}/explain/${userId}`),
}

/* ================= Search ops + reindexes ================= */
const SE = '/api/v1/admin/search'
export const SearchApi = {
  indices: () => get(`${SE}/indices`),
  health: () => get(`${SE}/health`),
  topQueries: (params) => get(`${SE}/analytics/top-queries`, params), // scope, days, limit
  zeroResults: (params) => get(`${SE}/analytics/zero-results`, params),
  reindex: (entity, drop) => api(`${SE}/${entity}/reindex`, { method: 'POST', params: { drop } }),
  reindexAll: () => post(`${SE}/reindex-all`),
}
export const REINDEX_ENTITIES = ['research', 'posts', 'questions', 'users', 'answers', 'sounds']

/* ================= Nibras ops added this release: media review, second opinion, pipelines, feed v2 =================
   Paths, roles and payload shapes follow the backend controllers (WorkflowAdminController, SafetyAdminController,
   ImageAdminController, VideoAdminController, FeedAdminController, AdminReelsController, VideoController#limits). */

/* Media moderation workflow — ADMIN only. {id} is the MEDIA ASSET id. */
const MW = '/api/v1/admin/moderation'
export const MediaWorkflowApi = {
  list: (params) => get(MW, params), // status, category, surface, modelsAgree, appeal, olderThanMinutes, page, size → {items,total,page,size}
  detail: (id) => get(`${MW}/${id}`),
  decide: (id, body) => post(`${MW}/${id}/decision`, body), // {action: APPROVE|REJECT|RETRY, reason (>=5 chars), version}
  stats: (days) => get(`${MW}/workflow/stats`, { days }),
  health: () => get(`${MW}/workflow/health`),
  backfill: (limit) => api(`${MW}/workflow/backfill`, { method: 'POST', params: { limit } }),
}

/* Second opinion (ShieldGemma 2 + fusion) — ADMIN only. {assetId} is the media asset id. */
const SO = `${MW}/safety`
export const SecondOpinionApi = {
  list: (params) => get(SO, params), // state, surface, category, modelsAgree, modelVersion, page, size → {items,page,size}
  detail: (assetId) => get(`${SO}/${assetId}`),
  labels: (assetId, body) => post(`${SO}/${assetId}/labels`, body), // {revision, labels:[{category, verdict}]}
  reevaluate: (assetId) => post(`${SO}/${assetId}/reevaluate`),
  reevaluateBatch: (params) => api(`${SO}/reevaluate`, { method: 'POST', params }), // state, limit
  rescan: (assetId) => post(`${SO}/${assetId}/rescan`),
  stats: (days) => get(`${SO}/stats`, { days }),
  health: () => get(`${SO}/health`),
  config: () => get(`${SO}/config`),
}

/* Image + video pipelines — ADMIN only. */
const IMGP = '/api/v1/admin/media/images'
export const ImagePipelineApi = {
  stats: () => get(`${IMGP}/stats`),
  reprocess: (id) => post(`${IMGP}/${id}/reprocess`),
  backfill: (params) => api(`${IMGP}/backfill`, { method: 'POST', params }), // limit, after
  dlqReplay: (max) => api(`${IMGP}/dlq/replay`, { method: 'POST', params: { max } }),
}
const VIDP = '/api/v1/admin/media/videos'
export const VideoPipelineApi = {
  stats: () => get(`${VIDP}/stats`),
  reprocess: (id) => post(`${VIDP}/${id}/reprocess`),
  promote: (id) => post(`${VIDP}/${id}/promote`),
  pauseBackfill: () => post(`${VIDP}/backfill/pause`),
  resumeBackfill: () => post(`${VIDP}/backfill/resume`),
  backfill: (params) => api(`${VIDP}/backfill`, { method: 'POST', params }), // limit, after
  dlqReplay: (max) => api(`${VIDP}/dlq/replay`, { method: 'POST', params: { max } }),
}
/* Caption tracks of ANY video — ADMIN only; every change needs a reason and is audited (VIDEO_CAPTION). */
export const CAPTION_LANGUAGES = [
  { code: 'ckb', label: 'Kurdish (Sorani)' }, { code: 'kmr', label: 'Kurdish (Kurmanji)' },
  { code: 'ar', label: 'Arabic' }, { code: 'en', label: 'English' },
]
export const VideoCaptionAdminApi = {
  list: (videoId) => get(`${VIDP}/${videoId}/captions`), // → [{language,label,sizeBytes,source,createdBy,writtenByOwner,updatedAt}]
  read: (videoId, lang) => api(`${VIDP}/${videoId}/captions/${lang}`, { blob: true }), // → {blob} text/vtt
  // No `replace`/write call: captions are the owner's publication. Admins read and take down only.
  remove: (videoId, lang, reason) => api(`${VIDP}/${videoId}/captions/${lang}`, { method: 'DELETE', params: { reason } }), // → {deleted}
}
/** The per-use-case upload limit clients pre-check against (any signed-in user may read it). */
export const VideoLimitsApi = {
  get: (useCase) => get('/api/v1/media/videos/limits', { useCase }), // → {enforced,maxBytes,maxDisplay,maxDurationSeconds,pipelineMode}
}
export const VIDEO_USE_CASES = ['reel', 'post', 'story', 'chat', 'research']

/* Feed v2 + Reels test pools — ADMIN only. */
const FV2 = '/api/v1/admin/feed/v2'
export const FeedV2Api = {
  config: () => get(`${FV2}/config`),
  metrics: (hours) => get(`${FV2}/metrics`, { hours }),
  backfill: (params) => api(`${FV2}/backfill`, { method: 'POST', params }), // days, limit
}
const RP = '/api/v1/admin/reels/test-pools'
export const ReelPoolsApi = {
  list: (params) => get(RP, params), // stage, held, limit → bare array of PoolRow
  hold: (reelId, reason) => api(`${RP}/${reelId}/hold`, { method: 'POST', params: { reason } }),
  release: (reelId) => post(`${RP}/${reelId}/release`),
}

/* ================= Tags + search engine (TagSearchAdminController, TagPageController) =================
   ADMIN only (class-level). Paths follow the controller code; `alias` is a normalized alias key (may be Arabic script),
   so it is URL-encoded. NOTE: the legacy ES-ops controller (SearchApi above) shares the `/api/v1/admin/search` prefix. */
const TS = '/api/v1/admin/search'
export const TagSearchApi = {
  tags: (params) => get(`${TS}/tags`, params), // status, q, page, size → bare array of {id,canonical_key,loose_key,display_name,kind,language,status,merged_into,created_at,post_count}
  setStatus: (id, status, reason) => post(`${TS}/tags/${id}/status`, { status, reason }), // ACTIVE|PENDING_REVIEW|RESTRICTED|HIDDEN|BANNED
  merge: (fromId, intoId, reason) => post(`${TS}/tags/merge`, { fromId, intoId, reason }), // → {reindexed}
  setDescription: (id, description) => patch(`${TS}/tags/${id}/description`, description), // {en?,ar?,ckb?,kmr?}
  audit: (params) => get(`${TS}/tags/audit`, params), // tagId?, limit
  aliases: (params) => get(`${TS}/aliases`, params), // pending (default true), limit
  proposeAlias: (body) => post(`${TS}/aliases`, body), // {tagId, alias, kind, approve}
  approveAlias: (alias) => post(`${TS}/aliases/${encodeURIComponent(alias)}/approve`),
  rejectAlias: (alias) => del(`${TS}/aliases/${encodeURIComponent(alias)}`),
  trendingHeld: () => get(`${TS}/trending`),
  setTrending: (tagId, language, state) => post(`${TS}/trending/${tagId}`, { language, state }), // PINNED|SUPPRESSED|AUTO|HELD
  refreshTrending: () => post(`${TS}/trending/refresh`),
  quality: (days) => get(`${TS}/quality`, { days }),
  judgments: (limit) => get(`${TS}/judgments`, { limit }),
  judge: (body) => post(`${TS}/judgments`, body), // {query, language, contentType, contentId(UUID), grade 0..3, synthetic}
  reindexStatus: () => get(`${TS}/reindex`),
  reindexStart: (fresh) => api(`${TS}/reindex`, { method: 'POST', params: { fresh } }),
  reindexPause: () => post(`${TS}/reindex/pause`),
  reconcile: (maxRepairs) => api(`${TS}/reconcile`, { method: 'POST', params: { maxRepairs } }), // → {checked,shouldNotExist,stale,missing,repaired,overThreshold}
  reindexOne: (postId) => post(`${TS}/index/${postId}`),
  refreshPeople: () => post(`${TS}/people/refresh`),
  refreshSuggestions: () => post(`${TS}/suggestions/refresh`),
  addSensitive: (term, supportKey) => post(`${TS}/sensitive-terms`, { term, supportKey }),
  removeSensitive: (term) => api(`${TS}/sensitive-terms`, { method: 'DELETE', params: { term } }),
  sensitiveTerms: () => get(`${TS}/sensitive-terms`), // → {terms:[{term,supportKey,source:CONFIG|ADMIN,createdAt}], supportCards:{key:{lang:{title,body,linkUrl,linkLabel}}}, languages}
  saveSupportCard: (key, byLang) => put(`${TS}/support-cards/${encodeURIComponent(key)}`, byLang), // {en|ar|ckb|kmr: {title,body,linkUrl,linkLabel} | null}
  health: () => get(`${TS}/engine-health`), // TagSearchAdminController; legacy /health stays with the ES-ops controller
  config: () => get(`${TS}/config`),
  /** The public tag header (related tags, count). 404 for HIDDEN / BANNED tags. */
  tagPage: (key) => get(`/api/v1/tags/${encodeURIComponent(key)}`),
}

/* ================= Operations (AdminOpsController) ================= */
const O = '/api/v1/admin/ops'
export const OpsApi = {
  health: () => get(`${O}/health`),
  sse: () => get(`${O}/sse`),
  jobs: () => get(`${O}/jobs`),
  jobRuns: (jobKey, params) => get(`${O}/jobs/${jobKey}/runs`, params),
  runJob: (jobKey) => post(`${O}/jobs/${jobKey}/run`),
  pauseJob: (jobKey) => post(`${O}/jobs/${jobKey}/pause`),
  resumeJob: (jobKey) => post(`${O}/jobs/${jobKey}/resume`),
  pausedJobs: () => get(`${O}/jobs/paused`),
  queues: () => get(`${O}/queues`),
  dlq: (params) => get(`${O}/queues/dlq`, params), // status, routingKey, page, size
  dlqRequeue: (id) => post(`${O}/queues/dlq/${id}/requeue`),
  dlqDiscard: (id) => del(`${O}/queues/dlq/${id}`),
  redis: () => get(`${O}/redis`),
  redisFlush: (prefix) => api(`${O}/redis/keys`, { method: 'DELETE', params: { prefix } }),
  config: () => get(`${O}/config`),
  reconciler: () => get(`${O}/config/reconciler`),
  chatBackfill: () => post(`${O}/es/chat-messages/backfill`),
}

/* ================= App release policy (VersionPolicyAdminController, docs/update/BRIEF.md 6.1 + 6.3) ================= */
const V = '/api/v1/admin/app/version-policy'
export const ReleaseApi = {
  /** The PUBLIC policy (no token, 404 {"code":"no_policy"} when none). The server caches it for a minute, so ask the network, not the browser cache. */
  get: (platform) => get('/api/v1/app/version-policy', { platform }, { auth: false, cache: 'no-store' }),
  /** Replace the policy of one platform. 200 = the saved policy, 400 {"code": ...} = parsePolicy refused it, 403 = not a release admin. */
  save: (platform, policy) => put(`${V}/${platform}`, policy),
  /** Who changed what and when, newest first: [{id, platform, changedAt, changedBy, before, after}]. */
  audit: (platform, limit = 50) => get(`${V}/${platform}/audit`, { limit }, { cache: 'no-store' }),
}

/* ================= Break-glass activity (AdminActivityController) ================= */
const A = '/api/v1/admin'
export const ActivityApi = {
  openCase: (targetUserId, body) => post(`${A}/breakglass/${targetUserId}`, body), // {kind, reason, caseRef?}
  approveCase: (caseId) => post(`${A}/breakglass/cases/${caseId}/approve`),
  closeCase: (caseId) => post(`${A}/breakglass/cases/${caseId}/close`),
  cases: (params) => get(`${A}/breakglass/cases`, params),
  activity: (userId, params) => get(`${A}/users/${userId}/activity`, params), // types, from, to, size
  summary: (userId, window) => get(`${A}/users/${userId}/activity/summary`, { window }),
  reelsWatched: (userId, params) => get(`${A}/users/${userId}/reels/watched`, params),
  exportActivity: (userId, params) => api(`${A}/users/${userId}/activity/export`, { params, blob: true }),
  erase: (userId, body) => post(`${A}/users/${userId}/activity/erase`, body || {}), // {type?, reason?}
}

/* ================= Discovery / PYMK oversight ================= */
export const DiscoveryApi = {
  recompute: (userId) => post(`${A}/users/${userId}/suggestions/recompute`),
  suggestions: (userId) => get(`${A}/users/${userId}/suggestions`),
  contactSyncStats: () => get(`${A}/discovery/contact-sync/stats`),
  compliance: (scanLimit) => get(`${A}/discovery/contact-sync/compliance`, { scanLimit }),
  purgeHashes: (userId) => post(`${A}/users/${userId}/contact-hashes/purge`),
  flags: (userId) => get(`${A}/users/${userId}/discovery`),
  rotateQr: (userId) => post(`${A}/users/${userId}/qr/rotate`),
}

/* ================= Text moderation v2 — reviewer tools (nibras-backend docs/moderation/DESIGN.md section 6) =================
   ADMIN plus the server's allow-lists (reviewers, leads, child-safety reviewers). GET status says which of these the caller is on:
   {abilities:{review, lead, childSafety}}, and the pages show only that. A 404 means the server does not have it yet; a 403, the caller
   is not on the list. Nothing here is cached by the browser and no body is kept anywhere: the snapshot text and the word list are
   sensitive, and the reviewer's "must stay allowed" set only ever travels inside POST lexicon/test. Docs: docs/moderation/ADMIN.md. */
const T = '/api/v1/admin/moderation/text'
const NS = { cache: 'no-store' }
export const TextModApi = {
  status: () => get(`${T}/status`, undefined, NS),                               // {abilities, modes, modelReady, queue, overturn, ...}
  queue: (params) => get(`${T}/queue`, params, NS),                              // lang, priority, cursor -> {items, nextCursor}; the server orders and mixes
  resolve: (id, body) => post(`${T}/queue/${encodeURIComponent(id)}/resolve`, body),                 // {result: upheld|overturned|escalated, note?}
  appeals: (params) => get(`${T}/appeals`, params, NS),                          // lang, cursor -> {items, nextCursor}
  resolveAppeal: (id, body) => post(`${T}/appeals/${encodeURIComponent(id)}/resolve`, body),         // {result: upheld|overturned, note?}; 4xx when it is the first reviewer
  lexicon: (params) => get(`${T}/lexicon`, params, NS),                          // state(pending|active|disabled), lang, cursor
  addLexicon: (body) => post(`${T}/lexicon`, body),                              // {term, lang, category, severity, match, replacesId?}; stays pending until another person approves
  approveLexicon: (id) => post(`${T}/lexicon/${encodeURIComponent(id)}/approve`),
  disableLexicon: (id) => post(`${T}/lexicon/${encodeURIComponent(id)}/disable`),
  importLexicon: (body) => post(`${T}/lexicon/import`, body),                    // {entries:[{term,lang,category,severity,match}]} parsed on this computer from the CSV
  testLexicon: (body) => post(`${T}/lexicon/test`, body),                        // {candidates:[...], allowed:[lines]} -> {ok, collisions:[{candidate, line}]}; the set is never stored
  config: () => get(`${T}/config`, undefined, NS),                               // {configVersion, surfaces, thresholds, strikeDays, guardAllUncovered, guardFrom, history?}
  putConfig: (body) => put(`${T}/config`, body),                                 // {expectedVersion, surfaces, strikeDays, guardAllUncovered, guardFrom, thresholds?, calibrationReport?}
  stats: (params) => get(`${T}/stats`, params, NS),                              // {rows:[{week, lang, action, surface?, count}]}: counts only
  stopEverything: (body) => post(`${T}/stop-everything`, body || {}),            // every surface to lexicon_only, effective within 60 seconds
}
