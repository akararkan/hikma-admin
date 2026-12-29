import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, fmtNum } from '../../../util'
import { DataTable, Err, Tiles, Field, Select, Loading } from '../../../components/ui'
import { NoInventedNumbers, pct } from '../../../components/nibras'

/** Where search fails and how people behave. Aggregates only — the server keeps raw queries for a limited time. */
export default function QualityTab() {
  const [days, setDays] = useState('7')
  const { data: d, err, loading, reload } = useLoad(() => TagSearchApi.quality(Number(days)), [days])
  const none = d && Number(d.searches) === 0
  return (
    <div>
      <NoInventedNumbers>
        {d?.note || 'Aggregates only; raw queries are kept for a limited time. Rates mean something only with real traffic.'} With few searches, every rate below is noise.
      </NoInventedNumbers>
      <div className="filters">
        <Field label="Look back"><Select allowEmpty={false} value={days} onChange={setDays} options={[{ value: '1', label: 'Last day' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }]} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
      </div>
      <Err e={err} /><Loading on={loading} />
      {d && (
        <>
          <Tiles items={[
            { label: 'Searches', value: fmtNum(d.searches) },
            { label: 'Found nothing', value: pct(d.zeroResultRate), sub: 'share of searches with no result' },
            { label: 'Searched again within a minute', value: pct(d.reformulationRate), sub: 'same person, different words' },
            { label: 'Clicked a result', value: pct(d.clickThroughRate), sub: 'clicks per result shown' },
            { label: 'Gave up', value: pct(d.abandonmentRate), sub: 'saw results, clicked none' },
            { label: 'Average click position', value: d.meanClickPosition == null ? '—' : d.meanClickPosition, sub: 'lower = answer near the top' },
          ]} />
          {none && <div className="empty">No searches were recorded in this window yet.</div>}
          <div className="grid2">
            <div className="card">
              <h2>Searches that found nothing</h2>
              <p className="muted">Good places to add a spelling, a translation or a tag.</p>
              <DataTable
                columns={[{ label: 'Search', render: (r) => <span dir="auto">{r.query}</span> }, { key: 'language', label: 'Language' }, { label: 'Times', render: (r) => fmtNum(r.searches) }]}
                rows={d.zeroResultQueries || []}
                rowKey={(r) => `${r.query}|${r.language}`}
                empty="Nothing here — every search found something."
              />
            </div>
            <div className="card">
              <h2>Most common searches</h2>
              <DataTable
                columns={[{ label: 'Search', render: (r) => <span dir="auto">{r.query}</span> }, { label: 'Times', render: (r) => fmtNum(r.searches) }, { label: 'Different people', render: (r) => fmtNum(r.users) }]}
                rows={d.topQueries || []}
                rowKey={(r) => r.query}
                empty="No searches yet."
              />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
