import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SafetyApi, ChatOpsApi } from '../../api'
import { useLoad, useAction, fmtDate, fmtBytes } from '../../util'
import { PageIntro, HowTo, Tabs, DataTable, Err, Ok, Note, Field, Select, StatusBadge, Badge, Id, Loading, Tiles, JsonBlock } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, Facts, useCan, parseJson } from '../../components/nibras'
import { STATE_OPTIONS, REASON_OPTIONS } from '../safety/ReportsPage'

const PRIORITY = ['SELF_HARM', 'VIOLENCE']
const KINDS = [
  { value: 'BOTH', label: 'Messages and groups' },
  { value: 'MESSAGE', label: 'Only messages' },
  { value: 'GROUP', label: 'Only whole groups' },
]
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (s) => UUID_RE.test(String(s || '').trim())

export default function ChatReportsPage() {
  const isAdmin = useCan('ADMIN')
  const [tab, setTab] = useState('reports')
  const tabs = [
    { id: 'reports', label: 'Reported chats' },
    { id: 'live', label: 'Live location' },
    { id: 'files', label: 'Chat files' },
    { id: 'audit', label: 'Group admin log' },
    ...(isAdmin ? [{ id: 'reindex', label: 'Chat search re-index' }, { id: 'config', label: 'Settings in effect' }] : []),
  ]
  return (
    <div>
      <PageIntro
        title="Chat reports & tools"
        lead="Review reports about chat messages and whole group chats, and use the staff tools for chat files and live location."
        bullets={[
          'Reported private messages and reported groups are in one list. Click a row to open its report.',
          'A message report can carry a few messages around it, but only if the person who reported agreed to share them.',
          'Every tool here asks for a reason and is written to the admin history. No tool shows message text, file contents or anyone\'s location.',
          'Other chat numbers (totals, group list, message requests) are on "Chat overview".',
        ]}
      />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'reports' && <Reports />}
      {tab === 'live' && <LiveLocation />}
      {tab === 'files' && <Files />}
      {tab === 'audit' && <GroupAudit />}
      {tab === 'reindex' && isAdmin && <Reindex />}
      {tab === 'config' && isAdmin && <Config />}
    </div>
  )
}

/* ───────────────────────── reports ───────────────────────── */

function Reports() {
  const nav = useNavigate()
  const [kind, setKind] = useState('BOTH')
  const [state, setState] = useState(undefined)
  const [reason, setReason] = useState(undefined)
  const [reportId, setReportId] = useState('')
  const { data, err, loading, reload } = useLoad(async () => {
    const types = kind === 'BOTH' ? ['MESSAGE', 'GROUP'] : [kind]
    const parts = await Promise.all(types.map((t) => SafetyApi.reports({ state, targetType: t, reason, page: 0, pageSize: 100 })))
    return parts.flat().sort((a, b) => String(a.firstSeen).localeCompare(String(b.firstSeen)))
  }, [kind, state, reason])
  const rows = (Array.isArray(data) ? data : []).slice().sort((a, b) => (PRIORITY.includes(a.reason) ? 0 : 1) - (PRIORITY.includes(b.reason) ? 0 : 1))
  const open = (r) => { if (r.reportId) nav(`/safety/reports/${r.reportId}`) }
  return (
    <div>
      <HowTo steps={[
        'Self-harm and violence reports are always on top.',
        'Each row is a group of reports about the same message or group for the same reason. Click a row to open its first report; the report page shows the others in the group.',
        'On the report page you can do the first check, close it, or act. Acting on a group report asks for your password again.',
      ]} />
      <div className="filters">
        <Field label="What was reported"><Select allowEmpty={false} value={kind} onChange={setKind} options={KINDS} /></Field>
        <Field label="Status"><Select value={state} onChange={setState} options={STATE_OPTIONS} emptyLabel="(waiting for review)" /></Field>
        <Field label="Why it was reported"><Select value={reason} onChange={setReason} options={REASON_OPTIONS} emptyLabel="(any reason)" /></Field>
        <button className="secondary" onClick={reload} title="GET /api/v1/admin/safety/reports">Refresh the list</button>
      </div>
      <Err e={err} /><Loading on={loading && rows.length === 0} />
      <DataTable
        columns={[
          { label: 'Why', render: (r) => <Badge kind={PRIORITY.includes(r.reason) ? 'err' : 'gray'}>{r.reason}</Badge> },
          { label: 'What', render: (r) => (r.targetType === 'GROUP' ? 'A whole group' : 'A private message') },
          { label: 'Item id', render: (r) => (r.targetRef ? <Id v={r.targetRef} /> : <span className="muted">(open the report)</span>) },
          { key: 'reporterCount', label: 'How many people' },
          { key: 'reportCount', label: 'How many reports' },
          { label: 'Status', render: (r) => <StatusBadge value={r.state} /> },
          { label: 'First report', render: (r) => fmtDate(r.firstSeen) },
          { label: 'Latest report', render: (r) => fmtDate(r.lastSeen) },
          {
            label: 'Open',
            render: (r) => (r.reportId
              ? <Link to={`/safety/reports/${r.reportId}`} onClick={(e) => e.stopPropagation()}>Open report</Link>
              : <span className="muted">(no id — use the box below)</span>),
          },
        ]}
        rows={rows}
        rowKey={(r) => r.groupKey}
        onRow={open}
        loading={loading}
        empty="No chat reports match these filters. Nothing to do here right now."
      />
      <details className="mt-2">
        <summary>Open a report by its id instead</summary>
        <div className="filters">
          <Field label="Report id"><input className="w-id" value={reportId} onChange={(e) => setReportId(e.target.value)} placeholder="paste the report id (UUID) here" /></Field>
          <button disabled={!isUuid(reportId)} onClick={() => nav(`/safety/reports/${reportId.trim()}`)}>Open this report</button>
        </div>
      </details>
      <Note>
        The list shows at most 100 groups of each kind, oldest first. A message report keeps a saved copy of the reported message only; if the reporter agreed, a few
        messages either side are saved too, and you see them on the report page. Nobody can browse private chats from this panel.
        For a reported group, the item id is the group's id — its admin log is on the "Group admin log" tab, and the group itself is under <Link to="/chat">Chat overview</Link>.
      </Note>
    </div>
  )
}

/* ───────────────────────── live location ───────────────────────── */

function LiveLocation() {
  const can = useCan('ADMIN')
  const { data, err, loading, reload } = useLoad(() => ChatOpsApi.liveStats(), [])
  const act = useAction()
  const [modal, setModal] = useState(null) // 'user' | 'conversation'
  return (
    <div>
      <Callout title="Counts only">
        This tab never shows who is sharing, where they are, or in which chat. You can end every live share of one person, or every live share in one chat,
        for example after a safety report. The people sharing see that their sharing stopped; the viewers see "Live location ended".
      </Callout>
      <Err e={err} /><Loading on={loading && !data} />
      {data && (
        <Tiles items={[
          { label: 'Live shares now', value: data.activeSessions },
          { label: 'People sharing now', value: data.activeUsers },
          { label: 'Ended in the last 24 hours', value: data.endedLast24h },
        ]} />
      )}
      <div className="filters">
        <button className="secondary" onClick={reload} title="GET /api/v1/admin/chat/live-locations/stats">Refresh</button>
        <button className="danger" disabled={!can} onClick={() => setModal('user')}>Stop one person's live shares…</button>
        <button className="danger" disabled={!can} onClick={() => setModal('conversation')}>Stop all live shares in one chat…</button>
      </div>
      <Err e={act.err} /><Ok msg={act.ok} />
      {modal && (
        <FormModal
          title={modal === 'user' ? 'Stop one person\'s live location' : 'Stop every live location in one chat'}
          danger
          submitLabel="Stop sharing now"
          intro={modal === 'user'
            ? 'Ends every live location this person is sharing, in every chat. They can start a new share later unless the feature is switched off.'
            : 'Ends every live location being shared in this chat, by anyone.'}
          fields={[
            modal === 'user'
              ? { name: 'id', label: 'Person (user id)', required: true, placeholder: 'UUID' }
              : { name: 'id', label: 'Chat (conversation id)', required: true, placeholder: 'UUID' },
            { name: 'reason', label: 'Reason (saved in the admin history)', type: 'textarea', required: true },
          ]}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            if (!isUuid(v.id)) throw new Error('That is not a valid id (UUID).')
            const r = modal === 'user'
              ? await ChatOpsApi.stopLiveForUser(v.id.trim(), v.reason)
              : await ChatOpsApi.stopLiveForConversation(v.id.trim(), v.reason)
            act.setOk(`Done. ${r?.ended ?? 0} live share(s) ended.`)
            reload()
          }}
        />
      )}
    </div>
  )
}

/* ───────────────────────── chat files ───────────────────────── */

function Files() {
  const can = useCan('ADMIN')
  const [id, setId] = useState('')
  const [shown, setShown] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [taking, setTaking] = useState(false)
  const act = useAction()
  const look = async () => {
    setErr(null); setShown(null); setLoading(true)
    try { setShown(await ChatOpsApi.attachment(id.trim())) } catch (e) { setErr(e) } finally { setLoading(false) }
  }
  const a = shown?.attachment
  const deleted = !!shown?.deletedAt || a?.state === 'DELETED'
  return (
    <div>
      <Callout title="Look up and take down one chat file">
        Paste the file's attachment id (it is on the report page of a reported message). You see the file's details only — never the file itself.
        Taking it down replaces it with "File deleted" for everyone in the chat and removes the stored file within about a minute.
      </Callout>
      <div className="filters">
        <Field label="Attachment id"><input className="w-id" value={id} onChange={(e) => setId(e.target.value)} placeholder="UUID" /></Field>
        <button disabled={!isUuid(id) || loading} onClick={look} title="GET /api/v1/admin/chat/attachments/{id}">Look it up</button>
      </div>
      <Err e={err} /><Loading on={loading} />
      {a && (
        <div className="card">
          <h2>File details</h2>
          <Facts rows={[
            ['Attachment', <Id v={a.id} />],
            ['Chat', <Id v={a.conversationId} />],
            ['Message', <Id v={shown.messageId} />],
            ['Sent by', <Id v={shown.uploaderId} />],
            ['Kind', a.kind],
            ['State', <StatusBadge value={a.state} />],
            ['Virus scan', shown.scanResult ? <Badge kind={shown.scanResult === 'CLEAN' ? 'blue' : 'err'}>{shown.scanResult}</Badge> : null],
            ['View once', shown.viewOnce ? 'Yes' : 'No'],
            ['Name', a.fileName],
            ['Type', a.mime],
            ['Size', a.sizeBytes != null ? fmtBytes(a.sizeBytes) : null],
            ['Length', a.durationMs != null ? `${Math.round(a.durationMs / 1000)} s` : null],
            ['Blocked or failed because', a.failCode],
            ['Uploaded', fmtDate(a.createdAt)],
            ['Ready', fmtDate(a.readyAt)],
            ['Deleted', shown.deletedAt ? fmtDate(shown.deletedAt) : null],
          ]} />
          <div className="filters">
            <button className="danger" disabled={!can || deleted} onClick={() => setTaking(true)}>
              {deleted ? 'Already taken down' : 'Take this file down…'}
            </button>
          </div>
        </div>
      )}
      <Err e={act.err} /><Ok msg={act.ok} />
      {taking && a && (
        <FormModal
          title="Take this chat file down"
          danger
          requireText="TAKE DOWN"
          submitLabel="Take it down"
          intro="Everyone in the chat will see 'File deleted' instead of this file. The stored file is purged within about a minute. This cannot be undone."
          fields={[{ name: 'reason', label: 'Reason (saved in the admin history)', type: 'textarea', required: true }]}
          onClose={() => setTaking(false)}
          onSubmit={async (v) => {
            const r = await ChatOpsApi.takeDown(a.id, v.reason)
            act.setOk(r?.takenDown ? 'Done. The file is taken down.' : 'It was already taken down; nothing changed.')
            await look()
          }}
        />
      )}
    </div>
  )
}

/* ───────────────────────── group admin log ───────────────────────── */

const ACTION_LABELS = {
  MEMBER_ADDED: 'Added a member', MEMBER_REMOVED: 'Removed a member', MEMBER_BANNED: 'Banned a member', MEMBER_UNBANNED: 'Unbanned a member',
  ROLE_CHANGED: 'Changed a role', OWNERSHIP_TRANSFERRED: 'Transferred ownership', SETTINGS_CHANGED: 'Changed group settings',
  PERMISSIONS_CHANGED: 'Changed permissions', INVITE_LINK_RESET: 'Reset the invite link', INVITE_LINK_CREATED: 'Created an invite link',
  MESSAGE_PINNED: 'Pinned a message', MESSAGE_UNPINNED: 'Unpinned a message', MESSAGE_DELETED_BY_ADMIN: 'Deleted a member\'s message',
  JOIN_APPROVED: 'Approved a join request', JOIN_DECLINED: 'Declined a join request', INFO_CHANGED: 'Changed name, photo or description',
}

function GroupAudit() {
  const [cid, setCid] = useState('')
  const [rows, setRows] = useState([])
  const [done, setDone] = useState(false)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [asked, setAsked] = useState(null)
  const pageSize = 50
  const load = async (fresh) => {
    setErr(null); setLoading(true)
    try {
      const before = fresh || rows.length === 0 ? undefined : rows[rows.length - 1].id
      const page = await ChatOpsApi.groupAudit(cid.trim(), { before, limit: pageSize })
      const list = Array.isArray(page) ? page : []
      setRows(fresh ? list : [...rows, ...list])
      setDone(list.length < pageSize)
      setAsked(cid.trim())
    } catch (e) { setErr(e); if (fresh) setRows([]) } finally { setLoading(false) }
  }
  return (
    <div>
      <Callout title="Who changed what in a group">
        The group's own admin log for the last 90 days: members added or removed, role and permission changes, pins, messages deleted by admins.
        It never contains what anyone wrote. Opening it is recorded in the admin history.
      </Callout>
      <div className="filters">
        <Field label="Group chat id"><input className="w-id" value={cid} onChange={(e) => setCid(e.target.value)} placeholder="conversation UUID" /></Field>
        <button disabled={!isUuid(cid) || loading} onClick={() => load(true)} title="GET /api/v1/admin/chat/groups/{id}/audit">Show the log</button>
      </div>
      <Err e={err} /><Loading on={loading && rows.length === 0} />
      {asked && (
        <>
          <DataTable
            columns={[
              { label: 'When', render: (r) => fmtDate(r.createdAt) },
              { label: 'What', render: (r) => ACTION_LABELS[r.action] || r.action },
              { label: 'Done by', render: (r) => <Id v={r.actorId} /> },
              { label: 'Affected', render: (r) => <Id v={r.targetId} /> },
              { label: 'Details', render: (r) => { const d = parseJson(r.detailsJson); return d && Object.keys(d).length ? <JsonBlock v={d} /> : <span className="muted">—</span> } },
            ]}
            rows={rows}
            rowKey={(r) => r.id}
            loading={loading}
            empty="Nothing in this group's log for the last 90 days."
          />
          {!done && rows.length > 0 && <button className="secondary mt-2" disabled={loading} onClick={() => load(false)}>Show older entries</button>}
        </>
      )}
    </div>
  )
}

/* ───────────────────────── search re-index (ADMIN) ───────────────────────── */

const JOB_KIND = { RUNNING: 'blue', PAUSED: 'gray', DONE: 'blue', CANCELLED: 'gray', FAILED: 'err' }

function Reindex() {
  const { data, err, loading, reload } = useLoad(() => ChatOpsApi.reindexJobs(), [])
  const act = useAction()
  const [starting, setStarting] = useState(false)
  const [rateFor, setRateFor] = useState(null)
  const [cancelFor, setCancelFor] = useState(null)
  const jobs = Array.isArray(data) ? data : []
  const live = jobs.find((j) => j.status === 'RUNNING' || j.status === 'PAUSED')
  const control = async (job, action, perSecond) => {
    const r = await act.run(() => ChatOpsApi.reindexControl(job.id, action, perSecond), null)
    if (r) act.setOk(r.changed ? `Done (${action}).` : `Nothing changed — the job was not in a state that allows "${action}".`)
    reload()
  }
  return (
    <div>
      <Callout title="Re-index old chat messages for search">
        Chat search now uses the same Arabic and Kurdish spelling rules as the rest of the app. Messages sent before that only match exact spellings until
        they are re-indexed. This job walks every message once, slowly, and can be paused, resumed, slowed down or cancelled. Only one job runs at a time.
      </Callout>
      <div className="filters">
        <button className="secondary" onClick={reload} title="GET /api/v1/admin/chat/search/reindex">Refresh</button>
        <button disabled={!!live} onClick={() => setStarting(true)} title={live ? 'A job is already running or paused' : 'POST /api/v1/admin/chat/search/reindex'}>Start a re-index…</button>
      </div>
      <Err e={err} /><Err e={act.err} /><Ok msg={act.ok} />
      <DataTable
        columns={[
          { label: 'Job', render: (j) => <Id v={j.id} /> },
          { label: 'Status', render: (j) => <Badge kind={JOB_KIND[j.status] || 'gray'}>{j.status}</Badge> },
          { key: 'processed', label: 'Messages done' },
          { key: 'failed', label: 'Failed' },
          { key: 'perSecond', label: 'Speed (per second)' },
          { label: 'Started', render: (j) => fmtDate(j.createdAt) },
          { label: 'Last update', render: (j) => fmtDate(j.updatedAt) },
          { label: 'Error', render: (j) => j.error || <span className="muted">—</span> },
          {
            label: 'Actions',
            render: (j) => (
              <span className="row-actions">
                {j.status === 'RUNNING' && <button className="secondary" disabled={act.busy} onClick={() => control(j, 'pause')}>Pause</button>}
                {j.status === 'PAUSED' && <button className="secondary" disabled={act.busy} onClick={() => control(j, 'resume')}>Resume</button>}
                {(j.status === 'RUNNING' || j.status === 'PAUSED') && <button className="secondary" disabled={act.busy} onClick={() => setRateFor(j)}>Change speed</button>}
                {(j.status === 'RUNNING' || j.status === 'PAUSED') && <button className="danger" disabled={act.busy} onClick={() => setCancelFor(j)}>Cancel</button>}
              </span>
            ),
          },
        ]}
        rows={jobs}
        rowKey={(j) => j.id}
        loading={loading}
        empty="No re-index has run yet."
      />
      {starting && (
        <FormModal
          title="Start a chat search re-index"
          submitLabel="Start"
          intro="Leave the speed empty to use the server default. A lower speed is gentler on the database."
          fields={[{ name: 'perSecond', label: 'Messages per second (optional, max 5000)', type: 'number' }]}
          onClose={() => setStarting(false)}
          onSubmit={async (v) => {
            await ChatOpsApi.reindexStart(v.perSecond > 0 ? Math.min(v.perSecond, 5000) : undefined)
            act.setOk('Started. The progress updates when you press Refresh.')
            reload()
          }}
        />
      )}
      {rateFor && (
        <FormModal
          title="Change the re-index speed"
          submitLabel="Save speed"
          fields={[{ name: 'perSecond', label: 'Messages per second (1–5000)', type: 'number', required: true, value: rateFor.perSecond }]}
          onClose={() => setRateFor(null)}
          onSubmit={async (v) => {
            if (!(v.perSecond > 0)) throw new Error('Enter a number above 0.')
            await control(rateFor, 'rate', Math.min(v.perSecond, 5000))
          }}
        />
      )}
      {cancelFor && (
        <FormModal
          title="Cancel this re-index"
          danger
          submitLabel="Cancel the job"
          intro="Messages already re-indexed stay re-indexed. A new job starts from the beginning."
          fields={[]}
          onClose={() => setCancelFor(null)}
          onSubmit={async () => { await control(cancelFor, 'cancel') }}
        />
      )}
    </div>
  )
}

/* ───────────────────────── settings in effect (ADMIN) ───────────────────────── */

const FLAG_ROWS = [
  ['Attachments (files, photos, videos)', (c) => c?.media?.flags?.attachments],
  ['Voice messages', (c) => c?.media?.flags?.voice],
  ['Sending a place (static pin)', (c) => c?.media?.flags?.staticLocation],
  ['Live location', (c) => c?.media?.flags?.liveLocation],
  ['Link previews', (c) => c?.media?.flags?.linkPreviews],
  ['Group chat rules (v2)', (c) => c?.groups?.enabled],
  ['Scan and voice work on the queue worker', (c) => c?.workerLane?.enabled],
]

function Config() {
  const { data, err, loading, reload } = useLoad(() => ChatOpsApi.config(), [])
  const onOff = (v) => (v === true ? <Badge kind="blue">On</Badge> : v === false ? <Badge kind="gray">Off</Badge> : <span className="muted">not reported</span>)
  return (
    <div>
      <Callout kind="muted" title="Read-only">
        These are the chat switches and limits the server is using right now. They are server settings: changing one means setting the variable and restarting.
      </Callout>
      <div className="filters"><button className="secondary" onClick={reload} title="GET /api/v1/admin/chat/config">Refresh</button></div>
      <Err e={err} /><Loading on={loading && !data} />
      {data && (
        <>
          <div className="card">
            <h2>Feature switches</h2>
            <Facts rows={FLAG_ROWS.map(([label, pick]) => [label, onOff(pick(data))])} />
          </div>
          <div className="card">
            <h2>Queue worker</h2>
            <Facts rows={[
              ['Queue', data.workerLane?.queue ? <code>{data.workerLane.queue}</code> : null],
              ['Dead-letter queue', data.workerLane?.dlq ? <code>{data.workerLane.dlq}</code> : null],
              ['This server\'s worker id', data.workerLane?.workerId],
            ]} />
          </div>
          <details className="card">
            <summary>Every chat setting (raw)</summary>
            <h3>Files, voice, location</h3><JsonBlock v={data.media} />
            <h3>Groups</h3><JsonBlock v={data.groups} />
            <h3>Extras (view once, events, scheduled messages…)</h3><JsonBlock v={data.extras} />
          </details>
        </>
      )}
    </div>
  )
}
