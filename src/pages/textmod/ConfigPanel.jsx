import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TextModApi } from '../../api'
import { Confirm, Field, Note, Ok, Select, Warn } from '../../components/ui'
import { Problem, when } from './common.jsx'
import {
  SURFACES, SURFACE_WORDS, MODES, MODE_WORDS, PROFILES, COVERAGES, BANDS, COVERAGE, LANG_WORDS, STOP_SECONDS, STRIKE_DAYS,
  configToForm, validateSettings, thresholdsChanged, DEFAULT_THRESHOLDS,
} from './textmodModel.js'

const PROFILE_WORDS = { identity: 'Names and tags (strict)', public: 'Public text (posts, comments, bio)', private: 'Private chat (light)', search: 'Search' }
const COVERAGE_WORDS = {
  strong: `Strong (${Object.keys(COVERAGE).filter((l) => COVERAGE[l] === 'strong').join(', ')})`,
  medium: `Medium (${Object.keys(COVERAGE).filter((l) => COVERAGE[l] === 'medium').join(', ')})`,
  none: `Not covered (${Object.keys(COVERAGE).filter((l) => COVERAGE[l] === 'none').join(', ')})`,
}

export default function ConfigPanel() {
  const [cfg, setCfg] = useState(null)
  const [form, setForm] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [loading, setLoading] = useState(true)
  const [calibrated, setCalibrated] = useState(false)
  const [errors, setErrors] = useState([])
  const [saveErr, setSaveErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [okMsg, setOkMsg] = useState(null)
  const [stopOpen, setStopOpen] = useState(false)
  const [stopped, setStopped] = useState(null)

  const load = async () => {
    setLoading(true); setLoadErr(null)
    try { const d = await TextModApi.config(); setCfg(d || {}); setForm(configToForm(d || {})); setCalibrated(false); setErrors([]) } catch (e) { setLoadErr(e) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const setSurface = (s, k, v) => setForm((f) => ({ ...f, surfaces: { ...f.surfaces, [s]: { ...f.surfaces[s], [k]: v } } }))
  const setBand = (p, c, b, v) => setForm((f) => ({ ...f, thresholds: { ...f.thresholds, [p]: { ...f.thresholds[p], [c]: { ...f.thresholds[p][c], [b]: v } } } }))

  const save = async () => {
    setOkMsg(null); setSaveErr(null)
    const v = validateSettings(form, { calibrated })
    setErrors(v.ok ? [] : v.errors)
    if (!v.ok) return
    setBusy(true)
    try {
      const saved = await TextModApi.putConfig({ expectedVersion: cfg?.configVersion ?? null, ...v.payload })
      setOkMsg(`Saved${saved?.configVersion != null ? ` as version ${saved.configVersion}` : ''}. The apps pick it up within about 60 seconds.`)
      await load()
    } catch (e) { setSaveErr(e) } finally { setBusy(false) }
  }
  const stop = async () => {
    setBusy(true); setSaveErr(null)
    try { const a = await TextModApi.stopEverything({ reason: 'stop everything button' }); setStopped(a || {}); setStopOpen(false); await load() } catch (e) { setSaveErr(e); setStopOpen(false) } finally { setBusy(false) }
  }

  if (loading && !form) return <div className="empty loading"><span className="spinner" />Loading…</div>
  if (loadErr) return <Problem err={loadErr} what="the settings" />
  if (!form) return null
  const touched = calibrated ? false : thresholdsChanged(form.thresholds, cfg?.thresholds || DEFAULT_THRESHOLDS)
  const fieldErr = (f) => errors.filter((e) => e.field === f || e.field.startsWith(f + '.'))
  const history = Array.isArray(cfg?.history) ? cfg.history : []

  return (
    <div>
      <div className="card nb-tm-stop">
        <div className="card-head"><h2>Stop everything</h2></div>
        <p>One click puts <strong>every</strong> surface on <code>lexicon_only</code>: only the word list acts, the model does nothing. It takes effect within {STOP_SECONDS} seconds. Use it when something is going wrong, then look.</p>
        <button type="button" className="danger" disabled={busy} onClick={() => setStopOpen(true)}>Stop everything</button>
        {stopped ? <div className="banner ok" role="status" data-testid="stopped">Done. Every surface is on lexicon_only. This takes effect within {STOP_SECONDS} seconds, not at once.</div> : null}
      </div>
      {stopOpen ? (
        <Confirm
          title="Stop everything?"
          message={<span>Every surface goes to <code>lexicon_only</code>. The model stops acting; the word list keeps acting. <strong>It takes effect within {STOP_SECONDS} seconds.</strong> You can set the modes back below.</span>}
          requireText="STOP"
          confirmLabel="Stop everything"
          busy={busy}
          onConfirm={stop}
          onClose={() => setStopOpen(false)}
        />
      ) : null}

      <div className="card">
        <div className="card-head"><h2>Settings</h2><span className="footnote" data-testid="config-version">Version {cfg?.configVersion ?? 'none yet'}{cfg?.updatedAt ? `, ${when(cfg.updatedAt)}` : ''}{cfg?.updatedBy ? `, by ${cfg.updatedBy}` : ''}</span></div>
        <Note>Everything starts <strong>off</strong>. Suggested order: shadow for at least 2 weeks, calibrate, staff only, then 10%, 50%, 100% a day or more apart, then names, chat and search. If more than 1 in 10 appeals in any language is overturned, stop and look.</Note>
        <h3>Mode and rollout for each place</h3>
        <div className="table-wrap">
          <table className="table" data-testid="modes-table">
            <thead><tr><th>Place</th><th>Mode</th><th>Percent of people</th></tr></thead>
            <tbody>
              {SURFACES.map((s) => (
                <tr key={s}>
                  <td>{SURFACE_WORDS[s]}<div className="footnote"><code>{s}</code></div></td>
                  <td><select aria-label={`Mode for ${SURFACE_WORDS[s]}`} value={form.surfaces[s].mode} onChange={(e) => setSurface(s, 'mode', e.target.value)} title={MODE_WORDS[form.surfaces[s].mode]}>{MODES.map((m) => <option key={m} value={m}>{m}</option>)}</select></td>
                  <td><input aria-label={`Percent for ${SURFACE_WORDS[s]}`} type="number" min="0" max="100" step="1" value={form.surfaces[s].rolloutPercent} onChange={(e) => setSurface(s, 'rolloutPercent', e.target.value)} style={{ width: 90 }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="kv nb-tm-modehelp">{MODES.map((m) => <React.Fragment key={m}><dt>{m}</dt><dd>{MODE_WORDS[m]}</dd></React.Fragment>)}</dl>
        <p className="footnote">The percent is a stable bucket by account, so the same people stay in. Staff are always in.</p>
        {fieldErr('surface').map((e, i) => <div className="banner error" key={i}>{e.message}</div>)}

        <h3>Strikes and the second model</h3>
        <div className="filters">
          <Field label={`Strike lasts (days, ${STRIKE_DAYS.min} to ${STRIKE_DAYS.max})`}><input type="number" min={STRIKE_DAYS.min} max={STRIKE_DAYS.max} value={form.strikeDays} onChange={(e) => setForm({ ...form, strikeDays: e.target.value })} style={{ width: 110 }} /></Field>
          <Field label="Second model starts from (0 to 1)"><input type="number" min="0" max="1" step="0.05" value={form.guardFrom} onChange={(e) => setForm({ ...form, guardFrom: e.target.value })} style={{ width: 110 }} /></Field>
          <Field label="Ask the second model for every language the first does not cover"><input type="checkbox" checked={form.guardAllUncovered} onChange={(e) => setForm({ ...form, guardAllUncovered: e.target.checked })} /></Field>
        </div>
        {fieldErr('strikeDays').concat(fieldErr('guardFrom')).map((e, i) => <div className="banner error" key={i}>{e.message}</div>)}
        <p className="footnote">If the second model is too noisy in Kurdish, raise "starts from" or untick the box. Never lower the hold floor.</p>

        <h3>Thresholds</h3>
        <label className="check-row">
          <input type="checkbox" checked={calibrated} onChange={(e) => setCalibrated(e.target.checked)} data-testid="calibrated" />
          <span><strong>I have a calibration report</strong> that supports changing these numbers (gold set labelled by two native reviewers, precision and counts per band, BRIEF 5.6). Without this tick the numbers below are read-only and are not sent.</span>
        </label>
        {calibrated ? <Warn>Wrong numbers can block people unfairly or let harm through. Each band must be higher than the one before; an empty box switches that band off. Kurdish bands stay off unless the report proves them.</Warn> : null}
        {!calibrated && touched ? <div className="banner note">The numbers on screen differ from the saved ones, but they will not be sent. Tick the box to change them.</div> : null}
        <div className="table-wrap">
          <table className="table nb-tm-thresholds" data-testid="thresholds-table">
            <thead><tr><th>Where</th><th>How well the model knows the language</th>{BANDS.map((b) => <th key={b}>{b}</th>)}</tr></thead>
            <tbody>
              {PROFILES.map((p) => COVERAGES.map((c, ci) => (
                <tr key={`${p}-${c}`}>
                  {ci === 0 ? <td rowSpan={COVERAGES.length}>{PROFILE_WORDS[p]}</td> : null}
                  <td>{COVERAGE_WORDS[c]}</td>
                  {BANDS.map((b) => (
                    <td key={b}>
                      <input
                        aria-label={`${PROFILE_WORDS[p]}, ${c}, ${b}`} inputMode="decimal" value={form.thresholds[p][c][b]} readOnly={!calibrated}
                        disabled={!calibrated} onChange={(e) => setBand(p, c, b, e.target.value)} placeholder="off" style={{ width: 76 }}
                      />
                    </td>
                  ))}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
        {fieldErr('thresholds').map((e, i) => <div className="banner error" role="alert" key={i}>{e.message}</div>)}
        <p className="footnote">Languages: {['en', 'ar', 'ckb', 'kmr'].map((l) => LANG_WORDS[l]).join(', ')}. The same rules as the server's <code>validateThresholds</code>; the server checks again.</p>

        <Problem err={saveErr} what="saving the settings" />
        <Ok msg={okMsg} />
        <div className="toolbar"><button type="button" disabled={busy} onClick={save}>Save settings</button><button type="button" className="secondary" disabled={busy} onClick={load}>Discard changes</button></div>
      </div>

      <div className="card">
        <h2>History</h2>
        {history.length === 0 ? <p className="footnote">The server sent no version list. Every change is also in <Link to="/logs/audit">Admin action history</Link>.</p> : (
          <div className="table-wrap"><table className="table" data-testid="history-table">
            <thead><tr><th>Version</th><th>When</th><th>Who</th><th>What changed</th></tr></thead>
            <tbody>{history.map((h, i) => <tr key={h.version ?? i}><td>{h.version}</td><td>{when(h.at || h.createdAt)}</td><td>{h.by || h.actor}</td><td>{h.summary || h.change || ''}</td></tr>)}</tbody>
          </table></div>
        )}
      </div>
    </div>
  )
}
