import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, useAction, fmtNum } from '../../../util'
import { DataTable, Err, Ok, Note, StatusBadge, Id, Confirm } from '../../../components/ui'
import FormModal from '../../../components/FormModal'
import { Callout, useCan } from '../../../components/nibras'
import { TRENDING_STATES, hashName } from './labels'

/** Trending moderation: new candidates are held until someone looks; admins can pin, suppress or release. */
export default function TrendingTab() {
  const canAct = useCan('ADMIN')
  const { data, err, loading, reload } = useLoad(() => TagSearchApi.trendingHeld(), [])
  const act = useAction()
  const [pick, setPick] = useState(null)       // {row, state}
  const [refresh, setRefresh] = useState(false)
  const rows = Array.isArray(data) ? data : []
  const stateLabel = (s) => TRENDING_STATES.find((x) => x.value === s)?.label || s
  const held = rows.filter((r) => r.state === 'HELD').length

  return (
    <div>
      <Note>A tag that starts growing very fast is held here before the public sees it as trending. Approve it, pin it, or suppress it. Trending needs a minimum number of different people and authors, and one account cannot move a tag alone.</Note>
      {held > 0 && <Callout kind="info" title={`${held} candidate(s) wait for a check`}>Held tags are not shown as trending until you approve them.</Callout>}
      <div className="filters">
        <button className="secondary" onClick={reload}>Refresh the list</button>
        <button disabled={!canAct} onClick={() => { act.clear(); setRefresh(true) }}>Recalculate trending now</button>
      </div>
      <Err e={err} /><Err e={act.err} /><Ok msg={act.ok} />
      <DataTable
        columns={[
          { label: 'Tag', render: (r) => <span dir="auto"><strong>{hashName(r.display_name)}</strong> <Id v={r.tag_id} /></span> },
          { key: 'language', label: 'Language' },
          { label: 'State', render: (r) => <StatusBadge value={r.state} /> },
          { label: 'Score', render: (r) => (r.score == null ? '—' : Number(r.score).toFixed(2)) },
          { label: 'Posts (recent)', render: (r) => fmtNum(r.posts_recent) },
          { label: 'Authors (recent)', render: (r) => fmtNum(r.authors_recent) },
          { label: 'Why held', render: (r) => r.hold_reason || <span className="muted">—</span> },
          { label: '', render: (r) => (canAct ? (
            <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {r.state !== 'AUTO' && <button className="small" onClick={() => setPick({ row: r, state: 'AUTO' })}>Approve</button>}
              {r.state !== 'PINNED' && <button className="small secondary" onClick={() => setPick({ row: r, state: 'PINNED' })}>Pin</button>}
              {r.state !== 'SUPPRESSED' && <button className="small danger" onClick={() => setPick({ row: r, state: 'SUPPRESSED' })}>Suppress</button>}
            </span>
          ) : null) },
        ]}
        rows={rows}
        rowKey={(r) => `${r.tag_id}:${r.language}`}
        loading={loading}
        empty="No tags are held, pinned or suppressed right now."
      />
      {!canAct && <Note>Only an ADMIN can change trending.</Note>}
      {pick && (
        <Confirm
          title={`${stateLabel(pick.state)}?`}
          danger={pick.state === 'SUPPRESSED'}
          confirmLabel="Yes, do it"
          busy={act.busy}
          onClose={() => setPick(null)}
          message={`${hashName(pick.row.display_name)} (${pick.row.language}) will be set to ${pick.state}. The change is written to the tag history.`}
          onConfirm={async () => { const r = await act.run(() => TagSearchApi.setTrending(pick.row.tag_id, pick.row.language, pick.state), 'Trending updated.'); if (r) { setPick(null); reload() } }}
        />
      )}
      {refresh && (
        <Confirm title="Recalculate trending?" danger={false} confirmLabel="Recalculate" busy={act.busy} onClose={() => setRefresh(false)}
          message="Reads the last hours of posts and rewrites the trending list. New fast-growing tags will be held for a check."
          onConfirm={async () => { const r = await act.run(() => TagSearchApi.refreshTrending(), 'Trending recalculated.'); if (r) { setRefresh(false); reload() } }} />
      )}
    </div>
  )
}
