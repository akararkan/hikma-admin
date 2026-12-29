import React, { useState } from 'react'
import { ImagePipelineApi, VideoPipelineApi, VideoLimitsApi, VIDEO_USE_CASES } from '../../api'
import { useLoad, useAction, fmtNum, fmtBytes } from '../../util'
import { DataTable, Tiles, Tabs, Err, Ok, Note, Field, StatusBadge, Badge, PageIntro, HowTo, Loading, Confirm } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, Meter, useCan, fmtSecs, pct } from '../../components/nibras'
import CapabilitiesTab from './CapabilitiesTab'
import CaptionsPanel from './CaptionsPanel'

export default function PipelinesPage() {
  const [tab, setTab] = useState('images')
  const isAdmin = useCan('ADMIN')
  return (
    <div>
      <PageIntro
        title="Photo and video processing"
        lead="Uploaded photos and videos are turned into smaller, faster copies in the background. This page shows how that work is going and lets an admin steer it."
        bullets={[
          'You can see how many files are done, waiting, failed or rejected, and how many bytes were saved.',
          'You can run old files through the new processing in small batches (backfill), and pause it.',
          'You can put stuck jobs back in the line (dead-letter replay) and redo one file.',
          'You can see the upload size limit for each kind of upload.',
        ]}
      />
      {!isAdmin && <Callout kind="muted" title="Read only">Only an ADMIN can start work here. Your role can look at the numbers.</Callout>}
      <HowTo steps={[
        'Start with the mode. OFF does nothing. SHADOW processes files but keeps showing the old copies. ACTIVE shows the new copies.',
        'To process old files, run a backfill batch and click "Next batch" until it says it is done. Each batch is small on purpose.',
        'Jobs that kept failing wait in the dead-letter line. After the cause is fixed, replay them.',
        'Savings below are measured from real rows in this system, only for finished files.',
      ]} />
      <Tabs tabs={[{ id: 'images', label: 'Photos' }, { id: 'videos', label: 'Videos' }, { id: 'limits', label: 'Upload size limits' }, { id: 'apps', label: 'What the apps are told' }]} active={tab} onChange={setTab} />
      {tab === 'images' && <Images isAdmin={isAdmin} />}
      {tab === 'videos' && <Videos isAdmin={isAdmin} />}
      {tab === 'limits' && <Limits />}
      {tab === 'apps' && <CapabilitiesTab />}
    </div>
  )
}

const MODE_TEXT = {
  OFF: 'OFF: the new processing does nothing. Everything works the old way.',
  SHADOW: 'SHADOW: new copies are made and recorded, but people still get the old ones.',
  ACTIVE: 'ACTIVE: people get the new copies (for the rollout share below).',
}

function ModeBanner({ mode, rollout }) {
  return (
    <Callout kind={mode === 'OFF' ? 'muted' : 'info'} title={`Mode: ${mode}${mode === 'ACTIVE' && rollout != null ? ` · ${rollout}% of files` : ''}`}>
      {MODE_TEXT[mode] || 'Unknown mode.'} To change the mode, change the server settings. This page does not change them.
    </Callout>
  )
}

function IdModal({ title, intro, submitLabel, onSubmit, onClose }) {
  return (
    <FormModal title={title} intro={intro} submitLabel={submitLabel} onClose={onClose}
      fields={[{ name: 'id', label: 'File id (UUID)', required: true, placeholder: '00000000-0000-0000-0000-000000000000' }]}
      onSubmit={(v) => {
        const id = String(v.id || '').trim()
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('That is not a valid UUID.')
        return onSubmit(id)
      }} />
  )
}

/** Shared backfill + replay + reprocess controls. `api` is ImagePipelineApi or VideoPipelineApi. */
function Controls({ api, isAdmin, onDone, extra, reprocessLabel = 'Redo one file' }) {
  const act = useAction()
  const [after, setAfter] = useState(undefined)
  const [limit, setLimit] = useState(20)
  const [last, setLast] = useState(null)
  const [modal, setModal] = useState(null)
  const [confirmDlq, setConfirmDlq] = useState(false)

  const batch = async () => {
    const r = await act.run(() => api.backfill({ limit, after }), 'Batch sent.')
    if (!r) return
    setLast(r)
    if (r.next) setAfter(r.next)
    if (r.done) setAfter(undefined)
    onDone?.()
  }
  const replay = async () => {
    const r = await act.run(() => api.dlqReplay(50), 'Replay finished.')
    if (r) { setLast({ ...r, kind: 'replay' }); setConfirmDlq(false); onDone?.() }
  }
  const disabled = !isAdmin || act.busy
  return (
    <div className="card">
      <h2>Actions</h2>
      <Err e={act.err} /><Ok msg={act.ok} />
      <div className="row">
        <Field label="Files per batch (1–200)"><input type="number" min="1" max="200" value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></Field>
        <button disabled={disabled} onClick={batch}>{after ? 'Next batch' : 'Run a backfill batch'}</button>
        {after && <button className="secondary" onClick={() => { setAfter(undefined); setLast(null) }}>Start over</button>}
        <button className="secondary" disabled={disabled} onClick={() => { act.clear(); setConfirmDlq(true) }}>Replay stuck jobs</button>
        <button className="secondary" disabled={disabled} onClick={() => { act.clear(); setModal('reprocess') }}>{reprocessLabel}</button>
        {extra}
      </div>
      {after && <Note>Next batch continues after {after}.</Note>}
      {last && last.error && <Callout kind="danger" title={last.error}>{last.message}</Callout>}
      {last && !last.error && last.kind !== 'replay' && (
        <Tiles items={[{ label: 'Looked at', value: fmtNum(last.scanned) }, { label: 'Queued', value: fmtNum(last.queued) }, { label: 'Finished all files', value: last.done ? 'yes' : 'no' }, ...(last.paused ? [{ label: 'Paused', value: 'yes' }] : [])]} />
      )}
      {last && last.kind === 'replay' && <Tiles items={[{ label: 'Put back in line', value: fmtNum(last.replayed) }, { label: 'Skipped', value: fmtNum(last.skipped) }]} />}
      {!isAdmin && <Note>Buttons are off because the server only lets an ADMIN start work.</Note>}
      {confirmDlq && <Confirm title="Replay stuck jobs?" danger={false} confirmLabel="Replay up to 50" busy={act.busy} onClose={() => setConfirmDlq(false)} onConfirm={replay}
        message="Up to 50 jobs that kept failing go back to their line. If the cause is not fixed they will fail again and come back here." />}
      {modal === 'reprocess' && <IdModal title={reprocessLabel} intro="The file is processed again with the current settings. Old copies are never overwritten." submitLabel="Redo"
        onClose={() => setModal(null)}
        onSubmit={async (id) => { const r = await api.reprocess(id); act.setOk(r?.queued ? 'Queued.' : 'Not queued (maybe it does not exist or is already queued).'); onDone?.() }} />}
    </div>
  )
}

function Images({ isAdmin }) {
  const { data, err, loading, reload } = useLoad(() => ImagePipelineApi.stats(), [])
  const by = data?.byStatus || {}
  const fmt = data?.bytesByFormat || {}
  const cmp = data?.legacyVsOptimized
  const maxStatus = Math.max(1, ...Object.values(by).map(Number))
  return (
    <div>
      {/* UI-A-014 — reserve the stats block's space during the first load, so the Controls card below starts off
          screen instead of being pushed down when the numbers arrive. */}
      <Err e={err} />{loading && !data ? <div className="loading-reserve"><Loading on /></div> : null}
      {data && (
        <>
          <ModeBanner mode={data.mode} rollout={data.rolloutPercent} />
          <Tiles items={[
            { label: 'Mode', value: data.mode }, { label: 'Share of files (ACTIVE)', value: `${data.rolloutPercent}%` },
            { label: 'Processing version', value: data.processingVersion }, { label: 'Settings fingerprint', value: String(data.configHash || '').slice(0, 10) },
            { label: 'Reused copies (aliases)', value: fmtNum(data.aliasedVariants) }, { label: 'No gain from optimizing', value: fmtNum(data.noGainVariants) },
          ]} />
          <div className="card"><h2>Files by state</h2>
            {Object.keys(by).length === 0 ? <div className="empty">No images in the new pipeline yet.</div>
              : Object.entries(by).map(([k, v]) => <Meter key={k} label={k} value={v} max={maxStatus} display={fmtNum(v)} danger={/FAIL|REJECT/.test(k)} />)}
          </div>
          <div className="card"><h2>Bytes by format</h2>
            <DataTable rows={Object.entries(fmt).map(([k, v]) => ({ id: k, format: k, bytes: v }))} empty="No optimized files yet."
              columns={[{ label: 'Format (files)', key: 'format' }, { label: 'Size on disk', render: (r) => fmtBytes(r.bytes) }]} />
          </div>
          <div className="card"><h2>Old copy vs new copy</h2>
            <Note>Measured on finished images that have both an old feed JPEG and the new large WebP. It is a like-for-like sample, not a forecast for all traffic.</Note>
            {cmp && Number(cmp.images) > 0 ? (
              <Tiles items={[{ label: 'Images compared', value: fmtNum(cmp.images) }, { label: 'Old feed JPEG', value: fmtBytes(cmp.legacyFeedJpegBytes) }, { label: 'New large WebP', value: fmtBytes(cmp.optimizedLargeWebpBytes) }, { label: 'Saved', value: cmp.savedPercent != null ? `${cmp.savedPercent}%` : '—' }]} />
            ) : <div className="empty">No images have both copies yet, so nothing is claimed.</div>}
          </div>
        </>
      )}
      <Controls api={ImagePipelineApi} isAdmin={isAdmin} onDone={reload} />
    </div>
  )
}

function Videos({ isAdmin }) {
  const { data, err, loading, reload } = useLoad(() => VideoPipelineApi.stats(), [])
  const act = useAction()
  const [paused, setPaused] = useState(null)   // the server does not report this flag; we only know what we last set
  const [promote, setPromote] = useState(false)
  const by = data?.byStatus || {}
  const rej = data?.rejectedByCode || {}
  const maxStatus = Math.max(1, ...Object.values(by).map(Number))
  const orig = Number(data?.readyOriginalBytes), mp4 = Number(data?.readyMp4RenditionBytes)
  const togglePause = async (pause) => {
    const r = await act.run(() => (pause ? VideoPipelineApi.pauseBackfill() : VideoPipelineApi.resumeBackfill()), pause ? 'Backfill paused.' : 'Backfill resumed.')
    if (r) setPaused(!!r.paused)
  }
  const extra = (
    <>
      <button className="secondary" disabled={!isAdmin || act.busy} onClick={() => togglePause(true)}>Pause backfill</button>
      <button className="secondary" disabled={!isAdmin || act.busy} onClick={() => togglePause(false)}>Resume backfill</button>
      <button className="secondary" disabled={!isAdmin} onClick={() => setPromote(true)}>Make a smaller copy (AV1) of one video</button>
    </>
  )
  return (
    <div>
      <Err e={err} />{loading && !data ? <div className="loading-reserve"><Loading on /></div> : null}
      <Err e={act.err} /><Ok msg={act.ok} />
      {data && (
        <>
          <ModeBanner mode={data.mode} rollout={data.rolloutPercent} />
          <Tiles items={[
            { label: 'Mode', value: data.mode }, { label: 'Share of videos (ACTIVE)', value: `${data.rolloutPercent}%` },
            { label: 'Upload limit', value: fmtBytes(data.maxUploadBytes), sub: data.limitEnforced ? 'enforced' : 'NOT enforced' },
            { label: 'Worker on this server', value: data.worker ? 'yes' : 'no', sub: 'Videos are processed by a worker role' },
            { label: 'Processing version', value: data.processingVersion },
            { label: 'Time until playable (median)', value: fmtSecs(data.timeToPlayableSecondsP50), sub: `slowest 5%: ${fmtSecs(data.timeToPlayableSecondsP95)}` },
            { label: 'Backfill paused', value: paused == null ? 'unknown' : (paused ? 'yes' : 'no'), sub: 'The server does not report this; shown from your last click' },
          ]} />
          {!data.limitEnforced && <Callout kind="danger" title="The upload size limit is NOT enforced">Large videos can be uploaded. Turn the limit on in the server settings.</Callout>}
          {!data.worker && data.mode !== 'OFF' && <Callout kind="muted" title="No worker is running on the server this page talks to">That is fine if a separate video-worker deployment handles the jobs. If not, videos will wait forever in the line.</Callout>}
          <div className="card"><h2>Videos by state</h2>
            {Object.keys(by).length === 0 ? <div className="empty">No videos in the new pipeline yet.</div>
              : Object.entries(by).map(([k, v]) => <Meter key={k} label={k} value={v} max={maxStatus} display={fmtNum(v)} danger={/FAIL|REJECT/.test(k)} />)}
          </div>
          <div className="card"><h2>Why uploads were rejected</h2>
            <DataTable rows={Object.entries(rej).map(([k, v]) => ({ id: k, code: k, count: v }))} empty="No rejected uploads."
              columns={[{ label: 'Reason code', key: 'code' }, { label: 'How many', render: (r) => fmtNum(r.count) }]} />
          </div>
          <div className="card"><h2>Quality guard and savings</h2>
            <Tiles items={[
              { label: 'Finished videos', value: fmtNum(data.readyVideos) },
              { label: 'Kept the original quality (quality fallback)', value: fmtNum(data.qualityFallbacks) },
              { label: 'Made bigger than allowed to keep quality', value: fmtNum(data.sizeFactorExceeded) },
              { label: 'No gain from re-encoding', value: fmtNum(data.noGainRenditions) },
            ]} />
            <Note>Quality always wins over size. A "quality fallback" means the system kept the original-quality stream instead of shipping a worse picture.</Note>
            {orig > 0 ? (
              <Tiles items={[{ label: 'Original size (finished videos)', value: fmtBytes(orig) }, { label: 'Web MP4 size', value: fmtBytes(mp4) }, { label: 'Smaller by', value: pct(1 - mp4 / orig) }]} />
            ) : <div className="empty">No finished videos yet, so no saving is claimed.</div>}
            <Note>Savings are measured from finished videos in this system. Whether a viewer sees no difference needs a human review of real videos, and the quality targets are still starting values. This page cannot tell you that.</Note>
          </div>
        </>
      )}
      <Controls api={VideoPipelineApi} isAdmin={isAdmin} onDone={reload} extra={extra} />
      <CaptionsPanel />
      {promote && <IdModal title="Make a smaller AV1 copy" intro="Queues one video for the background AV1 copy. It is kept only if it passes the same quality checks." submitLabel="Queue it"
        onClose={() => setPromote(false)} onSubmit={async (id) => { await VideoPipelineApi.promote(id); act.setOk('Queued for the AV1 copy.'); reload() }} />}
    </div>
  )
}

function Limits() {
  const { data, err, loading } = useLoad(async () => {
    const rows = await Promise.all(VIDEO_USE_CASES.map(async (u) => ({ useCase: u, ...(await VideoLimitsApi.get(u)) })))
    return rows
  }, [])
  return (
    <div className="card">
      <h2>Video upload limits</h2>
      <Note>This is what the app and the server check for each kind of upload. The limit applies to new uploads only; older, larger videos stay as they are. It is a setting on the server, so this page cannot change it.</Note>
      <Err e={err} /><Loading on={loading} />
      <DataTable rows={data || []} rowKey={(r) => r.useCase} empty="No limits returned."
        columns={[
          { label: 'Kind of upload', key: 'useCase' },
          { label: 'Largest file', render: (r) => `${r.maxDisplay || fmtBytes(r.maxBytes)} (${fmtNum(r.maxBytes)} bytes)` },
          { label: 'Longest video', render: (r) => (r.maxDurationSeconds != null ? fmtSecs(r.maxDurationSeconds) : <span className="muted">no limit</span>) },
          { label: 'Enforced', render: (r) => <Badge kind={r.enforced ? 'blue' : 'err'}>{r.enforced ? 'yes' : 'NO'}</Badge> },
          { label: 'Processing mode', render: (r) => <StatusBadge value={r.pipelineMode} /> },
        ]} />
    </div>
  )
}
