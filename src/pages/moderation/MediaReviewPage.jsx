import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MediaWorkflowApi } from '../../api'
import { useLoad, useAction, fmtNum } from '../../util'
import { DataTable, Pager, Tiles, Tabs, Err, Ok, Note, Field, Select, StatusBadge, Badge, PageIntro, HowTo, Loading, Id, Confirm } from '../../components/ui'
import { Callout, NoInventedNumbers, Meter, useCan, pct, fmtSecs, fmtMinutes } from '../../components/nibras'

/* The wire enums never change; only the labels are plain English. */
const STATUS_OPTIONS = [
  { value: 'REVIEW', label: 'Waiting for a person (REVIEW)' },
  { value: 'SCAN_FAILED', label: 'Scan failed, kept private (SCAN_FAILED)' },
  { value: 'REJECTED', label: 'Rejected, restricted (REJECTED)' },
  { value: 'PENDING_SCAN', label: 'Queued for scanning (PENDING_SCAN)' },
  { value: 'SCANNING', label: 'Being scanned (SCANNING)' },
  { value: 'APPROVED', label: 'Approved, public (APPROVED)' },
]
export const SURFACES = ['POST_MEDIA', 'STORY', 'CHAT_MEDIA', 'AVATAR', 'PROFILE_COVER', 'RESEARCH_MEDIA', 'RESEARCH_PROMO', 'RESEARCH_PROMO_THUMB',
  'RESEARCH_COVER', 'RESEARCH_COMMENT', 'QNA_ANSWER_MEDIA', 'QNA_ATTACHMENT', 'VOICE', 'DOCUMENT', 'SOUND_AUDIO', 'SOUND_COVER']
const CATEGORIES = [
  { value: 'SEXUAL', label: 'Sexual content (SEXUAL)' },
  { value: 'DANGEROUS', label: 'Dangerous content (DANGEROUS)' },
  { value: 'VIOLENCE', label: 'Violence or gore (VIOLENCE)' },
]
const APPEALS = [
  { value: 'OPEN', label: 'Appeal waiting for an answer (OPEN)' },
  { value: 'UPHELD', label: 'Appeal answered: decision kept (UPHELD)' },
  { value: 'OVERTURNED', label: 'Appeal answered: decision reversed (OVERTURNED)' },
  { value: 'NONE', label: 'No appeal (NONE)' },
]
const AGREE = [{ value: 'true', label: 'The two checks agree' }, { value: 'false', label: 'The two checks disagree' }]

/** Quick filters that mirror what a moderator reaches for first. */
const QUICK = [
  { id: 'all', label: 'Everything', f: {} },
  { id: 'review', label: 'Needs a person', f: { status: 'REVIEW' } },
  { id: 'appeals', label: 'Open appeals', f: { appeal: 'OPEN' } },
  { id: 'failed', label: 'Scan failed', f: { status: 'SCAN_FAILED' } },
  { id: 'stuck', label: 'Waiting 30+ minutes', f: { status: 'PENDING_SCAN', olderThanMinutes: 30 } },
]

export default function MediaReviewPage() {
  const [tab, setTab] = useState('queue')
  return (
    <div>
      <PageIntro
        title="Photos and videos to check"
        lead="Every new photo or video is scanned before anyone else can see it. This page is where a person decides the ones the scan was unsure about."
        bullets={[
          'You can see which files are waiting, failed, or were restricted.',
          'You can approve, reject, or run the scan again. Every choice needs a reason and is written down.',
          'You can answer appeals from people whose file was restricted.',
        ]}
      />
      <HowTo steps={[
        'Pick "Needs a person" to see files the scan was unsure about. Open appeals come first in the list.',
        'Click a row to see the scores, the history, and the decision buttons.',
        'Write a clear reason of at least 5 characters. It is saved in the history with your name.',
        'Not sure? Leave it. A file in REVIEW stays private until a person decides.',
      ]} />
      <Tabs tabs={[{ id: 'queue', label: 'Files to check' }, { id: 'numbers', label: 'Numbers' }, { id: 'health', label: 'Health of the checking system' }]} active={tab} onChange={setTab} />
      {tab === 'queue' && <Queue />}
      {tab === 'numbers' && <Numbers />}
      {tab === 'health' && <Health />}
    </div>
  )
}

function Queue() {
  const nav = useNavigate()
  const [quick, setQuick] = useState('review')
  const [f, setF] = useState({ category: undefined, surface: undefined, modelsAgree: undefined, status: undefined, appeal: undefined, olderThanMinutes: undefined })
  const [page, setPage] = useState(0)
  const [size] = useState(25)

  const q = QUICK.find((x) => x.id === quick) || QUICK[0]
  const params = { ...q.f, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')), page, size }
  const { data, err, loading, reload } = useLoad(() => MediaWorkflowApi.list(params), [JSON.stringify(params)])

  const set = (k, v) => { setPage(0); setF((s) => ({ ...s, [k]: v })) }
  const pickQuick = (id) => { setPage(0); setQuick(id); setF({ category: undefined, surface: undefined, modelsAgree: undefined, status: undefined, appeal: undefined, olderThanMinutes: undefined }) }
  const items = data?.items || []
  const pagerData = data ? { totalPages: Math.ceil((data.total || 0) / (data.size || size)), totalElements: data.total } : null

  const cols = [
    { label: 'File', render: (r) => <Id v={r.id} /> },
    { label: 'Where', key: 'surface' },
    { label: 'Type', key: 'kind' },
    { label: 'State', render: (r) => <StatusBadge value={r.status} /> },
    { label: 'Why flagged', render: (r) => (r.categories?.length ? r.categories.join(', ') : <span className="muted">—</span>) },
    { label: 'Two checks', render: (r) => (r.modelsAgree == null ? <span className="muted">—</span> : <Badge kind={r.modelsAgree ? 'blue' : 'err'}>{r.modelsAgree ? 'agree' : 'disagree'}</Badge>) },
    { label: 'Appeal', render: (r) => (r.appealStatus && r.appealStatus !== 'NONE' ? <Badge kind={r.appealStatus === 'OPEN' ? 'blue' : 'gray'}>{r.appealStatus}</Badge> : <span className="muted">—</span>) },
    { label: 'Tries', key: 'attempts' },
    { label: 'Decided by', render: (r) => r.reviewer || <span className="muted">—</span> },
    { label: 'Updated', key: 'updatedAt' },
  ]

  return (
    <div className="card">
      <div className="nb-pillrow" role="group" aria-label="Quick filters">
        {QUICK.map((x) => <button key={x.id} type="button" className="nb-pill" aria-pressed={quick === x.id} onClick={() => pickQuick(x.id)}>{x.label}</button>)}
      </div>
      <div className="row filters">
        <Field label="State"><Select value={f.status} onChange={(v) => set('status', v)} options={STATUS_OPTIONS} /></Field>
        <Field label="Why flagged"><Select value={f.category} onChange={(v) => set('category', v)} options={CATEGORIES} /></Field>
        <Field label="Where it was uploaded"><Select value={f.surface} onChange={(v) => set('surface', v)} options={SURFACES} /></Field>
        <Field label="Do the two checks agree?"><Select value={f.modelsAgree === undefined ? undefined : String(f.modelsAgree)} onChange={(v) => set('modelsAgree', v === undefined ? undefined : v === 'true')} options={AGREE} /></Field>
        <Field label="Appeal"><Select value={f.appeal} onChange={(v) => set('appeal', v)} options={APPEALS} /></Field>
        <Field label="Older than (minutes)"><input type="number" min="0" value={f.olderThanMinutes ?? ''} onChange={(e) => set('olderThanMinutes', e.target.value === '' ? undefined : Number(e.target.value))} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
      </div>
      <Err e={err} />
      <DataTable columns={cols} rows={items} loading={loading} onRow={(r) => nav(`/moderation/media-review/${r.id}`)} rowKey={(r) => r.id}
        empty="Nothing matches. When the system is switched off, or no new uploads came in, this list stays empty." />
      <Pager data={pagerData} page={page} onPage={setPage} />
    </div>
  )
}

function Numbers() {
  const [days, setDays] = useState(30)
  const { data, err, loading } = useLoad(() => MediaWorkflowApi.stats(days), [days])
  const bySurface = data?.bySurfaceAndThreshold || []
  const byCategory = data?.byCategory || []
  const byModel = data?.byModelVersion || []
  const q = data?.reviewQueue
  const t = data?.timeToDecisionSeconds
  const h = data?.humanTimeToDecisionSeconds
  const ap = data?.appeals

  const rateCols = (first) => [
    { label: first, key: 'name' },
    { label: 'Result of the scan', render: (r) => <StatusBadge value={r.autoStatus} /> },
    { label: 'Version of the rules', render: (r) => r.thresholdVersion ?? <span className="muted">—</span> },
    { label: 'Flagged', render: (r) => fmtNum(r.flagged) },
    { label: 'A person looked', render: (r) => fmtNum(r.reviewed) },
    { label: 'Person said "scan was wrong"', render: (r) => fmtNum(r.overturned) },
    { label: 'Person agreed', render: (r) => fmtNum(r.confirmed) },
    { label: 'Wrong-flag rate', render: (r) => pct(r.overturnRate) },
    { label: 'Person agreed share', render: (r) => pct(r.precisionAmongReviewed) },
  ]
  const named = (rows, key) => rows.map((r) => ({ ...r, name: r[key] ?? r.surface }))

  return (
    <div>
      <NoInventedNumbers>
        These rates only cover files that a person reviewed. Files the scan approved on its own are not counted here, so MISSED harmful files (false negatives) are not measured at all.
        With little traffic the percentages jump around. Calibrate with a labelled test set before changing any rule because of these numbers.
      </NoInventedNumbers>
      <div className="row filters">
        <Field label="Look back (days)"><Select allowEmpty={false} value={String(days)} onChange={(v) => setDays(Number(v))} options={['7', '14', '30', '90', '180']} /></Field>
      </div>
      <Err e={err} /><Loading on={loading} />
      {data && (
        <>
          <Tiles items={[
            { label: 'Waiting for a person', value: fmtNum(q?.inReview) },
            { label: 'Scan failed (private)', value: fmtNum(q?.scanFailed) },
            { label: 'Being scanned now', value: fmtNum(q?.inFlight) },
            { label: 'Oldest waiting', value: fmtMinutes(q?.oldestReviewMinutes) },
            { label: 'Scan decision time (median)', value: fmtSecs(t?.p50), sub: `${fmtNum(t?.n)} files · slowest 5%: ${fmtSecs(t?.p95)}` },
            { label: 'Person decision time (median)', value: fmtSecs(h?.p50), sub: `${fmtNum(h?.n)} files · slowest 5%: ${fmtSecs(h?.p95)}` },
          ]} />
          <div className="card">
            <h2>Appeals</h2>
            <Tiles items={[
              { label: 'Opened', value: fmtNum(ap?.opened) }, { label: 'Waiting', value: fmtNum(ap?.open) },
              { label: 'Decision kept', value: fmtNum(ap?.upheld) }, { label: 'Decision reversed', value: fmtNum(ap?.overturned) },
            ]} />
            {ap && ap.opened > 0 && <Meter value={ap.overturned} max={ap.opened} label="Reversed share of appeals" display={pct(ap.overturned / ap.opened)} danger />}
          </div>
          <div className="card"><h2>By where it was uploaded</h2><DataTable columns={rateCols('Where')} rows={named(bySurface, 'surface')} empty="No flagged files in this time window." /></div>
          <div className="card"><h2>By reason flagged</h2><DataTable columns={rateCols('Reason')} rows={named(byCategory, 'category')} empty="No flagged files in this time window." /></div>
          <div className="card"><h2>By model version</h2><DataTable columns={rateCols('Model version')} rows={named(byModel, 'modelVersion')} empty="No flagged files in this time window." /></div>
          {data.note && <Note>{data.note}</Note>}
        </>
      )}
    </div>
  )
}

function Health() {
  const isAdmin = useCan('ADMIN')
  const { data, err, loading, reload } = useLoad(() => MediaWorkflowApi.health(), [])
  const act = useAction()
  const [confirm, setConfirm] = useState(false)
  const [result, setResult] = useState(null)

  const mode = data?.mode
  const off = mode === 'OFF'
  const run = async () => {
    const r = await act.run(() => MediaWorkflowApi.backfill(5000), 'Backfill finished.')
    if (r) { setResult(r); setConfirm(false); reload() }
  }
  const scanner = data?.malwareScanner
  return (
    <div>
      <Err e={err} /><Loading on={loading} />
      {data && (
        <>
          <Callout kind={off ? 'muted' : 'info'} title={`Checking system mode: ${mode}`}>
            {off && 'The checking system is OFF. New uploads are published the old way (not held for review). Nothing on this page changes until the mode is switched in the server settings.'}
            {mode === 'SHADOW' && 'SHADOW: files are scanned and recorded, but nobody is held back yet. Use this to watch the system before enforcing it.'}
            {mode === 'ENFORCE' && 'ENFORCE: a new file stays private until it is approved. If the scanner is down, new uploads end as SCAN_FAILED (private, can be retried) — this is an outage for new uploads.'}
          </Callout>
          <Tiles items={[
            { label: 'Mode', value: mode },
            { label: 'Older files before this date count as approved', value: data.grandfatherBefore || 'not set' },
            { label: 'Virus scanner', value: scanner },
            { label: 'Jobs waiting in the outbox', value: fmtNum(data.outboxBacklog) },
            { label: 'Oldest job waiting', value: fmtSecs(data.outboxOldestDueSeconds) },
            { label: 'Waiting for a person', value: fmtNum(data.inReview) },
            { label: 'Scan failed', value: fmtNum(data.scanFailed) },
          ]} />
          {scanner === 'DOWN' && <Callout kind="danger" title="The virus scanner is not answering">New uploads cannot pass the scan. They stay private and are retried. Check the scanner service.</Callout>}
          {Number(data.outboxOldestDueSeconds) > 300 && <Callout kind="danger" title="Jobs are stuck in the outbox">The oldest job has waited more than 5 minutes. Check the message broker and the outbox relay.</Callout>}
        </>
      )}
      <div className="card">
        <h2>Mark old files as approved (backfill)</h2>
        <Note>Run this once before you switch to ENFORCE, so files uploaded before the cut-off date do not disappear. It is safe to repeat; run it until it reports zero.</Note>
        <Err e={act.err} /><Ok msg={act.ok} />
        {result && <Tiles items={[{ label: 'Marked approved', value: fmtNum(result.grandfathered) }, { label: 'Added to the system', value: fmtNum(result.enrolled) }]} />}
        <button disabled={!isAdmin || act.busy} title={isAdmin ? '' : 'Only an ADMIN can run this'} onClick={() => { act.clear(); setConfirm(true) }}>Run the backfill (up to 5000 files)</button>
      </div>
      {confirm && (
        <Confirm title="Run the backfill?" danger={false} confirmLabel="Run it" busy={act.busy} onClose={() => setConfirm(false)} onConfirm={run}
          message="Older files that are not yet in the checking system will be marked as approved, and files without a record will be added. This is written to the admin history." />
      )}
    </div>
  )
}
