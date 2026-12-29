import React, { useState } from 'react'
import { FeedV2Api, ReelPoolsApi } from '../../api'
import { useLoad, useAction, fmtNum } from '../../util'
import { DataTable, Tiles, Tabs, Err, Ok, Note, Field, Select, Badge, PageIntro, HowTo, Loading, KV, Id, Confirm } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, NoInventedNumbers, Meter, useCan, pct } from '../../components/nibras'

export default function FeedV2Page() {
  const [tab, setTab] = useState('metrics')
  return (
    <div>
      <PageIntro
        title="Home feed v2 (friends, social proof, Reels)"
        lead="The personalized feed now shows what friends did, mixes in Reels, and gives new Reels a fair test. This page shows whether it is helping or annoying people."
        bullets={[
          'You can watch the guardrail numbers: friend share, hides, and privacy opt-outs.',
          'You can read every weight and limit the feed uses right now.',
          'You can see where each new Reel is in its test ramp, and hold or release one.',
          'You can import older likes, comments and shares so friend activity is not empty at the start.',
        ]}
      />
      <HowTo steps={[
        'Open "Health numbers". Good signs: the friend share stays near its target and hides stay low.',
        'If a Reel looks wrong, open "New Reel tests", find it and click Hold. A held Reel stops growing until you release it.',
        'First time on a new system? Open "Import older activity" and run it once.',
        'The old feed tuning page is still under "Feed settings". This page is the new feed only.',
      ]} />
      <Tabs tabs={[
        { id: 'metrics', label: 'Health numbers' }, { id: 'config', label: 'Settings in effect' },
        { id: 'pools', label: 'New Reel tests' }, { id: 'backfill', label: 'Import older activity' },
      ]} active={tab} onChange={setTab} />
      {tab === 'metrics' && <Metrics />}
      {tab === 'config' && <Config />}
      {tab === 'pools' && <Pools />}
      {tab === 'backfill' && <Backfill />}
    </div>
  )
}

function Metrics() {
  const [hours, setHours] = useState(24)
  const m = useLoad(() => FeedV2Api.metrics(hours), [hours])
  const c = useLoad(() => FeedV2Api.config(), [])
  const d = m.data
  const budget = c.data?.social?.slotBudget
  const byType = d?.byStoryType || {}
  const maxType = Math.max(1, ...Object.values(byType).map(Number))
  const overBudget = d && budget != null && Number(d.friendActivityShare) > Number(budget) * 1.2
  const optOutShare = d && Number(d.activitySharingSettingsRows) > 0 ? Number(d.activitySharingOptOuts) / Number(d.activitySharingSettingsRows) : null
  return (
    <div>
      <NoInventedNumbers>
        These are guardrails, not goals. Success is never "more likes". With few users the rates are noisy. There is no A/B test system here; compare periods by hand and change one thing at a time.
      </NoInventedNumbers>
      <div className="row filters">
        <Field label="Look back"><Select allowEmpty={false} value={String(hours)} onChange={(v) => setHours(Number(v))} options={[{ value: '1', label: 'Last hour' }, { value: '24', label: 'Last 24 hours' }, { value: '168', label: 'Last 7 days' }, { value: '720', label: 'Last 30 days' }]} /></Field>
      </div>
      <Err e={m.err} /><Loading on={m.loading} />
      {d && (
        <>
          {overBudget && <Callout kind="danger" title="Friend activity is above its share">Friend stories are {pct(d.friendActivityShare)} of the feed, but the plan is about {pct(budget, 0)}. Check the settings and whether many friend stories are being hidden.</Callout>}
          <Tiles items={[
            { label: 'Stories delivered', value: fmtNum(d.storiesDelivered) },
            { label: 'Friend activity share', value: pct(d.friendActivityShare), sub: budget != null ? `plan: up to ${pct(budget, 0)}` : '' },
            { label: 'Hide rate (all)', value: pct(d.hideRate, 2), sub: 'people tapping Hide or Not interested' },
            { label: 'Hide rate (friend stories)', value: pct(d.socialStoryHideRate, 2), sub: 'friend activity must not annoy people' },
            { label: 'Views counted', value: fmtNum(d.impressions), sub: `${fmtNum(d.qualifiedImpressions)} were real views` },
            { label: 'Friend-activity records', value: fmtNum(d.socialActivityRows) },
            { label: 'People who share activity with nobody', value: fmtNum(d.activitySharingOptOuts), sub: optOutShare != null ? `${pct(optOutShare)} of ${fmtNum(d.activitySharingSettingsRows)} saved privacy settings` : 'no saved settings yet' },
          ]} />
          <div className="card"><h2>What kind of stories were shown</h2>
            {Object.keys(byType).length === 0 ? <div className="empty">No stories were delivered in this window.</div>
              : Object.entries(byType).map(([k, v]) => <Meter key={k} label={k} value={v} max={maxType} display={fmtNum(v)} />)}
          </div>
          {d.degradedNote && <Note>{d.degradedNote}</Note>}
        </>
      )}
    </div>
  )
}

const SECTION_TITLES = {
  social: 'Friends and social proof', ranking: 'Ranking weights', mix: 'Mix of post kinds and variety',
  session: 'Session memory and what counts as a view', reels: 'Reels engine', trending: 'Trending',
}

function Config() {
  const { data, err, loading } = useLoad(() => FeedV2Api.config(), [])
  return (
    <div>
      <Err e={err} /><Loading on={loading} />
      {data && (
        <>
          <Callout kind={data.enabled ? 'info' : 'muted'} title={data.enabled ? 'Feed v2 is ON' : 'Feed v2 is OFF: the older feed answers'}>
            Every number below is a starting guess (a hypothesis), not a proven constant. This page only shows them.
          </Callout>
          {data.note && <Note>{data.note}</Note>}
          {Object.keys(SECTION_TITLES).map((k) => data[k] && (
            <details className="card" key={k} open={k === 'social'}>
              <summary><strong>{SECTION_TITLES[k]}</strong></summary>
              <KV obj={data[k]} />
            </details>
          ))}
        </>
      )}
    </div>
  )
}

const STAGES = [{ value: '1', label: 'Stage 1 (first small audience)' }, { value: '2', label: 'Stage 2' }, { value: '3', label: 'Stage 3' }, { value: '4', label: 'Stage 4 (wide audience)' }]

function Pools() {
  const canAct = useCan('ADMIN')
  const [f, setF] = useState({ stage: undefined, held: undefined })
  const params = { ...(f.stage ? { stage: Number(f.stage) } : {}), ...(f.held !== undefined ? { held: f.held } : {}), limit: 100 }
  const { data, err, loading, reload } = useLoad(() => ReelPoolsApi.list(params), [JSON.stringify(params)])
  const act = useAction()
  const [hold, setHold] = useState(null)
  const [release, setRelease] = useState(null)

  const rows = Array.isArray(data) ? data : []
  const cols = [
    { label: 'Reel', render: (r) => <Id v={r.reelId} /> },
    { label: 'Creator', render: (r) => <Id v={r.creatorId} /> },
    { label: 'Stage', key: 'stage' },
    { label: 'Length', key: 'durationBucket' },
    { label: 'Language', key: 'language' },
    { label: 'Shown', render: (r) => fmtNum(r.impressions) },
    { label: 'Real views', render: (r) => fmtNum(r.qualifiedViews) },
    { label: 'Watched to the end', render: (r) => fmtNum(r.completions) },
    { label: 'Shares / saves', render: (r) => `${fmtNum(r.shares)} / ${fmtNum(r.saves)}` },
    { label: 'Hides / reports', render: (r) => `${fmtNum(r.hides)} / ${fmtNum(r.reports)}` },
    { label: 'Fast skips', render: (r) => fmtNum(r.fastSkips) },
    { label: 'Watch-through (safe estimate)', render: (r) => pct(r.completionLcb) },
    { label: 'Hide rate', render: (r) => pct(r.hideRate, 2) },
    { label: 'Held?', render: (r) => (r.heldReason ? <Badge kind="err" >{r.heldReason}</Badge> : <span className="muted">no</span>) },
    { label: '', render: (r) => (canAct ? (
      r.heldReason
        ? <button className="small secondary" onClick={(e) => { e.stopPropagation(); act.clear(); setRelease(r) }}>Release</button>
        : <button className="small danger" onClick={(e) => { e.stopPropagation(); act.clear(); setHold(r) }}>Hold</button>
    ) : null) },
  ]
  return (
    <div className="card">
      <Note>A new Reel is shown to a small test audience first and moves up a stage only if people watch it. "Hold" stops a Reel from moving up (for example while it is checked). "Release" lets it continue. Held and released are both written to the admin history by the server.</Note>
      <div className="row filters">
        <Field label="Stage"><Select value={f.stage} onChange={(v) => setF((s) => ({ ...s, stage: v }))} options={STAGES} /></Field>
        <Field label="Held"><Select value={f.held === undefined ? undefined : String(f.held)} onChange={(v) => setF((s) => ({ ...s, held: v === undefined ? undefined : v === 'true' }))} options={[{ value: 'true', label: 'Only held' }, { value: 'false', label: 'Only not held' }]} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
      </div>
      <Err e={err} /><Err e={act.err} /><Ok msg={act.ok} />
      <DataTable columns={cols} rows={rows} loading={loading} rowKey={(r) => r.reelId} empty="No Reels are in a test ramp. New Reels appear here after they are approved." />
      {hold && (
        <FormModal title="Hold this Reel" danger submitLabel="Hold" onClose={() => setHold(null)}
          intro="The Reel stops moving up the test stages until someone releases it. It is not deleted and its author is not told."
          fields={[{ name: 'reason', label: 'Reason (shown to other moderators)', placeholder: 'e.g. looks like spam, checking', required: true }]}
          onSubmit={async (v) => { await ReelPoolsApi.hold(hold.reelId, String(v.reason).trim()); act.setOk('Held.'); reload() }} />
      )}
      {release && (
        <Confirm title="Release this Reel?" danger={false} confirmLabel="Release" busy={act.busy} onClose={() => setRelease(null)}
          message="The Reel can move up the test stages again."
          onConfirm={async () => { const r = await act.run(() => ReelPoolsApi.release(release.reelId), 'Released.'); if (r) { setRelease(null); reload() } }} />
      )}
    </div>
  )
}

function Backfill() {
  const isAdmin = useCan('ADMIN')
  const act = useAction()
  const [days, setDays] = useState(7)
  const [limit, setLimit] = useState(5000)
  const [confirm, setConfirm] = useState(false)
  const [res, setRes] = useState(null)
  const run = async () => {
    const r = await act.run(() => FeedV2Api.backfill({ days, limit }), 'Import finished.')
    if (r) { setRes(r); setConfirm(false) }
  }
  return (
    <div className="card">
      <h2>Import older likes, comments and shares</h2>
      <Note>Without this, friend activity and trending start empty and fill up as people act. It is safe to run again: rows are never counted twice.</Note>
      <div className="row">
        <Field label="Go back (days)"><input type="number" min="1" max="30" value={days} onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} /></Field>
        <Field label="At most (rows)"><input type="number" min="1" max="50000" value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(50000, Number(e.target.value) || 1)))} /></Field>
        <button disabled={!isAdmin || act.busy} onClick={() => { act.clear(); setConfirm(true) }}>Run the import</button>
      </div>
      {!isAdmin && <Note>Only an ADMIN can run this.</Note>}
      <Err e={act.err} /><Ok msg={act.ok} />
      {res && <KV obj={res} />}
      {confirm && <Confirm title="Run the import?" danger={false} confirmLabel="Run it" busy={act.busy} onClose={() => setConfirm(false)} onConfirm={run}
        message={`Imports up to ${fmtNum(limit)} older activity rows from the last ${days} day(s). It can take a little while.`} />}
    </div>
  )
}
