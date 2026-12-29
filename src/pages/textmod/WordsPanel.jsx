import React, { useCallback, useEffect, useRef, useState } from 'react'
import { TextModApi } from '../../api'
import { Badge, Field, Note, Ok, Select, Warn } from '../../components/ui'
import { useTextMod } from './TextModContext.jsx'
import { Problem, when } from './common.jsx'
import {
  LANGS, LANG_WORDS, LEX_CATEGORIES, CATEGORY_WORDS, LEX_MATCHES, MAX_LEXICON, CSV_HEADER, LIMITS,
  validateEntry, explainEntryCode, parseLexiconCsv, parseAllowedSet, testBody, readTestAnswer, fingerprint, testStillValid, approveBlockReason, describeError, HIDDEN_TERM_DECOY,
} from './textmodModel.js'

const BLANK = { term: '', lang: 'en', category: 'profanity', severity: '1', match: 'word' }

/* The reviewer's "must stay allowed" set: pasted here for THIS session, held in this component's memory, sent only to POST lexicon/test,
   gone when the page closes or on "Clear". It is never written to the browser's storage and never sent anywhere else. */
function AllowedSet({ text, setText }) {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim()).length
  return (
    <div className="card" data-testid="allowed-set">
      <h2>My must-stay-allowed set</h2>
      <p className="footnote">
        Ordinary sentences and real names that must never be caught (BRIEF 5.4). Paste them here, one per line. They are kept in this page's memory only,
        sent only to the server's test, and gone when you close the page. Every new or changed word is tested against them before it can be saved.
      </p>
      <textarea
        rows={5} value={text} onChange={(e) => setText(e.target.value)}
        name="allowed-set-not-stored" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} dir="auto"
        aria-label="Must-stay-allowed set, one per line"
      />
      <div className="toolbar">
        <span className="footnote">{lines} line{lines === 1 ? '' : 's'} in memory</span>
        <button type="button" className="secondary small" disabled={!text} onClick={() => setText('')}>Clear the set</button>
      </div>
    </div>
  )
}

/** Run candidates through POST lexicon/test. Returns {state:'idle'|'running'|'passed'|'refused'|'error', ...}; the result belongs to the exact entries tested. */
function useTester() {
  const [res, setRes] = useState({ state: 'idle' })
  const run = async (entries, setLines) => {
    const set = parseAllowedSet(setLines)
    if (!set.ok) { setRes({ state: 'error', message: set.message }); return false }
    setRes({ state: 'running' })
    try {
      const ans = await TextModApi.testLexicon(testBody(entries, set.lines))
      const r = readTestAnswer(ans, set.lines)
      setRes(r.passed ? { state: 'passed', fp: fingerprint(entries, set.lines), count: entries.length } : { state: 'refused', collisions: r.collisions, fp: fingerprint(entries, set.lines) })
      return r.passed
    } catch (e) { setRes({ state: 'error', message: describeError(e, 'the word-list test'), err: e }); return false }
  }
  return [res, run, () => setRes({ state: 'idle' })]
}

function TestResult({ res, valid = true }) {
  if (res.state === 'idle') return null
  if (res.state === 'passed' && !valid) return <div className="banner error" data-testid="test-stale">The entry or your must-stay-allowed set changed since the test. Test again before saving.</div>
  if (res.state === 'running') return <p className="footnote">Testing…</p>
  if (res.state === 'passed') return <div className="banner ok" data-testid="test-passed">Test passed: none of the {res.count} entr{res.count === 1 ? 'y' : 'ies'} matches anything in your set.</div>
  if (res.state === 'refused') {
    return (
      <div className="banner error" role="alert" data-testid="test-refused">
        <strong>Refused: a change would catch something that must stay allowed.</strong>
        <ul>{res.collisions.map((c, i) => <li key={i}>Entry {c.candidate} collides with line {c.line} of your set.{c.lineText ? <> <span className="nb-tm-quote" dir="auto">{c.lineText}</span></> : null}</li>)}</ul>
        {res.collisions.length === 0 ? <p>The server refused the test but named no line.</p> : null}
      </div>
    )
  }
  return <div className="banner error">{res.message}</div>
}

function EntryForm({ initial, replacesId, allowedText, onSaved, onCancel }) {
  const [f, setF] = useState(initial || BLANK)
  const [res, run, reset] = useTester()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k, v) => { setF((s) => ({ ...s, [k]: v })); reset() }
  const v = validateEntry(f)
  const passed = v.ok && testStillValid(res, [v.value], allowedText)
  const save = async () => {
    if (!passed) return
    setBusy(true); setErr(null)
    try { await TextModApi.addLexicon({ ...v.value, ...(replacesId ? { replacesId } : {}) }); onSaved() } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  return (
    <div className="card" data-testid="entry-form">
      <h2>{replacesId ? 'Change a word-list entry' : 'Add a word-list entry'}</h2>
      <p className="footnote">The entry is saved as <strong>waiting for approval</strong>. Nothing goes live on one person's word: a different person must approve it. Type it yourself. Nothing is suggested or prefilled.</p>
      <div className="nb-tm-formgrid">
        <Field label="Term (a word, a word start, or a phrase)"><input value={f.term} onChange={(e) => set('term', e.target.value)} autoComplete="off" spellCheck={false} dir="auto" maxLength={200} /></Field>
        <Field label="Language"><Select allowEmpty={false} value={f.lang} onChange={(x) => set('lang', x)} options={[...LANGS, 'any'].map((l) => ({ value: l, label: LANG_WORDS[l] }))} /></Field>
        <Field label="Category"><Select allowEmpty={false} value={f.category} onChange={(x) => set('category', x)} options={LEX_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_WORDS[c] }))} /></Field>
        <Field label="Severity (1 to 3)"><Select allowEmpty={false} value={String(f.severity)} onChange={(x) => set('severity', x)} options={['1', '2', '3']} /></Field>
        <Field label="Match"><Select allowEmpty={false} value={f.match} onChange={(x) => set('match', x)} options={LEX_MATCHES.map((m) => ({ value: m, label: { word: 'word (a whole word, 2+ letters)', prefix: 'prefix (word family, 3+ letters)', phrase: 'phrase (2+ words)' }[m] }))} /></Field>
      </div>
      {f.lang === 'any' ? <Note>Use "Any language" only when the word is rude in every language. A word rude in Arabic but ordinary in Kurdish gets Arabic only.</Note> : null}
      {f.term && !v.ok ? <div className="banner error">{explainEntryCode(v.code)}</div> : null}
      <TestResult res={res} valid={passed} />
      <Problem err={err} what="the word list" />
      <div className="toolbar">
        <button type="button" className="secondary" disabled={!v.ok || res.state === 'running'} onClick={() => v.ok && run([v.value], allowedText)}>Test against my set</button>
        <button type="button" disabled={!passed || busy} title={passed ? undefined : 'Test against your set first. A passing test is needed for exactly these values and the set as it is now.'} onClick={save}>Save for approval</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function ImportForm({ allowedText, onSaved, onCancel }) {
  const [csv, setCsv] = useState('')
  const [parsed, setParsed] = useState(null)
  const [res, run, reset] = useTester()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [sent, setSent] = useState(null)
  const fileRef = useRef(null)

  const read = (text) => { setCsv(text); setParsed(text.trim() ? parseLexiconCsv(text) : null); reset(); setSent(null) }
  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > LIMITS.csvBytes) { setParsed({ ok: false, entries: [], errors: [{ row: 0, message: `The file is larger than ${LIMITS.csvBytes / 1024 / 1024} MB.` }], warnings: [], rows: 0 }); return }
    read(await file.text())
  }
  const passed = !!parsed?.ok && testStillValid(res, parsed.entries, allowedText)
  const send = async () => {
    if (!passed) return
    setBusy(true); setErr(null)
    try { const a = await TextModApi.importLexicon({ entries: parsed.entries }); setSent(a || {}); onSaved?.(); setCsv(''); setParsed(null); reset() } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  return (
    <div className="card" data-testid="import-form">
      <h2>Import a CSV</h2>
      <p className="footnote">
        The first line must be exactly <code>{CSV_HEADER.join(',')}</code>. At most {MAX_LEXICON.toLocaleString('en-US')} entries and {LIMITS.csvBytes / 1024 / 1024} MB. The file is read on this computer;
        only checked rows are sent, as waiting for approval. Nothing is kept in this app or in the browser.
      </p>
      <div className="toolbar">
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onFile} aria-label="Choose a CSV file" />
        <button type="button" className="secondary small" onClick={() => { read(''); if (fileRef.current) fileRef.current.value = '' }}>Clear</button>
      </div>
      <Field label="Or paste CSV text">
        <textarea rows={4} value={csv} onChange={(e) => read(e.target.value)} autoComplete="off" spellCheck={false} dir="auto" name="csv-not-stored" />
      </Field>
      {parsed ? (
        parsed.ok
          ? <div className="banner ok" data-testid="csv-ok">{parsed.entries.length} entr{parsed.entries.length === 1 ? 'y is' : 'ies are'} valid and ready to test.{parsed.warnings.length ? ` ${parsed.warnings.length} repeated row(s) noted.` : ''}</div>
          : (
            <div className="banner error" data-testid="csv-errors">
              <strong>The file cannot be imported yet.</strong>
              <ul>{parsed.errors.slice(0, 30).map((e, i) => <li key={i}>{e.message}</li>)}</ul>
              {parsed.errors.length > 30 ? <p>…and {parsed.errors.length - 30} more.</p> : null}
            </div>
          )
      ) : null}
      <TestResult res={res} valid={passed} />
      <Problem err={err} what="the word-list import" />
      {sent ? <Ok msg={`Sent. ${sent.created != null ? `${sent.created} entries are waiting for approval.` : 'The entries are waiting for approval.'}`} /> : null}
      <div className="toolbar">
        <button type="button" className="secondary" disabled={!parsed?.ok || res.state === 'running'} onClick={() => run(parsed.entries, allowedText)}>Test all against my set</button>
        <button type="button" disabled={!passed || busy} title={passed ? undefined : 'Every row must be valid and the test must pass first.'} onClick={send}>Send for approval</button>
        <button type="button" className="secondary" onClick={onCancel}>Close</button>
      </div>
    </div>
  )
}

export default function WordsPanel() {
  const { viewerId } = useTextMod()
  const [allowed, setAllowed] = useState('')         // the "must stay allowed" set: memory only
  const [state, setState] = useState('pending')
  const [lang, setLang] = useState(undefined)
  const [show, setShow] = useState(false)             // terms are hidden until asked for
  const [form, setForm] = useState(null)               // {initial, replacesId} | null
  const [importing, setImporting] = useState(false)
  const [items, setItems] = useState([]); const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true); const [err, setErr] = useState(null)
  const [rowErr, setRowErr] = useState({}); const [okMsg, setOkMsg] = useState(null)
  const seq = useRef(0)

  const load = useCallback(async (more) => {
    const id = ++seq.current
    setLoading(true); setErr(null)
    try {
      const d = await TextModApi.lexicon({ state, lang, cursor: more ? cursor : undefined })
      if (id !== seq.current) return
      const rows = Array.isArray(d?.items) ? d.items : []
      setItems((old) => (more ? [...old, ...rows] : rows)); setCursor(d?.nextCursor || null)
    } catch (e) { if (id === seq.current) { setErr(e); if (!more) setItems([]) } } finally { if (id === seq.current) setLoading(false) }
  }, [state, lang, cursor])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(false) }, [state, lang])

  const act = async (id, fn, msg) => {
    setRowErr((r) => ({ ...r, [id]: null })); setOkMsg(null)
    try { await fn(); setOkMsg(msg); load(false) } catch (e) { setRowErr((r) => ({ ...r, [id]: e })) }
  }

  return (
    <div>
      <Warn>
        Word-list entries are sensitive. They are typed by native-speaking reviewers, here, and nowhere else: nothing is prefilled, seeded or suggested, nothing is
        stored in this app, and terms stay hidden below until you press <strong>Show words</strong>. Never copy them into chat, email or a ticket.
      </Warn>
      <Note>Every entry has an author and a <strong>different</strong> approver. A change goes live within 60 seconds of approval.</Note>
      <AllowedSet text={allowed} setText={setAllowed} />
      <div className="toolbar">
        <button type="button" onClick={() => { setForm({ initial: null, replacesId: null }); setImporting(false) }}>+ Add an entry</button>
        <button type="button" className="secondary" onClick={() => { setImporting(true); setForm(null) }}>Import a CSV</button>
        <button type="button" className="secondary" onClick={() => setShow((s) => !s)} aria-pressed={show}>{show ? 'Hide words' : 'Show words'}</button>
      </div>
      {form ? <EntryForm key={form.replacesId || 'new'} initial={form.initial} replacesId={form.replacesId} allowedText={allowed} onCancel={() => setForm(null)} onSaved={() => { setForm(null); setOkMsg('Saved. It is waiting for a different person to approve it.'); setState('pending'); load(false) }} /> : null}
      {importing ? <ImportForm allowedText={allowed} onCancel={() => setImporting(false)} onSaved={() => { setState('pending'); load(false) }} /> : null}
      <Ok msg={okMsg} />
      <div className="filters">
        <Field label="Show"><Select allowEmpty={false} value={state} onChange={setState} options={[{ value: 'pending', label: 'Waiting for approval' }, { value: 'active', label: 'Live' }, { value: 'disabled', label: 'Disabled' }]} /></Field>
        <Field label="Language"><Select value={lang} onChange={setLang} options={[...LANGS, 'any'].map((l) => ({ value: l, label: LANG_WORDS[l] }))} emptyLabel="All languages" /></Field>
        <button type="button" className="secondary" onClick={() => load(false)}>Refresh</button>
      </div>
      <Problem err={err} what="the word list" />
      {!err && !loading && items.length === 0 ? <div className="empty">{state === 'pending' ? 'Nothing is waiting for approval.' : 'No entries here.'}</div> : null}
      {items.length > 0 ? (
        <div className="table-wrap">
          <table className="table" data-testid="lexicon-table">
            <thead><tr><th>Term</th><th>Language</th><th>Category</th><th>Severity</th><th>Match</th><th>Approval</th><th>Written by</th><th>Approved by</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map((e) => {
                const why = approveBlockReason(e, viewerId)
                return (
                  <tr key={e.id}>
                    <td><span className={`nb-tm-term${show ? '' : ' blurred'}`} dir="auto" aria-hidden={show ? undefined : 'true'} data-blurred={show ? 'false' : 'true'}>{show ? e.term : HIDDEN_TERM_DECOY}</span></td>
                    <td>{e.lang}</td><td>{CATEGORY_WORDS[e.category] || e.category}</td><td>{e.severity}</td><td>{e.match}</td>
                    <td>{e.state === 'pending' ? <Badge kind="blue">Waiting for approval</Badge> : e.state === 'active' ? <Badge kind="green">Live</Badge> : <Badge kind="gray">Disabled</Badge>}</td>
                    <td>{e.authoredByMe ? 'You' : (e.authorName || (e.authorId ? String(e.authorId).slice(0, 8) : ''))}<div className="footnote">{when(e.createdAt)}</div></td>
                    <td>{e.approverName || (e.approverId ? String(e.approverId).slice(0, 8) : '')}</td>
                    <td>
                      <div className="row-actions">
                        {e.state === 'pending' ? <button type="button" className="small" disabled={!!why} title={why || 'Approve this entry'} onClick={() => act(e.id, () => TextModApi.approveLexicon(e.id), 'Approved. It goes live within 60 seconds.')}>Approve</button> : null}
                        {e.state !== 'disabled' ? <button type="button" className="secondary small" onClick={() => act(e.id, () => TextModApi.disableLexicon(e.id), 'Disabled.')}>Disable</button> : null}
                        {e.state !== 'disabled' ? <button type="button" className="secondary small" onClick={() => { setImporting(false); setForm({ initial: { term: e.term, lang: e.lang, category: e.category, severity: String(e.severity), match: e.match }, replacesId: e.id }); window.scrollTo?.({ top: 0 }) }}>Edit</button> : null}
                      </div>
                      {why && e.state === 'pending' ? <div className="footnote" data-testid="approve-why">{why}</div> : null}
                      {rowErr[e.id] ? <Problem err={rowErr[e.id]} what="this entry" /> : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {cursor ? <div className="toolbar"><button type="button" className="secondary" disabled={loading} onClick={() => load(true)}>Show more</button></div> : null}
      <p className="footnote">Limits: a term is at most {LIMITS.termChars} characters, the list at most {MAX_LEXICON.toLocaleString('en-US')} entries. The server checks the spelling-variant form (the skeleton) and has the last word.</p>
    </div>
  )
}
