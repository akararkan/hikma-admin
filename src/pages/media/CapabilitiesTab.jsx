import React from 'react'
import { CapabilitiesApi } from '../../api'
import { useLoad, fmtBytes } from '../../util'
import { DataTable, Err, Loading, Badge } from '../../components/ui'
import { Callout, Facts } from '../../components/nibras'

const onOff = (v) => (v === true ? <Badge kind="blue">On</Badge> : v === false ? <Badge kind="gray">Off</Badge> : <span className="muted">—</span>)

/**
 * GET /api/v1/media/capabilities — exactly what the apps read to choose upload paths and show limits. Read-only.
 * The "for me" fields (image rollout) are computed for the signed-in admin's own account.
 */
export default function CapabilitiesTab() {
  const { data, err, loading, reload } = useLoad(() => CapabilitiesApi.get(), [])
  const img = data?.images
  const vid = data?.videos
  const chat = data?.chat
  const mod = data?.moderation
  const useCases = vid ? Object.keys(vid.maxUploadBytes || {}) : []
  return (
    <div>
      <Callout kind="muted" title="What the apps are told">
        The web and mobile apps read this to decide which upload path to use and which limits to show before an upload starts.
        It is read-only here; every value comes from server settings. The photo "for me" line is worked out for your own account.
      </Callout>
      <div className="filters"><button className="secondary" onClick={reload} title="GET /api/v1/media/capabilities">Refresh</button></div>
      <Err e={err} /><Loading on={loading && !data} />
      {img && (
        <div className="card">
          <h2>Photos</h2>
          <Facts rows={[
            ['Pipeline mode', <code>{img.mode}</code>],
            ['Upload path the apps use', img.uploadApi === 'OPTIMIZED' ? <Badge kind="blue">New optimized upload</Badge> : <Badge kind="gray">Older upload</Badge>],
            ['New path switched on for you', onOff(img.optimizedForMe)],
            ['Largest photo', img.maxUploadBytes != null ? fmtBytes(img.maxUploadBytes) : null],
            ['Accepted types', (img.acceptedMime || []).join(', ')],
            ['HEIC accepted', img.heicAccepted ? 'Yes' : 'No — the apps convert HEIC to JPEG first'],
          ]} />
        </div>
      )}
      {vid && (
        <div className="card">
          <h2>Videos</h2>
          <Facts rows={[
            ['Pipeline mode', <code>{String(vid.mode)}</code>],
            ['Size limit enforced', onOff(vid.enforced)],
          ]} />
          <DataTable
            columns={[
              { label: 'Where', render: (u) => u },
              { label: 'Largest video', render: (u) => vid.maxDisplay?.[u] || fmtBytes(vid.maxUploadBytes?.[u]) },
              { label: 'Exact bytes', render: (u) => <code>{vid.maxUploadBytes?.[u]}</code> },
              { label: 'Longest video', render: (u) => (vid.maxDurationSeconds?.[u] != null ? `${vid.maxDurationSeconds[u]} s` : '—') },
            ]}
            rows={useCases}
            rowKey={(u) => u}
            empty="No use cases reported."
          />
        </div>
      )}
      {chat && (
        <div className="card">
          <h2>Chat files</h2>
          <Facts rows={[
            ['Attachments', onOff(chat.flags?.attachments)],
            ['Voice messages', onOff(chat.flags?.voice)],
            ['Sending a place', onOff(chat.flags?.staticLocation)],
            ['Live location', onOff(chat.flags?.liveLocation)],
            ['Link previews', onOff(chat.flags?.linkPreviews)],
            ['Longest voice message', chat.limits?.voiceMaxSeconds != null ? `${Math.round(chat.limits.voiceMaxSeconds / 60)} min` : null],
            ['Photos per send', chat.limits?.photosPerSend],
            ['Attachments per message', chat.limits?.attachmentsPerMessage],
            ['Largest photo', chat.limits?.photoMaxBytes != null ? fmtBytes(chat.limits.photoMaxBytes) : null],
            ['Largest video', chat.limits?.videoMaxBytes != null ? fmtBytes(chat.limits.videoMaxBytes) : null],
            ['Largest document', chat.limits?.fileMaxBytes != null ? fmtBytes(chat.limits.fileMaxBytes) : null],
            ['Largest audio file', chat.limits?.audioFileMaxBytes != null ? fmtBytes(chat.limits.audioFileMaxBytes) : null],
            ['Longest caption', chat.limits?.captionMaxChars != null ? `${chat.limits.captionMaxChars} characters` : null],
          ]} />
        </div>
      )}
      {mod && (
        <div className="card">
          <h2>Checking new uploads</h2>
          <Facts rows={[
            ['Workflow mode', <code>{mod.workflowMode}</code>],
            ['New uploads hidden until approved', onOff(mod.newUploadsHeldUntilApproved)],
          ]} />
        </div>
      )}
    </div>
  )
}
