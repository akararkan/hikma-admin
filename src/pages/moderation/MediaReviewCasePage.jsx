import React, { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MediaWorkflowApi } from '../../api'
import { useLoad, useAction, fmtDate } from '../../util'
import { DataTable, Tiles, Err, Ok, Note, StatusBadge, Badge, Loading, JsonBlock, Id } from '../../components/ui'
import FormModal from '../../components/FormModal'
import { Callout, Facts, Meter, useCan, parseJson, isConflict } from '../../components/nibras'

/* Mirrors WorkflowDecisionService. The server is the real gate; this only hides buttons that can never work. */
const APPROVE_FROM = ['REVIEW', 'REJECTED', 'SCAN_FAILED', 'PENDING_SCAN', 'SCANNING']
const REJECT_FROM = ['REVIEW', 'SCAN_FAILED', 'PENDING_SCAN', 'SCANNING', 'APPROVED']
const RETRY_FROM = ['SCAN_FAILED', 'REVIEW', 'REJECTED']

const ACTIONS = {
  APPROVE: { label: 'Approve (make it public)', submit: 'Approve', danger: false,
    help: 'The file becomes public and the post it belongs to can go live.' },
  REJECT: { label: 'Reject (keep it restricted)', submit: 'Reject', danger: true,
    help: 'The file stays hidden and the owner is told it was restricted. They may appeal.' },
  RETRY: { label: 'Run the scan again', submit: 'Run scan again', danger: false,
    help: 'The file goes back to the scan queue as a new job. Use it when the scan failed for a technical reason.' },
}

const ACTOR_HUMAN = new Set(['ADMIN', 'HUMAN', 'USER'])

export default function MediaReviewCasePage() {
  const { id } = useParams()
  const canDecide = useCan('ADMIN')
  const { data, err, loading, reload } = useLoad(() => MediaWorkflowApi.detail(id), [id])
  const act = useAction()
  const [modal, setModal] = useState(null)

  const st = data?.status
  const appealOpen = data?.appeal?.status === 'OPEN'
  const can = {
    APPROVE: APPROVE_FROM.includes(st),
    // REJECT on a file that is already REJECTED with an OPEN appeal means "decision kept" (the appeal is upheld).
    REJECT: REJECT_FROM.includes(st) || (st === 'REJECTED' && appealOpen),
    RETRY: RETRY_FROM.includes(st),
  }
  const override = (a) => (a === 'APPROVE' && st === 'REJECTED') || (a === 'REJECT' && st === 'APPROVED')

  const decide = async (action, values) => {
    act.clear()
    try {
      const r = await MediaWorkflowApi.decide(id, { action, reason: String(values.reason || '').trim(), version: data.version })
      act.setOk(r?.changed === false ? 'Nothing changed: the file already had this state.' : `Done. The file is now ${r?.status}.`)
      reload()
    } catch (e) {
      // A 409 means someone else decided first. Never retry blindly: reload and let the person look again.
      if (isConflict(e)) { reload(); throw new Error(`${e.message} The page was reloaded. Look at the new state, then decide again.`) }
      throw e
    }
  }

  const scores = data?.scores || []
  const byModel = scores.reduce((m, s) => { (m[s.model] ||= []).push(s); return m }, {})
  const timeline = data?.timeline || []

  return (
    <div>
      <p><Link to="/moderation/media-review">← Back to the list</Link></p>
      <Err e={err} /><Loading on={loading} />
      <Err e={act.err} /><Ok msg={act.ok} />
      {data && (
        <>
          <Tiles items={[
            { label: 'State', value: <StatusBadge value={data.status} /> },
            { label: 'Where it was uploaded', value: data.surface },
            { label: 'Type', value: data.kind },
            { label: 'Revision you are looking at', value: data.version, sub: 'Sent with your decision, so two people cannot overwrite each other' },
            { label: 'Tries so far', value: data.attempts },
            { label: 'Two checks', value: data.modelsAgree == null ? '—' : (data.modelsAgree ? 'agree' : 'disagree') },
          ]} />
          <div className="card">
            <h2>The file</h2>
            <div className="nb-withheld">
              <div>
                <strong>Preview withheld on purpose</strong>
                <div>Reviewers see scores and history here, not the picture. The server has no reviewer-preview route, so this screen cannot show or reveal the media, and nothing is blurred in your browser.</div>
              </div>
            </div>
            <Facts rows={[
              ['File id', <Id v={data.id} />], ['Owner id', <Id v={data.ownerId} />], ['Created', fmtDate(data.createdAt)], ['Last change', fmtDate(data.updatedAt)],
              ['Decided at', fmtDate(data.decidedAt)], ['Decided by', data.reviewer], ['Rules version', data.thresholdVersion != null ? String(data.thresholdVersion) : null],
              ['Flagged for', (data.categories || []).join(', ')],
            ]} />
            {data.decisionReason && <Note>Reason saved with the last decision: <bdi>{data.decisionReason}</bdi></Note>}
            {data.lastError && <Callout kind="danger" title="Last error from the scan">{data.lastError}</Callout>}
          </div>

          {appealOpen && (
            <Callout kind="info" title="The owner appealed this decision">
              <div>Appealed on {fmtDate(data.appeal.at)}. The decision being appealed: {data.appeal.appealedDecision || '—'}.</div>
              <blockquote style={{ margin: '8px 0 0' }}>{data.appeal.text || '(no text)'}</blockquote>
              <div style={{ marginTop: 6 }}>"Approve" reverses the decision. "Reject" keeps it and closes the appeal. Both need a reason and are written to the history.</div>
            </Callout>
          )}
          {data.appeal && data.appeal.status !== 'NONE' && !appealOpen && <Note>Appeal status: {data.appeal.status}.</Note>}

          <div className="card">
            <h2>Your decision</h2>
            {!canDecide && <Note>You can look but not decide. Deciding needs the ADMIN role.</Note>}
            <div className="row">
              {Object.entries(ACTIONS).map(([a, meta]) => (
                <button key={a} className={meta.danger ? 'danger' : (a === 'RETRY' ? 'secondary' : '')}
                  disabled={!canDecide || !can[a] || act.busy}
                  title={!can[a] ? `Not possible while the file is ${st}` : meta.help}
                  onClick={() => { act.clear(); setModal(a) }}>{meta.label}</button>
              ))}
            </div>
            <Note>Needing a reason (at least 5 characters) is on purpose: every decision, and every override of the system's choice, is written to the history below with your name.</Note>
          </div>

          <div className="card">
            <h2>Scores</h2>
            <Note>A score is how sure a model is, from 0 to 1. It is not a probability you can trust at face value, and the two models use different scales — compare each score only with its own model.</Note>
            {scores.length === 0 ? <div className="empty">No scores were saved for this file yet.</div>
              : Object.entries(byModel).map(([model, rows]) => (
                <div key={model}>
                  <h3>{model} <span className="muted mono">{rows[0].modelVersion}</span></h3>
                  {rows.map((s, i) => (
                    <Meter key={i} value={s.score} max={1} danger={Number(s.score) >= 0.85}
                      label={`${s.category}${s.frameMs != null ? ` @ ${(s.frameMs / 1000).toFixed(1)}s` : ''}`} />
                  ))}
                </div>
              ))}
          </div>

          <div className="card">
            <h2>How the system decided</h2>
            {data.fusion ? <JsonBlock v={data.fusion} /> : <span className="muted">No fused decision was recorded.</span>}
            {data.coverage ? (<><h3>Video coverage</h3><JsonBlock v={data.coverage} /></>) : null}
          </div>

          <div className="card">
            <h2>Scan jobs</h2>
            <DataTable rows={data.jobs || []} empty="No jobs yet."
              columns={[{ label: 'Version', key: 'version' }, { label: 'Kind', key: 'kind' }, { label: 'State', render: (r) => <StatusBadge value={r.status} /> },
                { label: 'Tries', key: 'attempts' }, { label: 'Worker', key: 'claimedBy' }, { label: 'Claimed', key: 'claimedAt' }, { label: 'Error', key: 'lastError' }]} />
          </div>

          <div className="card">
            <h2>History (who did what)</h2>
            {timeline.length === 0 ? <div className="empty">Nothing recorded yet.</div> : (
              <ol className="nb-timeline">
                {timeline.map((t) => {
                  const human = ACTOR_HUMAN.has(String(t.actorType || '').toUpperCase())
                  const detail = parseJson(t.detail)
                  const sc = parseJson(t.scores)
                  return (
                    <li key={t.id} className={human ? 'human' : ''}>
                      <div><strong>{t.action}</strong> {t.fromStatus && t.toStatus ? <span className="muted">{t.fromStatus} → {t.toStatus}</span> : null}</div>
                      <div className="when">{fmtDate(t.at)} · {t.actor || t.actorType}{t.modelVersion ? ` · model ${t.modelVersion}` : ''}{t.thresholdVersion != null ? ` · rules v${t.thresholdVersion}` : ''}</div>
                      {t.reason && <div dir="auto">{t.reason}</div>}
                      {detail?.override === true && <Badge kind="err">override of the system's choice</Badge>}
                      {sc && <details><summary className="muted">scores at that time</summary><JsonBlock v={sc} /></details>}
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </>
      )}

      {modal && (
        <FormModal
          title={ACTIONS[modal].label}
          intro={`${ACTIONS[modal].help}${override(modal) ? ' This reverses what the system or a colleague decided, so it is marked as an override.' : ''}`}
          submitLabel={ACTIONS[modal].submit}
          danger={ACTIONS[modal].danger}
          fields={[{ name: 'reason', label: 'Reason (at least 5 characters)', type: 'textarea', required: true, help: 'Saved in the history with your name.' }]}
          onSubmit={(v) => {
            if (String(v.reason || '').trim().length < 5) throw new Error('Please write a reason of at least 5 characters.')
            return decide(modal, v)
          }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  )
}
