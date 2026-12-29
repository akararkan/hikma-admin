import React, { useEffect, useMemo, useState } from 'react'
import { ReleaseApi } from '../../api'
import { useLoad, useAction, fmtDate } from '../../util'
import { DataTable, Err, Ok, Note, Warn, Loading, Confirm } from '../../components/ui'
import { parsePolicy, parseVersion } from '../../lib/update/update.js'
import {
  LANG_INFO, LIMITS, CACHE_MINUTES, HEADER_WARNING,
  defaultForm, policyToForm, validateForm, formWarnings, diffPolicy, isFirstWrite, loadedIsBehind, nextMinMsOf, isoUtc, inDaysInput,
  stopEverythingPlan, whatPeopleSee, previewNotes, describeServerError, serverCode, explainCode,
} from './releaseModel.js'

/* Every string from the server (policy, notes, audit rows, error messages) is rendered as a text node. Nothing in this folder
   builds HTML, and notes are plain text by rule (docs/update/BRIEF.md 5.8). */

/** A form row with an error state and a help line. */
function Row({ label, help, bad, children, wide }) {
  return (
    <label className={`field${bad ? ' has-error' : ''}${wide ? ' rel-wide' : ''}`}>
      <span>{label}</span>
      {children}
      {help ? <span className="help">{help}</span> : null}
    </label>
  )
}

function ServerError({ e }) {
  if (!e) return null
  const code = e.status === 400 ? serverCode(e) : null
  return (
    <div className="banner error" role="alert">
      {describeServerError(e)}{code ? <> <code>{code}</code></> : null}
    </div>
  )
}

function Level({ level }) {
  const kind = level === 'force' ? 'err' : level === 'soft' ? 'red' : level === 'nudge' ? 'blue' : 'gray'
  return <span className={`badge ${kind}`}>{level}</span>
}

function NotesEditor({ lang, value, onChange }) {
  const p = useMemo(() => previewNotes(value), [value])
  return (
    <div className="rel-notes">
      <label className="field">
        <span>{lang.label}</span>
        <textarea rows={5} dir={lang.dir} lang={lang.id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={`One line per point, up to ${LIMITS.noteLines} lines of ${LIMITS.noteChars} characters`} />
      </label>
      <div className="rel-preview" aria-live="polite">
        <div className="rel-preview-head"><b>People see</b> <span className="muted">{p.kept.length}/{LIMITS.noteLines} lines, plain text</span></div>
        {p.kept.length === 0
          ? <div className="muted">Nothing for this language.</div>
          : <ul dir={lang.dir} lang={lang.id}>
            {p.kept.map((l, i) => (
              <li key={i}>
                <span>{l.clean}</span>
                {l.changed ? <span className="badge gray" title="Spaces, control or invisible characters were cleaned">cleaned</span> : null}
                {l.cut ? <span className="badge err">cut at {LIMITS.noteChars}</span> : null}
              </li>
            ))}
          </ul>}
        {p.dropped > 0 ? <div className="rel-bad">{p.dropped} more {p.dropped === 1 ? 'line is' : 'lines are'} dropped (the limit is {LIMITS.noteLines}).</div> : null}
      </div>
    </div>
  )
}

function Summary({ validation, platform, saved }) {
  const [sample, setSample] = useState({ version: '', os: '' })
  const result = useMemo(() => (validation?.ok ? whatPeopleSee(validation.policy, platform, sample, Date.now()) : null), [validation, platform, sample])
  return (
    <div className="card">
      <h2>What will people see?</h2>
      <p className="muted">Type the version a person has installed. The answers use the policy in the form above (even before you save it) and the same rules the app and the server use. They assume the new version is live in the store.</p>
      <div className="form-grid">
        <Row label="Installed version" help={`For example ${saved?.minSupported && saved.minSupported !== '0' ? saved.minSupported : '1.9.0'}`}>
          <input value={sample.version} onChange={(e) => setSample({ ...sample, version: e.target.value })} placeholder="1.9.0" inputMode="decimal" />
        </Row>
        <Row label="Phone OS release (optional)" help="For example 14 or 17.2">
          <input value={sample.os} onChange={(e) => setSample({ ...sample, os: e.target.value })} placeholder="14" inputMode="decimal" />
        </Row>
      </div>
      {!validation?.ok ? <Note>Fix the error above first: the answers need a valid policy.</Note> : null}
      {result && !result.ok ? <Note>{result.message}</Note> : null}
      {result?.ok ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Who</th><th>Level</th><th>What happens</th></tr></thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td><Level level={r.level} /></td>
                    <td>{r.headline}<div className="muted">{r.reason}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="footnote">
            The server, when its 426 gate is switched on: with the version header <b>{result.gate.withHeader}</b>; without the header <b>{result.gate.noHeader}</b>.
          </p>
        </>
      ) : null}
    </div>
  )
}

function AuditTable({ audit }) {
  const rows = Array.isArray(audit.data) ? audit.data : []
  return (
    <div className="card">
      <div className="card-head">
        <h2>Change history</h2>
        <button className="small secondary" onClick={audit.reload}>Refresh</button>
      </div>
      <p className="muted">Every save is written down: who, when and what changed. Newest first (last 50).</p>
      <Err e={audit.err && audit.err.status !== 403 ? audit.err : null} />
      {audit.err?.status === 403 ? <Warn>{describeServerError(audit.err)}</Warn> : null}
      <DataTable
        loading={audit.loading}
        rows={rows}
        empty="No changes yet."
        rowKey={(r) => r.id}
        columns={[
          { key: 'changedAt', label: 'When', render: (r) => <span className="mono">{fmtDate(r.changedAt)}</span> },
          { key: 'changedBy', label: 'Who', render: (r) => String(r.changedBy ?? '') },
          {
            key: 'what', label: 'What changed', render: (r) => {
              const d = diffPolicy(r.before, r.after)
              return (
                <div>
                  {isFirstWrite(r) ? <div><b>First policy saved</b></div> : null}
                  {d.length === 0 ? <span className="muted">Saved again with no change.</span> : (
                    <ul className="rel-diff">
                      {d.map((x) => <li key={x.field}><b>{x.label}:</b> <span className="rel-from">{x.from}</span> → <span className="rel-to">{x.to}</span></li>)}
                    </ul>
                  )}
                </div>
              )
            },
          },
        ]}
      />
    </div>
  )
}

export default function PlatformPanel({ platform, label }) {
  const load = useLoad(() => ReleaseApi.get(platform), [platform])
  const audit = useLoad(() => ReleaseApi.audit(platform, 50), [platform])
  const [form, setForm] = useState(null)       // null until a policy is loaded or created
  const [saved, setSaved] = useState(null)     // the policy known to be on the server (parsed), null for a new one
  const [badCode, setBadCode] = useState(null) // the server's policy failed our own parser
  const [createVersion, setCreateVersion] = useState('')
  const [confirmStop, setConfirmStop] = useState(false)
  const save = useAction()
  const stop = useAction()

  useEffect(() => {
    if (load.data == null) return
    const r = parsePolicy(load.data, platform)
    if (r.ok) { setSaved(r.value); setForm(policyToForm(r.value)); setBadCode(null) } else setBadCode(r.code)
  }, [load.data, platform])

  const noPolicy = load.err?.status === 404 && serverCode(load.err) === 'no_policy'
  const validation = useMemo(() => (form ? validateForm(form, platform) : null), [form, platform])
  const dirty = form ? (saved ? JSON.stringify(form) !== JSON.stringify(policyToForm(saved)) : true) : false
  const changes = validation?.ok ? diffPolicy(saved, validation.payload) : []
  const warnings = form ? formWarnings(form, platform, { saved }) : []
  const behind = loadedIsBehind(load.data, audit.data, platform)
  const bad = (field) => validation && !validation.ok && validation.field === field
  const patch = (p) => setForm((f) => ({ ...f, ...p }))
  const nextMs = form ? nextMinMsOf(form) : null
  const nextOk = typeof nextMs === 'number' && Number.isFinite(nextMs) && parseVersion((form?.nextMinVersion || '').trim()) !== null

  const adopt = (res) => {
    const r = parsePolicy(res, platform)
    if (r.ok) { setSaved(r.value); setForm(policyToForm(r.value)); setBadCode(null) } else load.reload()
    audit.reload()
  }
  const doSave = () => save.run(async () => { adopt(await ReleaseApi.save(platform, validation.payload)) }, `Saved. People get it within about ${CACHE_MINUTES} minutes (the cache time).`)
  const plan = saved ? stopEverythingPlan(saved) : null
  const doStop = async () => {
    const done = await stop.run(async () => { adopt(await ReleaseApi.save(platform, plan.payload)); return true }, 'Stopped. Rollout is 0 and every prompt rule is cleared.')
    if (done) setConfirmStop(false)
  }

  /* ---- loading, error, no policy ---- */
  if (!form) {
    return (
      <div>
        <Loading on={load.loading} />
        {!load.loading && load.err && !noPolicy ? (
          <div className="card">
            <Err e={load.err} />
            <button className="small secondary" onClick={load.reload}>Try again</button>
          </div>
        ) : null}
        {badCode ? (
          <div className="card">
            <Warn>The policy on the server does not pass the checks ({badCode}): {explainCode(badCode)} The apps ignore it and keep the last good one.</Warn>
            <p className="muted">You can write a new one below. It replaces the broken one when you save.</p>
          </div>
        ) : null}
        {noPolicy || badCode ? (
          <div className="card">
            <h2>{noPolicy ? 'No policy yet' : 'Start a new policy'}</h2>
            <p className="muted">{noPolicy ? `${label} has no release policy, so the apps keep what they have and nobody is asked to update.` : null} A new policy starts safe: latest and minimum supported are the same version, nobody is in the rollout (0%), nothing is recommended, nothing is blocked.</p>
            <div className="row">
              <label className="field">
                <span>Version that is live in the {label === 'iOS' ? 'App Store' : 'Google Play store'} now</span>
                <input value={createVersion} onChange={(e) => setCreateVersion(e.target.value)} placeholder="1.0.0" inputMode="decimal" />
              </label>
              <button disabled={!parseVersion(createVersion.trim())} onClick={() => { setSaved(null); setForm(defaultForm(createVersion)) }}>Create</button>
            </div>
            {createVersion.trim() !== '' && !parseVersion(createVersion.trim()) ? <p className="rel-bad">{explainCode('latest')}</p> : null}
          </div>
        ) : null}
        <AuditTable audit={audit} />
      </div>
    )
  }

  return (
    <div className="stack">
      {!saved ? <Note>This is a new policy for {label}. Nothing is saved until you press Create policy.</Note> : null}
      {behind ? <Warn>The change history has a newer change than the policy loaded here (the public copy can lag by a few minutes). Reload before you edit, or you may undo someone else's change.</Warn> : null}

      <div className="card">
        <div className="card-head">
          <h2>{label} policy</h2>
          <button className="small secondary" onClick={() => { load.reload(); audit.reload() }} title="Reads the policy again and drops what you typed">Reload (drops edits)</button>
        </div>
        <p className="muted">The apps read this about every few hours. A change is live within about {CACHE_MINUTES} minutes.</p>

        <h3>Versions</h3>
        <div className="form-grid">
          <Row label="Latest" bad={bad('latest')} help="The newest version that is live in the store.">
            <input value={form.latest} onChange={(e) => patch({ latest: e.target.value })} placeholder="2.1.0" inputMode="decimal" aria-invalid={bad('latest')} />
          </Row>
          <Row label="Recommended" bad={bad('recommended')} help="Below this the person sees the soft sheet instead of a quiet line in Settings. Empty = none.">
            <input value={form.recommended} onChange={(e) => patch({ recommended: e.target.value })} placeholder="(empty)" inputMode="decimal" aria-invalid={bad('recommended')} />
          </Row>
          <Row label="Minimum supported" bad={bad('minSupported')} help="Below this the person must update (force). 0 = nobody.">
            <input value={form.minSupported} onChange={(e) => patch({ minSupported: e.target.value })} placeholder="1.8.0" inputMode="decimal" aria-invalid={bad('minSupported')} />
          </Row>
          <Row label="Minimum OS" bad={bad('minOs')} help="The oldest OS release the latest build runs on (14, 17.2). Not an Android API level. Empty = no limit.">
            <input value={form.minOs} onChange={(e) => patch({ minOs: e.target.value })} placeholder="(empty)" inputMode="decimal" aria-invalid={bad('minOs')} />
          </Row>
        </div>

        <h3>Blocked versions</h3>
        <Row label={`Blocked list (${String(form.blocked).split(/[\s,;]+/).filter(Boolean).length} of ${LIMITS.blocked})`} bad={bad('blocked')} help="A bad release: its exact version is forced to update even above the minimum, and the server refuses it with 426. One version per line, each older than latest.">
          <textarea rows={3} value={form.blocked} onChange={(e) => patch({ blocked: e.target.value })} placeholder="2.0.3" spellCheck={false} aria-invalid={bad('blocked')} />
        </Row>

        <h3>Next minimum (a deadline)</h3>
        <div className="form-grid">
          <Row label="Version" bad={bad('nextMin')} help="Versions below this are forced after the date.">
            <input value={form.nextMinVersion} onChange={(e) => patch({ nextMinVersion: e.target.value })} placeholder="1.9.0" inputMode="decimal" aria-invalid={bad('nextMin')} />
          </Row>
          <Row label="Date and time (your own time zone)" bad={bad('nextMin')}>
            <input type="datetime-local" value={form.nextMinAfter} onChange={(e) => patch({ nextMinAfter: e.target.value })} aria-invalid={bad('nextMin')} />
          </Row>
        </div>
        <div className="row snug mt-2">
          <button type="button" className="small secondary" onClick={() => patch({ nextMinAfter: inDaysInput(14, Date.now()), nextMinMs: null })}>Set to 14 days from now</button>
          <button type="button" className="small secondary" disabled={!form.nextMinAfter && !form.nextMinVersion} onClick={() => patch({ nextMinAfter: '', nextMinVersion: '', nextMinMs: null })}>Clear</button>
        </div>
        {nextOk ? (
          <p className="rel-deadline">
            {nextMs > Date.now()
              ? <>Soft with a deadline until <b>{isoUtc(nextMs)}</b>, then force for versions below <b>{form.nextMinVersion.trim()}</b>.</>
              : <>The date has passed: versions below <b>{form.nextMinVersion.trim()}</b> are forced.</>}
            {' '}<span className="muted">Saved as <span className="mono">{nextMs}</span> (epoch milliseconds).</span>
          </p>
        ) : <p className="muted">Leave both empty for no deadline. A pre-announced deadline shows a soft sheet first, then forces on the date.</p>}

        <h3>Rollout</h3>
        <div className="row">
          <input type="range" min={0} max={100} step={1} aria-label="Rollout percent" className="rel-range"
            value={/^\d{1,3}$/.test(form.rolloutPercent) ? Math.min(100, Number(form.rolloutPercent)) : 0}
            onChange={(e) => patch({ rolloutPercent: e.target.value })} />
          <label className={`field${bad('rollout') ? ' has-error' : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <input className="rel-num" inputMode="numeric" value={form.rolloutPercent} onChange={(e) => patch({ rolloutPercent: e.target.value })} aria-label="Rollout percent (number)" aria-invalid={bad('rollout')} />
            <span>% of installs</span>
          </label>
        </div>
        <p className="muted">How many installs hear about an ordinary update. It never applies to force: a forced version is forced for everyone.</p>

        <h3>Server</h3>
        <label className="field">
          <input type="checkbox" checked={form.requireVersionHeader} onChange={(e) => patch({ requireVersionHeader: e.target.checked })} />
          <span>Require the version header (X-App-Version)</span>
        </label>
        {form.requireVersionHeader ? <Warn>{HEADER_WARNING}</Warn> : <p className="muted">Off. Requests without the version header are served as before.</p>}

        <h3>What is new (plain text)</h3>
        <p className="muted">Up to {LIMITS.noteLines} lines of {LIMITS.noteChars} characters per language. No HTML, no links, no Markdown: invisible and control characters are removed. A missing language falls back to English.</p>
        <div className="rel-notes-grid">
          {LANG_INFO.map((l) => (
            <NotesEditor key={l.id} lang={l} value={form.notes[l.id]} onChange={(v) => patch({ notes: { ...form.notes, [l.id]: v } })} />
          ))}
        </div>
      </div>

      <Summary validation={validation} platform={platform} saved={saved} />

      <div className="card sticky-cta">
        {validation && !validation.ok ? (
          <div className="banner error" role="alert"><b>Not valid:</b> {validation.message} <code>{validation.code}</code></div>
        ) : null}
        {warnings.length > 0 ? <Warn><ul className="rel-list">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></Warn> : null}
        {validation?.ok && dirty ? (
          <div className="rel-changes">
            <b>{saved ? 'Changes not saved yet' : 'The new policy'}</b>
            {changes.length === 0 ? <span className="muted"> none</span> : (
              <ul className="rel-diff">{changes.map((x) => <li key={x.field}><b>{x.label}:</b> <span className="rel-from">{x.from}</span> → <span className="rel-to">{x.to}</span></li>)}</ul>
            )}
          </div>
        ) : null}
        <ServerError e={save.err} />
        <Ok msg={save.ok} />
        <div className="row">
          <button disabled={!validation?.ok || !dirty || save.busy} onClick={doSave}>{save.busy ? 'Saving…' : saved ? 'Save policy' : 'Create policy'}</button>
          {saved && dirty ? <button className="secondary" onClick={() => { setForm(policyToForm(saved)); save.clear() }}>Undo my edits</button> : null}
          {!dirty && saved ? <span className="muted">Nothing to save.</span> : null}
        </div>
      </div>

      <AuditTable audit={audit} />

      {saved ? (
        <div className="card rel-danger">
          <h2>Stop everything</h2>
          <p>The emergency brake for {label} (playbook step 10). It sets rollout to 0 and clears recommended, the next minimum and the blocked list, and sets the minimum supported version to 0. Nobody is asked to update and nobody is forced. It takes effect within about {CACHE_MINUTES} minutes, or at once after a CDN purge.</p>
          <ServerError e={stop.err} />
          <Ok msg={stop.ok} />
          <button className="danger" disabled={stop.busy} onClick={() => { stop.clear(); setConfirmStop(true) }}>Stop everything on {label}…</button>
        </div>
      ) : null}

      {confirmStop && plan ? (
        <Confirm
          title={`Stop everything on ${label}?`}
          confirmLabel="Stop everything"
          busy={stop.busy}
          onClose={() => setConfirmStop(false)}
          onConfirm={doStop}
          message={(
            <div className="stack">
              <p>This saves the policy now. It starts from the <b>saved</b> policy{dirty ? ' (what you typed but did not save is thrown away)' : ''}.</p>
              {plan.changes.length === 0
                ? <Note>Everything is already stopped. Saving changes nothing.</Note>
                : <ul className="rel-diff">{plan.changes.map((x) => <li key={x.field}><b>{x.label}:</b> <span className="rel-from">{x.from}</span> → <span className="rel-to">{x.to}</span></li>)}</ul>}
              <p className="muted">These stay as they are: {plan.stays.map((s) => `${s.label} ${s.value}`).join(', ')}, and the notes.</p>
              {plan.headerStillOn ? <Warn>Require version header is on and stays on: requests without the header are still refused with 426. Switch it off yourself if that is not what you want.</Warn> : null}
              <ServerError e={stop.err} />
            </div>
          )}
        />
      ) : null}
    </div>
  )
}
