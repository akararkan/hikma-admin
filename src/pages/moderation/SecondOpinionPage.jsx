import React, { useState } from 'react'
import { SecondOpinionApi } from '../../api'
import { useLoad, useAction, fmtNum, fmtDate } from '../../util'
import { DataTable, Tiles, Tabs, Err, Ok, Note, Field, Select, StatusBadge, Badge, PageIntro, HowTo, Loading, KV, JsonBlock, Id, Confirm } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, Facts, NoInventedNumbers, Meter, useCan, pct } from '../../components/nibras'
import { SURFACES } from './MediaReviewPage'

const STATES = ['PENDING', 'APPROVED', 'HELD', 'REJECTED']
const CATEGORIES = ['SEXUAL', 'DANGEROUS', 'VIOLENCE']
const VERDICTS = [
  { value: 'CONFIRMED', label: 'Confirmed: the model was right' },
  { value: 'FALSE_POSITIVE', label: 'False alarm: the model was wrong' },
  { value: 'NOT_APPLICABLE', label: 'Not applicable' },
]

export default function SecondOpinionPage() {
  const isAdmin = useCan('ADMIN')
  const [tab, setTab] = useState('status')
  return (
    <div>
      <PageIntro
        title="Second opinion (ShieldGemma 2)"
        lead="A second AI checks images for sexual content, dangerous content and violence, and its answer is combined with the first check. People still decide the hard cases."
        bullets={[
          'You can see whether the second checker is on, healthy, and which mode it is in.',
          'You can look at each file the second checker scored, and record whether it was right.',
          'You can re-run the rules on saved scores without calling the model again.',
        ]}
      />
      {!isAdmin && <Callout kind="danger" title="ADMIN only">The server only lets an ADMIN use these screens. Calls will be refused for your role.</Callout>}
      <HowTo steps={[
        'Start on "Status". The mode tells you whether the second checker only records (SHADOW) or really holds files back.',
        'Open "Scored files" and click a row. Use "Record a verdict" to say if the model was right. These labels are how the rules get calibrated later.',
        'Changed a rule? Use "Re-check with saved scores". No model is called. A decision a person already made is kept.',
      ]} />
      <Tabs tabs={[{ id: 'status', label: 'Status and rules' }, { id: 'records', label: 'Scored files' }, { id: 'numbers', label: 'Numbers' }]} active={tab} onChange={setTab} />
      {tab === 'status' && <Status />}
      {tab === 'records' && <Records />}
      {tab === 'numbers' && <Numbers />}
    </div>
  )
}

function Status() {
  const health = useLoad(() => SecondOpinionApi.health(), [])
  const config = useLoad(() => SecondOpinionApi.config(), [])
  const h = health.data
  const c = config.data
  const mode = h?.mode
  return (
    <div>
      <Err e={health.err} /><Loading on={health.loading} />
      {h && (
        <>
          <Callout kind={h.enabled ? 'info' : 'muted'} title={h.enabled ? `Second checker is ON, mode ${mode}` : 'Second checker is OFF'}>
            {!h.enabled && 'The service is switched off in the server settings, so nothing is scored by it. Existing behaviour is unchanged.'}
            {h.enabled && mode === 'SHADOW' && 'SHADOW: it scores files and saves the results, but its answer changes no decision.'}
            {h.enabled && mode === 'ESCALATION' && 'ESCALATION: it only runs when the first check is unsure, on required surfaces, on reported files and on a random sample. Files only the second checker would catch (violence, dangerous) can be missed.'}
            {h.enabled && mode === 'FULL' && 'FULL: it scores every image. Held files are hidden on the public media address until a person decides.'}
          </Callout>
          <Tiles items={[
            { label: 'Switched on', value: h.enabled ? 'yes' : 'no' },
            { label: 'Mode', value: mode },
            { label: 'If it is down', value: h.degradedMode, sub: 'HOLD keeps files private; OPENNSFW_ONLY never approves a file that needed the second checker' },
            { label: 'Taking part right now', value: h.active ? 'yes' : 'no' },
            { label: 'Calls', value: fmtNum(h.stats?.calls) },
            { label: 'Failures', value: fmtNum(h.stats?.failures) },
          ]} />
          {h.service && (<div className="card"><h2>The model service</h2><JsonBlock v={h.service} /></div>)}
          {h.stats && (<div className="card"><h2>Client numbers since the server started</h2><JsonBlock v={h.stats} /></div>)}
        </>
      )}
      <Err e={config.err} />
      {c && (
        <div className="card">
          <h2>Rules in effect</h2>
          <Note>These come from the server settings. Change them there and restart; this page only shows them. Every number is a starting value that must be calibrated on a labelled test set.</Note>
          <KV obj={{ Mode: c.mode, 'Surfaces where the second check is required': (c.requiredSurfaces || []).join(', ') || '—', 'Surfaces that skip it': (c.skipSurfaces || []).join(', ') || '—', 'Share scored in SHADOW': c.shadowSampleRate, 'Random monitoring share': c.monitoringSampleRate }} />
          <h3>Video frames</h3><JsonBlock v={c.video} />
          <h3>How the two answers are combined</h3><JsonBlock v={c.fusion} />
        </div>
      )}
    </div>
  )
}

function Records() {
  const [f, setF] = useState({ state: undefined, surface: undefined, category: undefined, modelsAgree: undefined, modelVersion: '' })
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(null)
  const set = (k, v) => { setPage(0); setF((s) => ({ ...s, [k]: v })) }
  const params = { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')), page, size: 25 }
  const { data, err, loading, reload } = useLoad(() => SecondOpinionApi.list(params), [JSON.stringify(params)])
  const items = data?.items || []
  // This endpoint returns {items,page,size} with no total: offer Back / Next by what we got.
  const hasNext = items.length >= (data?.size || 25)

  const cols = [
    { label: 'File', render: (r) => <Id v={r.assetId} /> },
    { label: 'Where', key: 'surface' },
    { label: 'Type', key: 'kind' },
    { label: 'Gate state', render: (r) => <StatusBadge value={r.state} /> },
    { label: 'Mode then', key: 'mode' },
    { label: 'Held back?', render: (r) => (r.enforcing ? <Badge kind="blue">enforcing</Badge> : <span className="muted">recorded only</span>) },
    { label: 'First check', render: (r) => (r.firstModelScore != null ? Number(r.firstModelScore).toFixed(3) : '—') },
    { label: 'Agree', render: (r) => (r.modelsAgree == null ? <span className="muted">—</span> : <Badge kind={r.modelsAgree ? 'blue' : 'err'}>{r.modelsAgree ? 'yes' : 'no'}</Badge>) },
    { label: 'Flagged for', render: (r) => (r.categories?.length ? r.categories.join(', ') : '—') },
    { label: 'Reported', render: (r) => (r.reported ? '✓' : '') },
    { label: 'Scored', key: 'scannedAt' },
  ]
  return (
    <div className="card">
      <div className="row filters">
        <Field label="Gate state"><Select value={f.state} onChange={(v) => set('state', v)} options={STATES} /></Field>
        <Field label="Where"><Select value={f.surface} onChange={(v) => set('surface', v)} options={SURFACES} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(v) => set('category', v)} options={CATEGORIES} /></Field>
        <Field label="Two checks"><Select value={f.modelsAgree === undefined ? undefined : String(f.modelsAgree)} onChange={(v) => set('modelsAgree', v === undefined ? undefined : v === 'true')} options={[{ value: 'true', label: 'agree' }, { value: 'false', label: 'disagree' }]} /></Field>
        <Field label="Model version contains"><input value={f.modelVersion} onChange={(e) => set('modelVersion', e.target.value)} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
      </div>
      <Err e={err} />
      <DataTable columns={cols} rows={items} loading={loading} rowKey={(r) => r.assetId} onRow={(r) => setOpen(r.assetId)}
        empty="No files have been scored by the second checker yet. If it is OFF this list stays empty." />
      <div className="row pager">
        <button className="small secondary" disabled={page <= 0} onClick={() => setPage(page - 1)}>← Back</button>
        <span>Page {page + 1}</span>
        <button className="small secondary" disabled={!hasNext} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
      <BatchReevaluate onDone={reload} />
      {open && <RecordDetail assetId={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  )
}

function BatchReevaluate({ onDone }) {
  const act = useAction()
  const [confirm, setConfirm] = useState(false)
  const [state, setState] = useState(undefined)
  const [res, setRes] = useState(null)
  const run = async () => {
    const r = await act.run(() => SecondOpinionApi.reevaluateBatch({ state, limit: 200 }), 'Re-check finished.')
    if (r) { setRes(r); setConfirm(false); onDone?.() }
  }
  return (
    <div className="card">
      <h2>Re-check many files with saved scores</h2>
      <Note>Use this after a rule changed. No model is called. Files a person already decided keep the person's decision.</Note>
      <div className="row">
        <Field label="Only files in this gate state"><Select value={state} onChange={setState} options={STATES} /></Field>
        <button disabled={act.busy} onClick={() => { act.clear(); setConfirm(true) }}>Re-check up to 200 files</button>
      </div>
      <Err e={act.err} /><Ok msg={act.ok} />
      {res && <Tiles items={[{ label: 'Changed by the new rules', value: fmtNum(res.applied) }, { label: 'Kept (a person had decided)', value: fmtNum(res.humanDecisionKept) }, { label: 'Failed', value: fmtNum(res.failed) }]} />}
      {confirm && <Confirm title="Re-check these files?" danger={false} confirmLabel="Re-check" busy={act.busy} onClose={() => setConfirm(false)} onConfirm={run}
        message="The current rules are applied to the saved scores of up to 200 files. Some files may become public or be held. This is written to the admin history." />}
    </div>
  )
}

function RecordDetail({ assetId, onClose, onChanged }) {
  const isAdmin = useCan('ADMIN')
  const { data, err, loading, reload } = useLoad(() => SecondOpinionApi.detail(assetId), [assetId])
  const act = useAction()
  const [labelOpen, setLabelOpen] = useState(false)
  const [res, setRes] = useState(null)
  const scores = data?.scores || []

  const reevaluate = async () => {
    const r = await act.run(() => SecondOpinionApi.reevaluate(assetId), 'Re-checked.')
    if (r) { setRes(r); reload(); onChanged?.() }
  }
  const rescan = async () => {
    const r = await act.run(() => SecondOpinionApi.rescan(assetId), 'Scan queued.')
    if (r) { reload(); onChanged?.() }
  }
  const saveLabels = async (v) => {
    const labels = CATEGORIES.filter((c) => v[c]).map((c) => ({ category: c, verdict: v[c] }))
    if (labels.length === 0) throw new Error('Choose a verdict for at least one category.')
    await SecondOpinionApi.labels(assetId, { revision: data.revision, labels })
    act.setOk('Verdict saved.')
    reload(); onChanged?.()
  }

  return (
    <div className="card">
      <div className="card-head"><h2>File <Id v={assetId} /></h2><button className="link" onClick={onClose}>Close ✕</button></div>
      <Err e={err} /><Loading on={loading} /><Err e={act.err} /><Ok msg={act.ok} />
      {data && (
        <>
          <Tiles items={[
            { label: 'Gate state', value: <StatusBadge value={data.state} /> }, { label: 'Mode then', value: data.mode },
            { label: 'Revision', value: data.revision }, { label: 'Decided by', value: data.decidedBy || '—' },
            { label: 'Attempts', value: data.attempts }, { label: 'Rules version', value: data.fusionVersion ?? '—' },
          ]} />
          {data.lastError && <Callout kind="danger" title="Last error">{data.lastError}</Callout>}
          <div className="row">
            <button disabled={!isAdmin || act.busy} onClick={() => setLabelOpen(true)}>Record a verdict</button>
            <button className="secondary" disabled={!isAdmin || act.busy} onClick={reevaluate}>Re-check with saved scores</button>
            <button className="secondary" disabled={!isAdmin || act.busy} onClick={rescan}>Scan again (calls the models)</button>
          </div>
          {res && <Callout kind="info" title={`Re-check result: ${res.decision?.outcome ?? '—'}`}>{res.applied ? 'The new outcome was applied.' : 'Not applied.'} {res.note || ''}<JsonBlock v={res.decision} /></Callout>}
          <h3>Scores</h3>
          {scores.length === 0 ? <div className="empty">No scores saved.</div> : scores.map((s, i) => (
            <Meter key={i} value={s.score} max={1} danger={Number(s.score) >= 0.85}
              label={`${s.model} · ${s.category}${s.frameTMs != null ? ` @ ${(s.frameTMs / 1000).toFixed(1)}s` : ''}`} />
          ))}
          <h3>Human verdicts</h3>
          {(data.reviewLabels || []).length ? <div className="nb-pillrow">{data.reviewLabels.map((l) => <Badge key={l} kind={String(l).endsWith('FALSE_POSITIVE') ? 'err' : 'blue'}>{l}</Badge>)}</div> : <span className="muted">None recorded yet.</span>}
          <h3>How it was decided</h3><JsonBlock v={data.fusion} />
          <h3>Which models ran, and why</h3><JsonBlock v={data.executionPlan} />
          {data.coverage ? (<><h3>Video coverage</h3><JsonBlock v={data.coverage} /></>) : null}
          <Facts rows={[['Created', fmtDate(data.createdAt)], ['Scored', fmtDate(data.scannedAt)], ['Owner', <Id v={data.ownerId} />], ['Review case', data.caseId ? <Id v={data.caseId} /> : null]]} />
        </>
      )}
      {labelOpen && data && (
        <FormModal title="Record a verdict" submitLabel="Save verdict"
          intro="Say whether the model was right for each category you looked at. This changes no decision. It is how the rules are checked and calibrated later."
          fields={CATEGORIES.map((c) => ({ name: c, label: c, type: 'select', options: VERDICTS }))}
          onSubmit={saveLabels} onClose={() => setLabelOpen(false)} />
      )}
    </div>
  )
}

function Numbers() {
  const [days, setDays] = useState(7)
  const { data, err, loading } = useLoad(() => SecondOpinionApi.stats(days), [days])
  const byState = data?.byState || {}
  const labels = data?.reviewLabels || []
  const lat = data?.latencyMs
  return (
    <div>
      <NoInventedNumbers>Agreement, latency and verdict counts are measured from saved rows. Until real traffic and a labelled calibration set exist, treat every percentage as noise.</NoInventedNumbers>
      <div className="row filters"><Field label="Look back (days)"><Select allowEmpty={false} value={String(days)} onChange={(v) => setDays(Number(v))} options={['1', '7', '14', '30', '90']} /></Field></div>
      <Err e={err} /><Loading on={loading} />
      {data && (
        <>
          <Tiles items={[
            { label: 'Files compared by both checks', value: fmtNum(data.compared) },
            { label: 'Agreed', value: fmtNum(data.agreed) }, { label: 'Disagreed', value: fmtNum(data.disagreed) },
            { label: 'Agreement rate', value: pct(data.agreementRate) },
            { label: 'Uncertain files cleared by the second check', value: fmtNum(data.clearedUncertainBySg2) },
            { label: 'Oldest file waiting', value: data.oldestPendingMinutes != null ? `${fmtNum(data.oldestPendingMinutes)} min` : '—' },
            { label: 'Model speed (median)', value: lat ? `${fmtNum(lat.p50)} ms` : '—', sub: lat ? `slowest 5%: ${fmtNum(lat.p95)} ms` : '' },
          ]} />
          <div className="card"><h2>Files by gate state</h2>
            {Object.keys(byState).length === 0 ? <div className="empty">No files in this time window.</div>
              : Object.entries(byState).map(([k, v]) => <Meter key={k} label={k} value={v} max={Math.max(1, ...Object.values(byState).map(Number))} display={fmtNum(v)} />)}
          </div>
          <div className="card"><h2>Verdicts people recorded</h2>
            <DataTable rows={labels} empty="No verdicts recorded yet." columns={[{ label: 'Category', key: 'category' }, { label: 'Verdict', key: 'verdict' }, { label: 'Count', render: (r) => fmtNum(r.count) }]} />
          </div>
        </>
      )}
    </div>
  )
}
