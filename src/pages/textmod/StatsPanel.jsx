import React, { useEffect, useState } from 'react'
import { TextModApi } from '../../api'
import { Field, Note, SeriesBars, Select, Tiles } from '../../components/ui'
import { Problem } from './common.jsx'
import { ACTIONS, ACTION_WORDS, LANG_WORDS, normalizeStats, pivot } from './textmodModel.js'

function Grid({ title, data, rowLabel, colWords = (c) => c }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {data.rows.length === 0 ? <div className="empty">No decisions in this period.</div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{rowLabel}</th>{data.cols.map((c) => <th key={c}>{colWords(c)}</th>)}<th>Total</th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.key}><td>{LANG_WORDS[r.key] || r.key}</td>{r.cells.map((n, i) => <td key={i}>{n.toLocaleString('en-US')}</td>)}<td><strong>{r.total.toLocaleString('en-US')}</strong></td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  )
}

/* Counts only. The server sends no text here, and the page keeps only week, language, action, place and count. */
export default function StatsPanel() {
  const [weeks, setWeeks] = useState('8')
  const [data, setData] = useState(null); const [err, setErr] = useState(null); const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true); setErr(null)
    TextModApi.stats({ weeks }).then((d) => { if (live) setData(normalizeStats(d)) }).catch((e) => { if (live) { setErr(e); setData(null) } }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [weeks])
  const rows = data?.rows || []
  const ordered = pivot(rows, 'lang', 'action', ACTIONS)
  const byWeek = pivot(rows, 'week', 'action', ACTIONS)
  const weekTotals = Object.fromEntries(byWeek.rows.map((r) => [r.key, r.total]))
  const total = rows.reduce((n, r) => n + r.count, 0)
  const acted = rows.filter((r) => ['limit', 'hold', 'block', 'escalate'].includes(r.action)).reduce((n, r) => n + r.count, 0)
  return (
    <div>
      <Note>Counts only: how many decisions per language, action and week. This page never shows, and the server never sends, any text.</Note>
      <div className="filters">
        <Field label="Period"><Select allowEmpty={false} value={weeks} onChange={setWeeks} options={[{ value: '4', label: 'Last 4 weeks' }, { value: '8', label: 'Last 8 weeks' }, { value: '26', label: 'Last 26 weeks' }]} /></Field>
      </div>
      <Problem err={err} what="the numbers" />
      {loading && !data ? <div className="empty loading"><span className="spinner" />Loading…</div> : null}
      {data ? (
        <>
          <Tiles items={[{ value: total.toLocaleString('en-US'), label: 'Decisions' }, { value: acted.toLocaleString('en-US'), label: 'Limited, held, blocked or escalated' }]} />
          <Grid title="By language and action" data={ordered} rowLabel="Language" colWords={(a) => ACTION_WORDS[a] || a} />
          <div className="card"><h2>By week</h2>{byWeek.rows.length ? <SeriesBars series={weekTotals} /> : <div className="empty">No decisions in this period.</div>}</div>
          <Grid title="By week and action" data={byWeek} rowLabel="Week" colWords={(a) => ACTION_WORDS[a] || a} />
        </>
      ) : null}
    </div>
  )
}
