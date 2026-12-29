import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, useAction, useDebounced, fmtNum, fmtDate } from '../../../util'
import { DataTable, Err, Ok, Note, Field, Select, StatusBadge, Badge, Id, Modal, Loading, Tabs } from '../../../components/ui'
import FormModal from '../../../components/FormModal'
import { Callout, Facts, useCan } from '../../../components/nibras'
import { TAG_STATUS_OPTIONS, TAG_STATUS_EFFECT, ALIAS_KINDS, TRENDING_STATES, hashName, detailsText } from './labels'

const PAGE = 50

export default function TagsTab() {
  const [status, setStatus] = useState(undefined)
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 300)
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(null)
  const { data, err, loading, reload } = useLoad(
    () => TagSearchApi.tags({ status, q: dq || undefined, page, size: PAGE }),
    [status, dq, page],
  )
  const rows = Array.isArray(data) ? data : []
  return (
    <div>
      <div className="filters">
        <Field label="State"><Select value={status} onChange={(v) => { setPage(0); setStatus(v) }} options={TAG_STATUS_OPTIONS} emptyLabel="(any state)" /></Field>
        <Field label="Search by name"><input value={q} onChange={(e) => { setPage(0); setQ(e.target.value) }} placeholder="start of a tag name (any language)" /></Field>
        <button className="secondary" onClick={reload} title="GET /api/v1/admin/search/tags">Refresh the list</button>
      </div>
      <Err e={err} />
      <DataTable
        columns={[
          { label: 'Tag', render: (r) => <strong dir="auto">{hashName(r.display_name)}</strong> },
          { key: 'canonical_key', label: 'Key' },
          { key: 'language', label: 'Language' },
          { key: 'kind', label: 'Kind' },
          { label: 'State', render: (r) => <StatusBadge value={r.status} /> },
          { label: 'Visible posts', render: (r) => fmtNum(r.post_count) },
          { label: 'Merged into', render: (r) => (r.merged_into ? <Id v={r.merged_into} /> : <span className="muted">—</span>) },
          { label: 'Created', render: (r) => fmtDate(r.created_at) },
        ]}
        rows={rows}
        rowKey={(r) => r.id}
        onRow={setOpen}
        loading={loading}
        empty="No tags match these filters."
      />
      <div className="row pager">
        <button className="small secondary" disabled={page <= 0} onClick={() => setPage(page - 1)}>← Back</button>
        <span>Page {page + 1}</span>
        <button className="small secondary" disabled={rows.length < PAGE} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
      <Note>"Visible posts" counts only approved, visible posts — a pending, held, rejected or deleted post never raises it. Click a row to open the tag.</Note>
      {open && <TagDetail tag={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  )
}

export function TagDetail({ tag, onClose, onChanged }) {
  const canAct = useCan('ADMIN')
  const act = useAction()
  const [tab, setTab] = useState('actions')
  const [form, setForm] = useState(null)
  const [ban, setBan] = useState(false)
  const header = useLoad(() => TagSearchApi.tagPage(tag.canonical_key).catch(() => null), [tag.canonical_key])
  const audit = useLoad(() => TagSearchApi.audit({ tagId: tag.id, limit: 30 }), [tag.id])
  const [current, setCurrent] = useState(tag)

  const done = (msg) => { act.setOk(msg); onChanged(); audit.reload() }
  const setState = async (status, reason) => {
    await TagSearchApi.setStatus(current.id, status, reason)
    setCurrent((c) => ({ ...c, status }))
    done(`State is now ${status}.`)
  }
  const related = header.data?.relatedTags || []

  return (
    <Modal title={`${hashName(current.display_name)} — tag`} onClose={onClose} wide>
      <Facts rows={[
        ['State', <StatusBadge key="s" value={current.status} />],
        ['What this state means', TAG_STATUS_EFFECT[current.status]],
        ['Key', current.canonical_key],
        ['Loose key (typed without special letters)', current.loose_key],
        ['Language / kind', [current.language, current.kind].filter(Boolean).join(' · ') || null],
        ['Visible posts', fmtNum(current.post_count)],
        ['Merged into tag', current.merged_into ? <Id key="m" v={current.merged_into} /> : null],
        ['Tag id', <Id key="i" v={current.id} />],
      ]} />
      <Tabs tabs={[{ id: 'actions', label: 'What you can do' }, { id: 'related', label: 'Related tags' }, { id: 'audit', label: 'History' }]} active={tab} onChange={setTab} />
      <Err e={act.err} /><Ok msg={act.ok} />
      {tab === 'actions' && (
        <div>
          {!canAct && <Note>Only an ADMIN can change tags.</Note>}
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {current.status !== 'ACTIVE' && <button disabled={!canAct} onClick={() => setForm('activate')}>Make normal again</button>}
            {current.status !== 'RESTRICTED' && <button className="secondary" disabled={!canAct} onClick={() => setForm('restrict')}>Restrict (do not promote)</button>}
            {current.status !== 'HIDDEN' && <button className="secondary" disabled={!canAct} onClick={() => setForm('hide')}>Hide</button>}
            {current.status !== 'BANNED' && <button className="danger" disabled={!canAct} onClick={() => setBan(true)}>Ban…</button>}
            <button className="secondary" disabled={!canAct || current.merged_into} onClick={() => setForm('merge')}>Merge into another tag…</button>
            <button className="secondary" disabled={!canAct} onClick={() => setForm('alias')}>Add a spelling or translation…</button>
            <button className="secondary" disabled={!canAct} onClick={() => setForm('describe')}>Write a short description…</button>
            <button className="secondary" disabled={!canAct || current.status !== 'ACTIVE'} onClick={() => setForm('pin')}>Trending: pin or suppress…</button>
          </div>
          <Note>Every action asks for a reason and is written to the tag history below and to the admin history.</Note>
        </div>
      )}
      {tab === 'related' && (
        <div>
          <Loading on={header.loading} />
          {header.data == null && !header.loading && <Note>No tag page for this state: hidden and banned tags have none, and the public page answers "not found".</Note>}
          {header.data && (
            <>
              <Facts rows={[['Public post count', fmtNum(header.data.postCount)], ['People can follow it', header.data.followEnabled ? 'yes' : 'no']]} />
              {related.length === 0 ? <div className="empty">No related tags yet (only normal tags are shown, and they need enough shared posts).</div>
                : <div className="nb-pillrow">{related.map((t) => <Badge key={t.key} kind="blue">{t.displayName}</Badge>)}</div>}
            </>
          )}
        </div>
      )}
      {tab === 'audit' && (
        <div>
          <Err e={audit.err} />
          <DataTable
            columns={[
              { label: 'When', render: (r) => fmtDate(r.created_at) },
              { key: 'action', label: 'What' },
              { label: 'By', render: (r) => <Id v={r.admin_id} /> },
              { label: 'Details', render: (r) => <span className="muted">{detailsText(r.details)}</span> },
            ]}
            rows={Array.isArray(audit.data) ? audit.data : []}
            rowKey={(r) => r.id}
            loading={audit.loading}
            empty="No actions on this tag yet."
          />
        </div>
      )}

      {form === 'activate' && (
        <FormModal title="Make this tag normal again" submitLabel="Make normal" onClose={() => setForm(null)}
          intro={TAG_STATUS_EFFECT.ACTIVE}
          fields={[{ name: 'reason', label: 'Reason', required: true, placeholder: 'e.g. checked, nothing wrong' }]}
          onSubmit={async (v) => { await setState('ACTIVE', String(v.reason).trim()); setForm(null) }} />
      )}
      {form === 'restrict' && (
        <FormModal title="Restrict this tag" submitLabel="Restrict" onClose={() => setForm(null)}
          intro={TAG_STATUS_EFFECT.RESTRICTED}
          fields={[{ name: 'reason', label: 'Reason', required: true }]}
          onSubmit={async (v) => { await setState('RESTRICTED', String(v.reason).trim()); setForm(null) }} />
      )}
      {form === 'hide' && (
        <FormModal title="Hide this tag" submitLabel="Hide" danger onClose={() => setForm(null)}
          intro={TAG_STATUS_EFFECT.HIDDEN}
          fields={[{ name: 'reason', label: 'Reason', required: true }]}
          onSubmit={async (v) => { await setState('HIDDEN', String(v.reason).trim()); setForm(null) }} />
      )}
      {ban && (
        <FormModal title="Ban this tag" submitLabel="Ban the tag" danger requireText="BAN" onClose={() => setBan(false)}
          intro={`${TAG_STATUS_EFFECT.BANNED} This is hard to undo: removed tag links on posts are not restored by lifting the ban.`}
          fields={[{ name: 'reason', label: 'Reason (kept in the history)', required: true }]}
          onSubmit={async (v) => { await setState('BANNED', String(v.reason).trim()); setBan(false) }} />
      )}
      {form === 'merge' && <MergeForm from={current} onClose={() => setForm(null)} onDone={(n) => { setForm(null); done(`Merged. ${n} post(s) are being re-indexed.`); setCurrent((c) => ({ ...c, merged_into: 'just merged' })) }} />}
      {form === 'alias' && (
        <FormModal title="Add a spelling, translation or synonym" submitLabel="Add" onClose={() => setForm(null)}
          intro="The new word will find this tag. If you do not approve it now it waits in the 'Spellings & translations' list for someone to approve."
          fields={[
            { name: 'alias', label: 'The other word', required: true, placeholder: 'in any script' },
            { name: 'kind', label: 'What kind', type: 'select', options: ALIAS_KINDS, value: 'SYNONYM' },
            { name: 'approve', label: 'Approve it right now', type: 'checkbox', value: false },
          ]}
          onSubmit={async (v) => { await TagSearchApi.proposeAlias({ tagId: current.id, alias: String(v.alias).trim(), kind: v.kind || 'SYNONYM', approve: !!v.approve }); setForm(null); done('Saved.') }} />
      )}
      {form === 'describe' && (
        <FormModal title="Short description" submitLabel="Save" onClose={() => setForm(null)}
          intro="Shown on the tag page. Leave a language empty to skip it. Arabic, Sorani and Kurmanji text should be written or checked by a native speaker."
          fields={[
            { name: 'en', label: 'English', type: 'textarea' },
            { name: 'ar', label: 'Arabic', type: 'textarea' },
            { name: 'ckb', label: 'Sorani (Central Kurdish)', type: 'textarea' },
            { name: 'kmr', label: 'Kurmanji', type: 'textarea' },
          ]}
          onSubmit={async (v) => {
            const d = {}
            for (const k of ['en', 'ar', 'ckb', 'kmr']) if (v[k] && String(v[k]).trim()) d[k] = String(v[k]).trim()
            await TagSearchApi.setDescription(current.id, d); setForm(null); done('Description saved.')
          }} />
      )}
      {form === 'pin' && (
        <FormModal title="Trending: pin or suppress" submitLabel="Apply" onClose={() => setForm(null)}
          intro="Pinned tags are always shown in trending (for the language you choose). Suppressed tags are never shown. 'Let the numbers decide' removes the override."
          fields={[
            { name: 'state', label: 'What to do', type: 'select', options: TRENDING_STATES, value: 'PINNED' },
            { name: 'language', label: 'For which language (ALL = everyone)', value: 'ALL' },
          ]}
          onSubmit={async (v) => { await TagSearchApi.setTrending(current.id, String(v.language || 'ALL').trim() || 'ALL', v.state || 'PINNED'); setForm(null); done('Trending updated.') }} />
      )}
    </Modal>
  )
}

/** Pick the tag to keep by searching, then confirm with a reason. */
export function MergeForm({ from, onClose, onDone }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 300)
  const [target, setTarget] = useState(null)
  const [reason, setReason] = useState('')
  const act = useAction()
  const found = useLoad(() => (dq.trim() ? TagSearchApi.tags({ q: dq, size: 8 }) : Promise.resolve([])), [dq])
  const list = (Array.isArray(found.data) ? found.data : []).filter((t) => t.id !== from.id && !t.merged_into)
  const run = async () => {
    const r = await act.run(() => TagSearchApi.merge(from.id, target.id, reason.trim()))
    if (r) onDone(r.reindexed ?? 0)
  }
  return (
    <Modal title={`Merge ${hashName(from.display_name)} into another tag`} onClose={onClose}>
      <Callout kind="danger" title="Merging moves every post, follower and spelling">
        All posts and followers of {hashName(from.display_name)} move to the tag you choose. The old spelling keeps working as an approved alias. Affected posts are re-indexed in the background. Check the choice twice.
      </Callout>
      <Field label="Find the tag to keep"><input value={q} onChange={(e) => { setQ(e.target.value); setTarget(null) }} placeholder="start of its name" /></Field>
      <Loading on={found.loading} />
      {!target && list.length > 0 && (
        <div className="nb-pillrow">
          {list.map((t) => <button key={t.id} type="button" className="nb-pill" onClick={() => setTarget(t)}>{hashName(t.display_name)} · {fmtNum(t.post_count)}</button>)}
        </div>
      )}
      {target && <Note>Keep: <strong dir="auto">{hashName(target.display_name)}</strong> ({fmtNum(target.post_count)} posts)</Note>}
      <Field label="Reason (kept in the history)"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. same topic spelled two ways" /></Field>
      <Err e={act.err} />
      <div className="row">
        <button className="danger" disabled={!target || reason.trim().length < 3 || act.busy} onClick={run}>Merge</button>
        <button className="secondary" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}
