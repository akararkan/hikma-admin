import React, { useCallback, useEffect, useRef, useState } from 'react'
import { TextModApi } from '../../api'
import { Field, Note, Select } from '../../components/ui'
import { useTextMod } from './TextModContext.jsx'
import Blurred from './Blurred.jsx'
import BreakBanner from './BreakBanner.jsx'
import { Problem, Chip, when } from './common.jsx'
import {
  LANGS, LANG_WORDS, SURFACE_WORDS, ACTION_WORDS, APPEAL_ANSWERS, NOTE_MAX, normalizeAppeal, appealBlockReason, appealBody, validateNote,
} from './textmodModel.js'

function AppealCard({ a, locked, onDone }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const why = appealBlockReason(a)
  const v = validateNote(note)
  const send = async (result) => {
    setBusy(true); setErr(null)
    try { await TextModApi.resolveAppeal(a.id, appealBody(result, note)); onDone(a.id) } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  return (
    <article className="card nb-tm-item" aria-label="Appeal">
      <div className="nb-tm-itemhead">
        <Chip>Appeal</Chip>
        {a.originalAction ? <Chip>First decision: {ACTION_WORDS[a.originalAction] || a.originalAction}</Chip> : null}
        <Chip>{SURFACE_WORDS[a.surface] || a.surface || 'unknown place'}</Chip>
        <Chip>Language guess: {a.lang}</Chip>
        <span className="footnote nb-tm-when">{when(a.createdAt)}</span>
      </div>
      <Blurred text={a.text} label="Text snapshot" locked={locked} lockedWhy={locked ? 'Take your break first.' : ''} empty="No text snapshot (it may be older than 30 days)." />
      {a.authorNote ? (
        <div>
          <div className="footnote">The author's note (written by the author, up to 500 characters)</div>
          <Blurred text={a.authorNote} label="Author's note" locked={locked} lockedWhy={locked ? 'Take your break first.' : ''} />
        </div>
      ) : <p className="footnote">The author did not add a note.</p>}
      {why ? <div className="banner error" role="alert" data-testid="same-reviewer">{why}</div> : null}
      <Field label={`Note for the audit trail (optional, up to ${NOTE_MAX} characters)`}>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
      </Field>
      {!v.ok ? <div className="banner error">{v.message}</div> : null}
      <Problem err={err} what="this appeal" />
      <div className="nb-tm-actions">
        <button type="button" disabled={busy || !v.ok || !!why} title={why || undefined} onClick={() => send('overturned')}>Overturn: restore it</button>
        <button type="button" className="secondary" disabled={busy || !v.ok || !!why} title={why || undefined} onClick={() => send('upheld')}>Uphold: our decision stays</button>
      </div>
      <p className="footnote">
        The author is told in plain words. If you overturn: "{APPEAL_ANSWERS.overturned}" and the strike from that decision is cancelled.
        If you uphold: "{APPEAL_ANSWERS.upheld}"
      </p>
    </article>
  )
}

export default function AppealsPanel() {
  const { resolved, onResolved, breakDue, ackBreak, reloadStatus } = useTextMod()
  const [lang, setLang] = useState(undefined)
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(null)
  const seq = useRef(0)
  const load = useCallback(async (more) => {
    const id = ++seq.current
    setLoading(true); setErr(null)
    try {
      const d = await TextModApi.appeals({ lang, cursor: more ? cursor : undefined })
      if (id !== seq.current) return
      const rows = (Array.isArray(d?.items) ? d.items : []).map(normalizeAppeal).filter((x) => x.id != null)
      setItems((old) => (more ? [...old, ...rows.filter((r) => !old.some((o) => o.id === r.id))] : rows))
      setCursor(d?.nextCursor || null)
    } catch (e) { if (id === seq.current) { setErr(e); if (!more) setItems([]) } } finally { if (id === seq.current) setLoading(false) }
  }, [lang, cursor])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(false) }, [lang])
  useEffect(() => { if (!loading && !err && items.length === 0 && cursor) load(true) }, [loading, err, items.length, cursor]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = (id) => { setItems((xs) => xs.filter((x) => x.id !== id)); onResolved(); reloadStatus?.() }
  return (
    <div>
      <Note>An appeal is read by a <strong>different person</strong> than the one who made the first decision. The server checks it too: if it refuses, its words are shown on the card. Target: within 72 hours.</Note>
      <div className="toolbar nb-tm-counter"><strong>Resolved in this session: {resolved}</strong></div>
      {breakDue ? <BreakBanner resolved={resolved} onBack={ackBreak} /> : null}
      <div className="filters">
        <Field label="Language"><Select value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l, label: LANG_WORDS[l] }))} emptyLabel="All my languages" /></Field>
        <button type="button" className="secondary" onClick={() => load(false)}>Refresh</button>
      </div>
      <Problem err={err} what="the appeals list" />
      {!err && !loading && items.length === 0 && !cursor ? <div className="empty">No appeals are waiting.</div> : null}
      {loading && items.length === 0 && !err ? <div className="empty loading"><span className="spinner" />Loading…</div> : null}
      <div className="nb-tm-list">{items.map((a) => <AppealCard key={a.id} a={a} locked={breakDue} onDone={done} />)}</div>
      {cursor ? <div className="toolbar"><button type="button" className="secondary" disabled={loading} onClick={() => load(true)}>Show more</button></div> : null}
    </div>
  )
}
