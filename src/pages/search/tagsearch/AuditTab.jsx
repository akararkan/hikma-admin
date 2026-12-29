import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, fmtDate } from '../../../util'
import { DataTable, Err, Field, Note, Id } from '../../../components/ui'
import { detailsText } from './labels'

/** tag_admin_audit: every merge, ban, restriction, alias approval, pin and unpin. */
export default function AuditTab() {
  const [tagId, setTagId] = useState('')
  const [limit, setLimit] = useState(50)
  const id = /^\d+$/.test(tagId.trim()) ? Number(tagId.trim()) : undefined
  const { data, err, loading, reload } = useLoad(() => TagSearchApi.audit({ tagId: id, limit }), [id, limit])
  const rows = Array.isArray(data) ? data : []
  return (
    <div>
      <Note>Every action an admin takes on a tag or on trending is written here, with who did it and why. This list cannot be edited.</Note>
      <div className="filters">
        <Field label="Only this tag id"><input value={tagId} onChange={(e) => setTagId(e.target.value)} placeholder="all tags" /></Field>
        <Field label="How many"><input type="number" min="10" max="500" value={limit} onChange={(e) => setLimit(Math.max(10, Math.min(500, Number(e.target.value) || 50)))} /></Field>
        <button className="secondary" onClick={reload}>Refresh</button>
      </div>
      <Err e={err} />
      <DataTable
        columns={[
          { label: 'When', render: (r) => fmtDate(r.created_at) },
          { key: 'action', label: 'What' },
          { label: 'Tag', render: (r) => <Id v={r.tag_id} /> },
          { label: 'By', render: (r) => <Id v={r.admin_id} /> },
          { label: 'Details', render: (r) => <span className="muted">{detailsText(r.details)}</span> },
        ]}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        empty="Nothing recorded yet."
      />
    </div>
  )
}
