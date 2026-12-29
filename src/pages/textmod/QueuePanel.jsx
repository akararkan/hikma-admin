import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { TextModApi } from '../../api'
import { Confirm, Err, Note, Field, Select, Badge } from '../../components/ui'
import { useTextMod } from './TextModContext.jsx'
import Blurred from './Blurred.jsx'
import BreakBanner from './BreakBanner.jsx'
import { Problem, Chip, when } from './common.jsx'
import {
  LANGS, LANG_WORDS, SURFACE_WORDS, ACTION_WORDS, PRIORITY_WORDS, RESOLVE_WORDS, NOTE_MAX, normalizeQueueItem, signalChips,
  priorityChoicesFor, validateNote, resolveBody, describeError,
} from './textmodModel.js'

function ItemCard({ item, locked, onResolved }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const v = validateNote(note)

  const send = async (result) => {
    if (!v.ok) return
    setBusy(true); setErr(null)
    try {
      await TextModApi.resolve(item.id, resolveBody(result, note))
      onResolved(item.id, result)
    } catch (e) { setErr(e); setConfirm(false) } finally { setBusy(false) }
  }

  return (
    <article className="card nb-tm-item" data-priority={item.priority} aria-label={`Queue item, priority ${item.priority}`}>
      <div className="nb-tm-itemhead">
        <Badge kind={item.priority === 1 ? 'err' : item.priority === 2 ? 'red' : 'gray'}>{PRIORITY_WORDS[item.priority]}</Badge>
        {item.action ? <Chip>{ACTION_WORDS[item.action] || item.action}</Chip> : null}
        <Chip>{SURFACE_WORDS[item.surface] || item.surface || 'unknown place'}</Chip>
        <Chip>Language guess: {item.lang}</Chip>
        {item.legalHold ? <Chip>Legal hold</Chip> : null}
        <span className="footnote nb-tm-when">{when(item.createdAt)}</span>
      </div>
      <div className="nb-tm-chips" aria-label="Signals that fired">
        {signalChips(item).map((c) => <Chip key={c.key} kind="signal">{c.label}</Chip>)}
      </div>
      <Blurred
        text={item.noPreview ? null : item.text}
        label="Text snapshot"
        locked={locked}
        lockedWhy={locked ? 'Take your break first.' : ''}
        empty={item.priority === 1 ? 'Child-safety item: no preview. Follow the written procedure.' : 'No preview for this item.'}
      />
      <Field label={`Note for the audit trail (optional, up to ${NOTE_MAX} characters). Do not copy the text into it.`}>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX + 100} autoComplete="off" />
      </Field>
      {!v.ok ? <div className="banner error">{v.message}</div> : null}
      <Problem err={err} what="this item" />
      <div className="nb-tm-actions">
        <button type="button" disabled={busy || !v.ok} title={RESOLVE_WORDS.upheld} onClick={() => send('upheld')}>Uphold</button>
        <button type="button" className="secondary" disabled={busy || !v.ok} title={RESOLVE_WORDS.overturned} onClick={() => send('overturned')}>Overturn</button>
        <button type="button" className="secondary" disabled={busy || !v.ok} title={RESOLVE_WORDS.escalated} onClick={() => setConfirm(true)}>Escalate</button>
      </div>
      {confirm ? (
        <Confirm
          title="Escalate this item?"
          message={<span>A lead will decide it. It leaves your queue. {item.priority === 1 ? 'Child-safety items must follow the written procedure.' : ''}</span>}
          confirmLabel="Yes, escalate"
          danger={false}
          busy={busy}
          onConfirm={() => send('escalated')}
          onClose={() => setConfirm(false)}
        />
      ) : null}
    </article>
  )
}

export default function QueuePanel() {
  const { abilities, resolved, onResolved, breakDue, ackBreak, reloadStatus } = useTextMod()
  const prios = priorityChoicesFor(abilities)
  const [lang, setLang] = useState(undefined)
  const [priority, setPriority] = useState(prios.length === 1 ? String(prios[0]) : undefined)
  const [items, setItems] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(null)
  const seq = useRef(0)

  const load = useCallback(async (more) => {
    const id = ++seq.current
    setLoading(true); setErr(null)
    try {
      const d = await TextModApi.queue({ lang, priority, cursor: more ? cursor : undefined })
      if (id !== seq.current) return
      const rows = (Array.isArray(d?.items) ? d.items : []).map(normalizeQueueItem).filter((x) => x.id != null)
      // The server sets the order (priority, then age, mixed so nobody only gets the worst). It is kept exactly as sent.
      setItems((old) => (more ? [...old, ...rows.filter((r) => !old.some((o) => o.id === r.id))] : rows))
      setCursor(d?.nextCursor || null)
    } catch (e) { if (id === seq.current) { setErr(e); if (!more) setItems([]) } } finally { if (id === seq.current) setLoading(false) }
  }, [lang, priority, cursor])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(false) }, [lang, priority])

  // Every card on screen was resolved but the server has more: ask for the next page instead of saying "nothing is waiting".
  useEffect(() => { if (!loading && !err && items.length === 0 && cursor) load(true) }, [loading, err, items.length, cursor]) // eslint-disable-line react-hooks/exhaustive-deps

  const done = (id) => { setItems((xs) => xs.filter((x) => x.id !== id)); onResolved(); reloadStatus?.() }

  return (
    <div>
      <Note>
        The server sets the order: priority 1 (child safety), 2 (held or blocked), 3 (hidden behind a warning), then oldest first, mixed so nobody
        reads only the worst items. Every text starts hidden. You decide with <strong>Reveal text</strong>. Older automatic checks live on{' '}
        <Link to="/moderation/review">New posts to check (AI)</Link>.
      </Note>
      <p className="footnote"><strong>Uphold</strong>: the decision was right and stays. <strong>Overturn</strong>: it was wrong, the text is restored and the strike is cancelled. <strong>Escalate</strong>: a lead decides.</p>
      <div className="toolbar nb-tm-counter" data-testid="session-counter">
        <strong>Resolved in this session: {resolved}</strong>
        <span className="footnote">A reminder to take a break comes every 20 items. This number is kept only while this page is open.</span>
      </div>
      {breakDue ? <BreakBanner resolved={resolved} onBack={ackBreak} /> : null}
      <div className="filters">
        <Field label="Language">
          <Select value={lang} onChange={setLang} options={[...LANGS].map((l) => ({ value: l, label: LANG_WORDS[l] }))} emptyLabel="All my languages" />
        </Field>
        {prios.length > 1 ? (
          <Field label="Priority">
            <Select value={priority} onChange={setPriority} options={prios.map((p) => ({ value: String(p), label: PRIORITY_WORDS[p] }))} emptyLabel="All priorities" />
          </Field>
        ) : <span className="footnote">Your list is for child-safety items (priority 1) only.</span>}
        <button type="button" className="secondary" onClick={() => load(false)}>Refresh</button>
      </div>
      <Problem err={err} what="the review queue" />
      {!err && !loading && items.length === 0 && !cursor ? <div className="empty">Nothing is waiting in this list. Thank you.</div> : null}
      {loading && items.length === 0 && !err ? <div className="empty loading"><span className="spinner" />Loading…</div> : null}
      <div className="nb-tm-list">
        {items.map((it) => <ItemCard key={it.id} item={it} locked={breakDue} onResolved={done} />)}
      </div>
      {cursor ? <div className="toolbar"><button type="button" className="secondary" disabled={loading} onClick={() => load(true)}>Show more</button></div> : null}
      {err && items.length > 0 ? <Err e={{ message: describeError(err, 'the review queue') }} /> : null}
    </div>
  )
}
