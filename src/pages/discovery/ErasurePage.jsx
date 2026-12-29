import React, { useState } from 'react'
import { ErasureApi } from '../../api'
import { useLoad, useAction, fmtDate } from '../../util'
import { PageIntro, HowTo, Tiles, DataTable, Err, Ok, Field, Badge, Id, Loading } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout } from '../../components/nibras'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUS_KIND = { DONE: 'blue', PENDING: 'gray', RUNNING: 'gray', RETRY: 'gray', FAILED: 'err' }
const PHASE_LABEL = { DEACTIVATE: 'Hide (deactivate)', ERASE: 'Erase' }

/** ADMIN only. Shows erasure STEP STATUS only — never any of the erased data. Backend: AdminErasureController. */
export default function ErasurePage() {
  const { data, err, loading, reload } = useLoad(() => ErasureApi.overview(100), [])
  const act = useAction()
  const [uid, setUid] = useState('')
  const [user, setUser] = useState(null)
  const [userErr, setUserErr] = useState(null)
  const [userLoading, setUserLoading] = useState(false)
  const [retry, setRetry] = useState(null) // {userId, phase}

  const lookUp = async (id) => {
    const v = String(id || uid).trim()
    setUserErr(null); setUser(null); setUserLoading(true)
    try { setUser(await ErasureApi.user(v)) } catch (e) { setUserErr(e) } finally { setUserLoading(false) }
  }
  const c = data?.counts || {}
  const open = Array.isArray(data?.open) ? data.open : []

  return (
    <div>
      <PageIntro
        title="Account erasure"
        lead="When someone deletes their account, every part of the app removes that person's data step by step. This page shows whether those steps finished."
        bullets={[
          'Two phases: first the account is hidden everywhere, then (after the grace period, or straight away for an immediate delete) the data is erased.',
          'Each part of the app (search, feed, photos and videos, chat, moderation) is one step. A failed step is retried automatically several times.',
          'You only see step names, statuses and error messages — never the person\'s data.',
          '"Run again" re-runs the unfinished phase. Steps are safe to repeat.',
        ]}
      />
      <HowTo steps={[
        'Look at "Needs attention" first. Rows with failed steps are on top.',
        'Click a row (or paste a user id) to see every step and its last error.',
        'If a step failed because something was down, press "Run again" with a short reason. It is written to the admin history.',
      ]} />
      <div className="filters"><button className="secondary" onClick={reload} title="GET /api/v1/admin/privacy/erasure">Refresh</button></div>
      <Err e={err} /><Loading on={loading && !data} />
      {data && (
        <Tiles items={[
          { label: 'Steps waiting', value: (c.PENDING || 0) + (c.RETRY || 0), sub: 'pending or retrying' },
          { label: 'Steps running', value: c.RUNNING || 0 },
          { label: 'Steps failed', value: c.FAILED || 0, sub: 'need a look' },
          { label: 'Steps done', value: c.DONE || 0 },
        ]} />
      )}
      <div className="card">
        <h2>Needs attention</h2>
        <DataTable
          columns={[
            { label: 'Person', render: (r) => <Id v={r.userId} /> },
            { label: 'Phase', render: (r) => PHASE_LABEL[r.phase] || r.phase },
            { label: 'Steps done', render: (r) => `${r.done} of ${r.steps}` },
            { label: 'Failed', render: (r) => (r.failed > 0 ? <Badge kind="err">{r.failed}</Badge> : 0) },
            { label: 'Waiting', render: (r) => r.pending + r.retrying + r.running },
            { label: 'Last error', render: (r) => r.lastError || <span className="muted">—</span> },
            { label: 'Last change', render: (r) => fmtDate(r.updatedAt) },
          ]}
          rows={open}
          rowKey={(r) => `${r.userId}:${r.phase}`}
          onRow={(r) => { setUid(r.userId); lookUp(r.userId) }}
          loading={loading}
          empty="Every erasure has finished. Nothing needs attention."
        />
      </div>
      <div className="card">
        <h2>One person's erasure</h2>
        <div className="filters">
          <Field label="User id"><input className="w-id" value={uid} onChange={(e) => setUid(e.target.value)} placeholder="UUID" /></Field>
          <button disabled={!UUID_RE.test(uid.trim()) || userLoading} onClick={() => lookUp()} title="GET /api/v1/admin/privacy/erasure/users/{id}">Show steps</button>
        </div>
        <Err e={userErr} /><Loading on={userLoading} />
        {user && (
          <>
            <DataTable
              columns={[
                { label: 'Phase', render: (r) => PHASE_LABEL[r.phase] || r.phase },
                { label: 'Step', render: (r) => <code>{r.step}</code> },
                { label: 'Status', render: (r) => <Badge kind={STATUS_KIND[r.status] || 'gray'}>{r.status}</Badge> },
                { key: 'attempts', label: 'Tries' },
                { label: 'Last error', render: (r) => r.lastError || <span className="muted">—</span> },
              ]}
              rows={user.steps || []}
              rowKey={(r) => `${r.phase}:${r.step}`}
              empty="No erasure was ever requested for this person."
            />
            <div className="filters">
              {['DEACTIVATE', 'ERASE'].map((p) => {
                const rows = (user.steps || []).filter((r) => r.phase === p)
                const unfinished = rows.some((r) => r.status !== 'DONE')
                return rows.length ? (
                  <button key={p} className="secondary" disabled={!unfinished || act.busy} onClick={() => setRetry({ userId: user.userId, phase: p })}
                    title={unfinished ? `POST …/users/{id}/${p}/retry` : 'Every step of this phase is done'}>
                    Run "{PHASE_LABEL[p]}" again
                  </button>
                ) : null
              })}
            </div>
          </>
        )}
      </div>
      <Err e={act.err} /><Ok msg={act.ok} />
      <Callout kind="muted" title="Good to know">
        Search query logs written before a server restart can only be erased if the server has a fixed search privacy secret
        (<code>nibras.search.privacy.hash-secret</code>); see the backend's privacy notes. The admin action history itself is append-only and is not erased.
      </Callout>
      {retry && (
        <FormModal
          title={`Run "${PHASE_LABEL[retry.phase]}" again`}
          submitLabel="Run again"
          intro="Re-runs every unfinished step of this phase now. Steps that already finished are safe to repeat."
          fields={[{ name: 'reason', label: 'Reason (saved in the admin history)', type: 'textarea', required: true }]}
          onClose={() => setRetry(null)}
          onSubmit={async (v) => {
            await ErasureApi.retry(retry.userId, retry.phase, v.reason)
            act.setOk('Queued. Refresh in a minute to see the result.')
            reload(); lookUp(retry.userId)
          }}
        />
      )}
    </div>
  )
}
