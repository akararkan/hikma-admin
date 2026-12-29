import React, { useEffect, useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, useAction, fmtDate, fmtNum } from '../../../util'
import { Err, Ok, Note, Tiles, StatusBadge, Confirm, Loading } from '../../../components/ui'
import FormModal from '../../../components/FormModal'
import { Callout, Facts, useCan } from '../../../components/nibras'
import { UUID_RE } from './labels'

/** The search index: health, the resumable reindex, drift repair, and one-off refreshes. */
export default function IndexTab() {
  const canAct = useCan('ADMIN')
  const health = useLoad(() => TagSearchApi.health(), [])
  const status = useLoad(() => TagSearchApi.reindexStatus(), [])
  const act = useAction()
  const [confirm, setConfirm] = useState(null)   // 'fresh' | 'resume' | 'pause' | 'reconcile'
  const [one, setOne] = useState(false)
  const [maxRepairs, setMaxRepairs] = useState(1000)
  const [drift, setDrift] = useState(null)
  const s = status.data
  const running = !!s?.running

  // While a reindex runs, look again every few seconds. It stops by itself when the run ends.
  useEffect(() => {
    if (!running) return undefined
    const t = setInterval(() => status.reload(), 5000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])

  const h = health.data
  const hasEngineShape = h && (h.engine !== undefined || h.documents !== undefined)

  const run = async (fn, okMsg, after) => {
    const r = await act.run(fn, okMsg)
    if (r !== undefined) { setConfirm(null); after?.(r); status.reload(); health.reload() }
  }

  return (
    <div>
      <Note>Only approved, visible posts are ever in the search index. A rejected, held, deleted or private post is removed within seconds, and every page of results is checked again before it leaves the server. These tools repair the index if it ever drifts.</Note>
      <Err e={health.err} /><Loading on={health.loading} />
      {h && hasEngineShape && (
        <Tiles items={[
          { label: 'Search engine', value: h.engine || '—', sub: h.up ? 'answering' : 'NOT answering' },
          { label: 'Documents in the index', value: fmtNum(h.documents) },
          { label: 'Tags', value: fmtNum(h.tags) },
          { label: 'Spellings waiting for approval', value: fmtNum(h.pendingAliasReview) },
          { label: 'Fuzzy matching (trigram)', value: h.trigram ? 'available' : 'not available', sub: h.detail || '' },
        ]} />
      )}
      {h && !hasEngineShape && <Callout kind="muted" title="Engine health not available here">The health answer has an unexpected shape (it may come from the older search-operations page). Open "Search tools" in the menu for per-index health.</Callout>}

      <div className="card">
        <h2>Rebuild the index</h2>
        <p className="muted">Goes through all posts in small, throttled steps. You can pause it and resume it later.</p>
        {s && (
          <Facts rows={[
            ['State', <StatusBadge key="s" value={s.state} />],
            ['Running right now', running ? 'yes' : 'no'],
            ['Posts handled', fmtNum(s.processed)],
            ['Can continue where it stopped', s.hasCursor ? 'yes' : 'no'],
            ['Started', s.startedAt ? fmtDate(s.startedAt) : null],
            ['Last progress', s.updatedAt ? fmtDate(s.updatedAt) : null],
          ]} />
        )}
        <Err e={status.err} />
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button disabled={!canAct || running || act.busy} onClick={() => { act.clear(); setConfirm('resume') }}>{s?.hasCursor ? 'Continue the rebuild' : 'Start a rebuild'}</button>
          <button className="secondary" disabled={!canAct || running || act.busy} onClick={() => { act.clear(); setConfirm('fresh') }}>Start again from the beginning</button>
          <button className="secondary" disabled={!canAct || !running || act.busy} onClick={() => { act.clear(); setConfirm('pause') }}>Pause</button>
          <button className="secondary" onClick={() => { status.reload(); health.reload() }}>Refresh</button>
        </div>
      </div>

      <div className="card">
        <h2>Check the index against the database (drift)</h2>
        <p className="muted">Compares the index with the real data and repairs posts that are missing, out of date, or should not be there. Large repairs are capped per run.</p>
        <div className="row">
          <label>At most this many repairs: <input type="number" min="1" max="100000" value={maxRepairs} onChange={(e) => setMaxRepairs(Math.max(1, Math.min(100000, Number(e.target.value) || 1)))} /></label>
          <button disabled={!canAct || act.busy} onClick={() => { act.clear(); setConfirm('reconcile') }}>Check and repair</button>
        </div>
        {drift && (
          <>
            {drift.overThreshold && <Callout kind="danger" title="Drift above the alarm threshold">Many posts were wrong in the index. Look at why events were missed (queue backlog, a stopped consumer) before the next run.</Callout>}
            <Tiles items={[
              { label: 'Checked', value: fmtNum(drift.checked) },
              { label: 'Should not be there', value: fmtNum(drift.shouldNotExist) },
              { label: 'Out of date', value: fmtNum(drift.stale) },
              { label: 'Missing', value: fmtNum(drift.missing) },
              { label: 'Repaired', value: fmtNum(drift.repaired) },
            ]} />
          </>
        )}
      </div>

      <div className="card">
        <h2>One-off jobs</h2>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button className="secondary" disabled={!canAct || act.busy} onClick={() => { act.clear(); setOne(true) }}>Re-index one post…</button>
          <button className="secondary" disabled={!canAct || act.busy} onClick={() => run(() => TagSearchApi.refreshPeople(), 'People list refreshed.')}>Refresh the people list</button>
          <button className="secondary" disabled={!canAct || act.busy} onClick={() => run(() => TagSearchApi.refreshSuggestions(), 'Suggestions refreshed.')}>Refresh suggestions</button>
        </div>
      </div>
      {!canAct && <Note>Only an ADMIN can run these.</Note>}
      <Err e={act.err} /><Ok msg={act.ok} />

      {confirm === 'resume' && <Confirm title="Start or continue the rebuild?" danger={false} confirmLabel="Start" busy={act.busy} onClose={() => setConfirm(null)}
        message="Search keeps working while it runs. It handles posts in small steps so uploads and the feed are not slowed down."
        onConfirm={() => run(() => TagSearchApi.reindexStart(false), 'Rebuild started.')} />}
      {confirm === 'fresh' && <Confirm title="Start again from the beginning?" confirmLabel="Start over" busy={act.busy} onClose={() => setConfirm(null)}
        message="The saved position is forgotten and every post is handled again. Use this after a change to how text is analysed."
        onConfirm={() => run(() => TagSearchApi.reindexStart(true), 'Rebuild started from the beginning.')} />}
      {confirm === 'pause' && <Confirm title="Pause the rebuild?" danger={false} confirmLabel="Pause" busy={act.busy} onClose={() => setConfirm(null)}
        message="It stops after the current step. You can continue it later from the same place."
        onConfirm={() => run(() => TagSearchApi.reindexPause(), 'Pause requested.')} />}
      {confirm === 'reconcile' && <Confirm title="Check and repair the index?" danger={false} confirmLabel="Run" busy={act.busy} onClose={() => setConfirm(null)}
        message={`Repairs up to ${fmtNum(maxRepairs)} posts. It reads many posts, so run it when the system is quiet.`}
        onConfirm={() => run(() => TagSearchApi.reconcile(maxRepairs), 'Check finished.', setDrift)} />}
      {one && (
        <FormModal title="Re-index one post" submitLabel="Re-index" onClose={() => setOne(false)}
          intro="Reads the post again and adds, updates or removes it in the index according to whether it is approved and visible."
          fields={[{ name: 'postId', label: 'Post id (UUID)', required: true }]}
          onSubmit={async (v) => {
            const id = String(v.postId || '').trim()
            if (!UUID_RE.test(id)) throw new Error('The post id must be a UUID.')
            const r = await TagSearchApi.reindexOne(id)
            setOne(false); act.setOk(`Done: ${r?.outcome || 'ok'}.`)
          }} />
      )}
    </div>
  )
}
