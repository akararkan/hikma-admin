import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useAction, useLoad, fmtDate } from '../../../util'
import { DataTable, Err, Ok, Note, Field, Confirm, Badge, Loading } from '../../../components/ui'
import { Callout, useCan } from '../../../components/nibras'

const LANG_LABEL = { en: 'English', ar: 'Arabic', ckb: 'Sorani', kmr: 'Kurmanji' }
const LANGS = ['en', 'ar', 'ckb', 'kmr']
const RTL = new Set(['ar', 'ckb'])

/** Sensitive searches get a support card above the results and are removed from suggestions and trending. */
export default function SensitiveTab() {
  const canAct = useCan('ADMIN')
  const act = useAction()
  const list = useLoad(() => TagSearchApi.sensitiveTerms(), [])
  const [term, setTerm] = useState('')
  const [supportKey, setSupportKey] = useState('support.default')
  const [confirm, setConfirm] = useState(null)   // {kind:'add'} | {kind:'rm', term}
  const terms = list.data?.terms || []
  const cards = list.data?.supportCards || {}
  const keys = Array.from(new Set(['support.default', ...terms.map((t) => t.supportKey), ...Object.keys(cards)])).sort()

  const add = async () => {
    const r = await act.run(() => TagSearchApi.addSensitive(term.trim(), supportKey.trim() || 'support.default'), 'Saved.')
    if (r) { setTerm(''); setConfirm(null); list.reload?.() }
  }
  const remove = async (t) => {
    const r = await act.run(() => TagSearchApi.removeSensitive(t), 'Removed.')
    if (r) { setConfirm(null); list.reload?.() }
  }

  return (
    <div>
      <Callout kind="muted" title="Needs a qualified person">
        Which words belong here, and what the support card says, are decisions for someone with the right expertise (for example about self-harm or eating disorders). The list and the wording start empty. Nothing here is a default recommendation.
      </Callout>

      <div className="card">
        <h2>Saved sensitive searches</h2>
        <Err e={list.err} /><Loading on={list.loading} />
        <DataTable
          columns={[
            { label: 'Word or phrase', render: (r) => <strong dir="auto">{r.term}</strong> },
            { key: 'supportKey', label: 'Support card' },
            { label: 'Saved by', render: (r) => (r.source === 'CONFIG' ? <Badge kind="gray">server settings</Badge> : <Badge kind="blue">admin</Badge>) },
            { label: 'Added', render: (r) => (r.createdAt ? fmtDate(r.createdAt) : <span className="muted">—</span>) },
            { label: '', render: (r) => (r.source === 'ADMIN'
              ? <button className="danger small" disabled={!canAct || act.busy} onClick={() => { act.clear(); setConfirm({ kind: 'rm', term: r.term }) }}>Remove</button>
              : <span className="muted">change in settings</span>) },
          ]}
          rows={terms}
          rowKey={(r) => `${r.source}:${r.term}`}
          empty="No sensitive searches are saved."
        />
      </div>

      <div className="card">
        <h2>Add a sensitive search</h2>
        <div className="row">
          <Field label="Word or phrase"><input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="in any script" dir="auto" /></Field>
          <Field label="Support card key"><input value={supportKey} onChange={(e) => setSupportKey(e.target.value)} /></Field>
          <button disabled={!canAct || term.trim().length < 2 || act.busy} onClick={() => { act.clear(); setConfirm({ kind: 'add' }) }}>Add</button>
        </div>
      </div>

      {keys.map((k) => <CardEditor key={k} supportKey={k} saved={cards[k] || {}} canAct={canAct} onSaved={() => list.reload?.()} />)}

      {!canAct && <Note>Only an ADMIN can change this list or the card wording.</Note>}
      <Err e={act.err} /><Ok msg={act.ok} />
      {confirm?.kind === 'add' && <Confirm title="Add this sensitive search?" danger={false} confirmLabel="Add" busy={act.busy} onClose={() => setConfirm(null)}
        message={`Searches for "${term.trim()}" will show the "${supportKey.trim() || 'support.default'}" card and will not be suggested or trending.`} onConfirm={add} />}
      {confirm?.kind === 'rm' && <Confirm title="Remove this sensitive search?" confirmLabel="Remove" busy={act.busy} onClose={() => setConfirm(null)}
        message={`"${confirm.term}" will behave like a normal search again.`} onConfirm={() => remove(confirm.term)} />}
    </div>
  )
}

/** The owner's wording of one support card, per language. Empty title and text removes that language. */
function CardEditor({ supportKey, saved, canAct, onSaved }) {
  const act = useAction()
  const [draft, setDraft] = useState(() => Object.fromEntries(LANGS.map((l) => [l, { title: '', body: '', linkUrl: '', linkLabel: '', ...(saved[l] || {}) }])))
  const set = (l, f, v) => setDraft((d) => ({ ...d, [l]: { ...d[l], [f]: v } }))
  const save = async () => {
    const body = Object.fromEntries(LANGS.map((l) => [l, draft[l]]))
    const r = await act.run(() => TagSearchApi.saveSupportCard(supportKey, body), 'Card saved.')
    if (r) onSaved()
  }
  return (
    <div className="card">
      <h2>Support card “{supportKey}”</h2>
      <Note>Shown above the results of a matching search, in the reader’s language (English if that language is empty). Links must start with https:// or tel:. Arabic and Kurdish text needs a native proofreader.</Note>
      {LANGS.map((l) => (
        <fieldset key={l} className="nb-fieldset">
          <legend>{LANG_LABEL[l]} {saved[l] ? <Badge kind="green">saved</Badge> : <Badge kind="gray">empty</Badge>}</legend>
          <div className="row">
            <Field label="Title"><input dir={RTL.has(l) ? 'rtl' : 'auto'} maxLength={120} value={draft[l].title || ''} onChange={(e) => set(l, 'title', e.target.value)} /></Field>
            <Field label="Link (https:// or tel:)"><input dir="ltr" maxLength={300} value={draft[l].linkUrl || ''} onChange={(e) => set(l, 'linkUrl', e.target.value)} /></Field>
            <Field label="Link text"><input dir={RTL.has(l) ? 'rtl' : 'auto'} maxLength={80} value={draft[l].linkLabel || ''} onChange={(e) => set(l, 'linkLabel', e.target.value)} /></Field>
          </div>
          <Field label="Text"><textarea dir={RTL.has(l) ? 'rtl' : 'auto'} maxLength={1000} rows={3} value={draft[l].body || ''} onChange={(e) => set(l, 'body', e.target.value)} /></Field>
        </fieldset>
      ))}
      <button disabled={!canAct || act.busy} onClick={save}>Save card</button>
      <Err e={act.err} /><Ok msg={act.ok} />
    </div>
  )
}
