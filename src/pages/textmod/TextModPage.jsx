import React, { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { TextModApi } from '../../api'
import { useAuth } from '../../auth/AuthContext'
import { canUseTextModeration } from '../../roles.js'
import { Note, PageIntro, Tabs, Warn } from '../../components/ui'
import { TextModProvider } from './TextModContext.jsx'
import QueuePanel from './QueuePanel.jsx'
import AppealsPanel from './AppealsPanel.jsx'
import WordsPanel from './WordsPanel.jsx'
import ConfigPanel from './ConfigPanel.jsx'
import StatsPanel from './StatsPanel.jsx'
import StatusPanel from './StatusPanel.jsx'
import { isForbidden, isNotAvailable, normalizeStatus, tabsFor, firstTabFor, describeError } from './textmodModel.js'
import { Problem } from './common.jsx'

const PANELS = { queue: QueuePanel, appeals: AppealsPanel, words: WordsPanel, config: ConfigPanel, stats: StatsPanel, status: StatusPanel }

function Body() {
  const { user } = useAuth()
  const nav = useNavigate()
  const { tab } = useParams()
  const [status, setStatus] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try { setStatus(normalizeStatus(await TextModApi.status())); setErr(null) } catch (e) { setErr(e) } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const intro = (
    <PageIntro
      title="Text moderation (new rules)"
      lead="Read what the new text checks held or blocked, answer appeals, keep the word list, and set how strict each place is."
      bullets={['Text is hidden until you press Reveal, and a reminder to take a break comes every 20 items.', 'You see only the sections your account is allowed to use.', 'Every click is written to the admin action history, never with the text.']}
    />
  )
  if (loading) return <div>{intro}<div className="empty loading"><span className="spinner" />Loading…</div></div>
  if (err) {
    return (
      <div>
        {intro}
        <Problem err={err} what="text moderation" />
        {isNotAvailable(err) ? <p className="footnote">Nothing else to do here until the server has it. The older checks are on <Link to="/moderation/review">New posts to check (AI)</Link>.</p> : null}
        {!isNotAvailable(err) && !isForbidden(err) ? <div className="toolbar"><button type="button" className="secondary" onClick={() => { setLoading(true); load() }}>Try again</button></div> : null}
      </div>
    )
  }
  const tabs = tabsFor(status.abilities)
  if (tabs.length === 0) {
    return <div>{intro}<Warn>Your account is not on any text-moderation list (reviewer, lead or child-safety). Ask a lead to add you. Nothing is shown here until then.</Warn></div>
  }
  const wanted = tab && tabs.some((t) => t.id === tab) ? tab : null
  if (!wanted) return <Navigate to={`/moderation/text/${firstTabFor(status.abilities)}`} replace />
  const Panel = PANELS[wanted]
  return (
    <TextModProvider status={status} reloadStatus={load} viewerId={user?.id || null}>
      {intro}
      <Tabs tabs={tabs} active={wanted} onChange={(id) => nav(`/moderation/text/${id}`)} />
      <Panel key={wanted} />
    </TextModProvider>
  )
}

export default function TextModPage() {
  const { user } = useAuth()
  // Hide, don't just disable: nothing is requested for anybody who is not an administrator.
  if (!canUseTextModeration(user)) {
    return <div><h1>Text moderation (new rules)</h1><Warn>Only administrators can open this page.</Warn></div>
  }
  return <Body />
}
