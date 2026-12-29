import React from 'react'
import { Link } from 'react-router-dom'
import { Badge, Note, Tiles, Warn } from '../../components/ui'
import { useTextMod } from './TextModContext.jsx'
import {
  SURFACES, SURFACE_WORDS, PRIORITY_WORDS, TARGET_MINUTES, OVERTURN_STOP, OVERTURN_MIN_SAMPLE, LANG_WORDS, fmtAge, overTarget, overturnReport,
} from './textmodModel.js'

const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`)
const yn = (v) => (v === true ? <Badge kind="green">ready</Badge> : v === false ? <Badge kind="err">not ready</Badge> : <Badge kind="gray">unknown</Badge>)

export default function StatusPanel() {
  const { status, reloadStatus } = useTextMod()
  const rep = overturnReport(status.overturn)
  const stop = rep.filter((r) => r.stop)
  const allOff = SURFACES.every((s) => status.modes[s] === 'off' || status.modes[s] === null)
  return (
    <div>
      <div className="toolbar"><button type="button" className="secondary" onClick={reloadStatus}>Refresh</button><span className="footnote">Settings version {status.configVersion ?? 'none yet'}</span></div>
      {stop.length > 0 ? (
        <Warn>
          <span data-testid="overturn-stop">
            Stop and look: in {stop.map((r) => LANG_WORDS[r.lang] || r.lang).join(', ')} more than 1 in 10 appeals was overturned ({stop.map((r) => `${r.overturned} of ${r.appeals}`).join('; ')}).
            Pause the roll-out for that language (settings page), read the overturned items, and check the calibration before going on (decision D14).
          </span>
        </Warn>
      ) : null}
      {allOff ? <Note>Every place is <strong>off</strong>. Nothing changes for anybody until a lead sets a mode on the <Link to="/moderation/text/config">Settings</Link> tab.</Note> : null}
      <Tiles items={[
        { value: yn(status.modelReady), label: 'First model (scores)' },
        { value: yn(status.guardReady), label: 'Second model (guard)' },
        { value: status.appealsOpen ?? 'n/a', label: 'Appeals waiting', sub: `oldest: ${fmtAge(status.appealsOldestMinutes)} (aim: 72 h)` },
      ]} />

      <div className="card">
        <h2>Mode for each place</h2>
        <div className="table-wrap"><table className="table" data-testid="status-modes">
          <thead><tr><th>Place</th><th>Mode</th></tr></thead>
          <tbody>{SURFACES.map((s) => <tr key={s}><td>{SURFACE_WORDS[s]}</td><td>{status.modes[s] ? <Badge kind={status.modes[s] === 'enforce' ? 'red' : status.modes[s] === 'off' ? 'gray' : 'blue'}>{status.modes[s]}</Badge> : <span className="muted">not reported</span>}</td></tr>)}</tbody>
        </table></div>
      </div>

      <div className="card">
        <h2>How long items have waited</h2>
        <div className="table-wrap"><table className="table" data-testid="status-queue">
          <thead><tr><th>List</th><th>Waiting</th><th>Oldest</th><th>Aim</th></tr></thead>
          <tbody>
            {status.queue.map((q) => (
              <tr key={q.priority}>
                <td>{PRIORITY_WORDS[q.priority]}</td><td>{q.count ?? 'n/a'}</td>
                <td>{fmtAge(q.oldestMinutes)} {overTarget(q.oldestMinutes, TARGET_MINUTES[q.priority]) ? <Badge kind="err">over the aim</Badge> : null}</td>
                <td>{fmtAge(TARGET_MINUTES[q.priority])}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>

      <div className="card">
        <h2>Appeals overturned, by language</h2>
        <p className="footnote">Rule D14: if more than 1 in 10 appeals is overturned in any language, stop and look. A language with fewer than {OVERTURN_MIN_SAMPLE} answered appeals is too small to judge.</p>
        {rep.length === 0 ? <div className="empty">No answered appeals yet.</div> : (
          <div className="table-wrap"><table className="table" data-testid="status-overturn">
            <thead><tr><th>Language</th><th>Answered</th><th>Overturned</th><th>Rate</th><th>Check</th></tr></thead>
            <tbody>{rep.map((r) => (
              <tr key={r.lang}><td>{LANG_WORDS[r.lang] || r.lang}</td><td>{r.appeals}</td><td>{r.overturned}</td><td>{pct(r.rate)}</td>
                <td>{r.stop ? <Badge kind="err">Stop and look (over {OVERTURN_STOP * 100}%)</Badge> : r.enough ? <Badge kind="green">fine</Badge> : <Badge kind="gray">too few to judge</Badge>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  )
}
