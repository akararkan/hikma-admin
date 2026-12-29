import React, { useState } from 'react'
import { VideoCaptionAdminApi } from '../../api'
import { useAction, fmtBytes, fmtDate } from '../../util'
import { DataTable, Err, Ok, Note, Field, Badge, Loading, Modal } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, Facts, useCan } from '../../components/nibras'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Caption tracks of any video. ADMIN only, and MODERATION ONLY: an admin can READ a track and TAKE IT DOWN (with a
 * mandatory reason, written to the audit log as VIDEO_CAPTION) — never write or replace one. Captions are part of what
 * the owner published, so only the owner edits them (RBAC: admins moderate, they do not edit people's publications).
 */
export default function CaptionsPanel() {
  const canManage = useCan('ADMIN')
  const act = useAction()
  const [input, setInput] = useState('')
  const [videoId, setVideoId] = useState(null)
  const [tracks, setTracks] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadErr, setLoadErr] = useState(null)
  const [view, setView] = useState(null)          // { lang, text }
  const [remove, setRemove] = useState(null)      // lang

  const load = async (id = videoId) => {
    if (!id) return
    setLoading(true); setLoadErr(null)
    try { setTracks(await VideoCaptionAdminApi.list(id)) } catch (e) { setLoadErr(e); setTracks(null) } finally { setLoading(false) }
  }
  const open = async (e) => {
    e.preventDefault()
    const id = input.trim()
    act.clear()
    if (!UUID_RE.test(id)) { setLoadErr(new Error('That is not a valid video id (UUID).')); return }
    setVideoId(id)
    await load(id)
  }
  const read = async (lang) => {
    const r = await act.run(() => VideoCaptionAdminApi.read(videoId, lang), 'Loaded.')
    if (r) setView({ lang, text: await r.blob.text() })
  }

  return (
    <div className="card">
      <h2>Captions</h2>
      <Note>Look up a video by its id to see its caption tracks. You can read a track or take it down if it breaks the rules. Only the video's owner can edit or replace a track. Taking one down needs a reason and is written to the audit log.</Note>
      {!canManage && <Callout kind="muted" title="Read only">Only an administrator can take captions down.</Callout>}
      <form className="row" onSubmit={open}>
        <Field label="Video id (UUID)"><input value={input} placeholder="00000000-0000-0000-0000-000000000000" onChange={(e) => setInput(e.target.value)} /></Field>
        <button type="submit" disabled={!canManage || loading}>Show captions</button>
      </form>
      <Err e={loadErr} /><Err e={act.err} /><Ok msg={act.ok} /><Loading on={loading} />
      {videoId && tracks && (
        <DataTable rows={tracks} rowKey={(t) => t.language} empty="This video has no caption tracks."
          columns={[
            { label: 'Language', render: (t) => <span lang={t.language}>{t.label || t.language} <span className="muted">({t.language})</span></span> },
            { label: 'Size', render: (t) => fmtBytes(t.sizeBytes) },
            { label: 'Written by', render: (t) => (t.writtenByOwner ? <Badge kind="blue">the owner</Badge>
              : t.source === 'SERVICE' ? <Badge kind="muted">a captioning service</Badge> : <Badge kind="muted">staff</Badge>) },
            { label: 'Last changed', render: (t) => (t.updatedAt ? fmtDate(t.updatedAt) : '—') },
            { label: '', render: (t) => (
              <div className="row">
                <button className="secondary" disabled={!canManage || act.busy} onClick={() => read(t.language)}>Read</button>
                <button className="danger" disabled={!canManage || act.busy} onClick={() => { act.clear(); setRemove(t.language) }}>Take down</button>
              </div>
            ) },
          ]} />
      )}
      {view && (
        <Modal title={`Caption track (${view.lang})`} onClose={() => setView(null)} wide>
          <Facts rows={[['Video', videoId], ['Language', view.lang], ['Characters', String(view.text.length)]]} />
          <Note>Shown as plain text. Nothing in it is rendered.</Note>
          <pre className="nb-pre" dir="auto">{view.text}</pre>
        </Modal>
      )}
      {remove && (
        <FormModal title={`Take down the ${remove} track?`}
          intro="The caption file is deleted and viewers no longer see it. The video itself stays. This cannot be undone; the owner can upload a new track."
          submitLabel="Take it down" onClose={() => setRemove(null)}
          fields={[{ name: 'reason', label: 'Reason (kept in the audit log)', type: 'textarea', required: true }]}
          onSubmit={async (v) => {
            const r = await VideoCaptionAdminApi.remove(videoId, remove, v.reason)
            act.setOk(r?.deleted ? `The ${remove} track was taken down.` : 'There was no track to take down.')
            await load()
          }} />
      )}
    </div>
  )
}
