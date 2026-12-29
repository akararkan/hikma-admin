import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, useAction, fmtDate } from '../../../util'
import { DataTable, Err, Ok, Note, Field, Select, StatusBadge, Badge, Id, Confirm } from '../../../components/ui'
import FormModal from '../../../components/FormModal'
import { useCan } from '../../../components/nibras'
import { ALIAS_KINDS, hashName } from './labels'

/** The alias review queue: spellings, translations and transliterations wait here until a person approves them. */
export default function AliasesTab() {
  const canAct = useCan('ADMIN')
  const [pendingOnly, setPendingOnly] = useState('true')
  const { data, err, loading, reload } = useLoad(() => TagSearchApi.aliases({ pending: pendingOnly === 'true', limit: 200 }), [pendingOnly])
  const act = useAction()
  const [approve, setApprove] = useState(null)
  const [reject, setReject] = useState(null)
  const [add, setAdd] = useState(false)
  const rows = Array.isArray(data) ? data : []
  const kindLabel = (k) => ALIAS_KINDS.find((x) => x.value === k)?.label || k

  return (
    <div>
      <Note>Words that mean the same tag in another spelling, language or script. Suggested words are never applied until an ADMIN approves them: searching for an approved word finds the tag. The system never merges anything on its own.</Note>
      <div className="filters">
        <Field label="Show"><Select allowEmpty={false} value={pendingOnly} onChange={setPendingOnly} options={[{ value: 'true', label: 'Only waiting for approval' }, { value: 'false', label: 'All (waiting and approved)' }]} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
        <button disabled={!canAct} onClick={() => setAdd(true)}>Add one by hand…</button>
      </div>
      <Err e={err} /><Err e={act.err} /><Ok msg={act.ok} />
      <DataTable
        columns={[
          { label: 'Word', render: (r) => <strong dir="auto">{r.alias_key}</strong> },
          { label: 'Finds the tag', render: (r) => <span dir="auto">{hashName(r.display_name)} <Id v={r.tag_id} /></span> },
          { label: 'Kind', render: (r) => kindLabel(r.alias_kind) },
          { label: 'Suggested by', key: 'proposed_by' },
          { label: 'Status', render: (r) => (r.approved ? <StatusBadge value="APPROVED" /> : <Badge kind="blue">WAITING</Badge>) },
          { label: 'Added', render: (r) => fmtDate(r.created_at) },
          { label: '', render: (r) => (canAct ? (
            <span className="row" style={{ gap: 6 }}>
              {!r.approved && <button className="small" onClick={(e) => { e.stopPropagation(); act.clear(); setApprove(r) }}>Approve</button>}
              <button className="small danger" onClick={(e) => { e.stopPropagation(); act.clear(); setReject(r) }}>{r.approved ? 'Remove' : 'Reject'}</button>
            </span>
          ) : null) },
        ]}
        rows={rows}
        rowKey={(r) => r.alias_key}
        loading={loading}
        empty="Nothing is waiting. Suggested spellings and translations appear here."
      />
      {!canAct && <Note>Only an ADMIN can approve or reject.</Note>}
      {approve && (
        <Confirm title="Approve this word?" danger={false} confirmLabel="Approve" busy={act.busy} onClose={() => setApprove(null)}
          message={`From now on searching "${approve.alias_key}" also finds ${hashName(approve.display_name)}. Posts of that tag are re-indexed.`}
          onConfirm={async () => { const r = await act.run(() => TagSearchApi.approveAlias(approve.alias_key), 'Approved.'); if (r) { setApprove(null); reload() } }} />
      )}
      {reject && (
        <Confirm title={reject.approved ? 'Remove this word?' : 'Reject this word?'} confirmLabel={reject.approved ? 'Remove it' : 'Reject it'} busy={act.busy} onClose={() => setReject(null)}
          message={`"${reject.alias_key}" will no longer point to ${hashName(reject.display_name)}.`}
          onConfirm={async () => { const r = await act.run(() => TagSearchApi.rejectAlias(reject.alias_key), 'Removed.'); if (r) { setReject(null); reload() } }} />
      )}
      {add && (
        <FormModal title="Add a spelling, translation or synonym" submitLabel="Add" onClose={() => setAdd(false)}
          intro="You need the id of the tag it belongs to (open the tag in the Tags tab and copy its id)."
          fields={[
            { name: 'tagId', label: 'Tag id', type: 'number', required: true },
            { name: 'alias', label: 'The other word', required: true },
            { name: 'kind', label: 'What kind', type: 'select', options: ALIAS_KINDS, value: 'SYNONYM' },
            { name: 'approve', label: 'Approve it right now', type: 'checkbox', value: false },
          ]}
          onSubmit={async (v) => { await TagSearchApi.proposeAlias({ tagId: Number(v.tagId), alias: String(v.alias).trim(), kind: v.kind || 'SYNONYM', approve: !!v.approve }); setAdd(false); act.setOk('Saved.'); reload() }} />
      )}
    </div>
  )
}
