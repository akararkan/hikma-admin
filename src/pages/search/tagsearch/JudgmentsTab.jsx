import React, { useState } from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad, useAction, fmtDate } from '../../../util'
import { DataTable, Err, Ok, Note, Badge, Id } from '../../../components/ui'
import FormModal from '../../../components/FormModal'
import { Callout, useCan } from '../../../components/nibras'
import { JUDGE_LANGUAGES, GRADES, UUID_RE } from './labels'

/** The judged query set: for a search, which post is a good answer (0–3). It is the yardstick for tuning ranking. */
export default function JudgmentsTab() {
  const canAct = useCan('ADMIN')
  const [limit, setLimit] = useState(100)
  const { data, err, loading, reload } = useLoad(() => TagSearchApi.judgments(limit), [limit])
  const act = useAction()
  const [add, setAdd] = useState(false)
  const rows = Array.isArray(data) ? data : []
  const synth = rows.filter((r) => r.synthetic).length
  return (
    <div>
      <Callout kind="muted" title="Who should judge">
        Grades are only worth something when a native speaker of that language gives them. Rows marked "synthetic" were written by the team as a starting set and are not a real measure of quality. A search tuned on a few judgments can get worse for everyone else.
      </Callout>
      <div className="filters">
        <button className="secondary" onClick={reload}>Refresh</button>
        <button disabled={!canAct} onClick={() => { act.clear(); setAdd(true) }}>Add a judgment…</button>
        <span className="muted">Showing the latest {rows.length}{synth ? ` · ${synth} synthetic` : ''}.</span>
        {rows.length >= limit && <button className="small secondary" onClick={() => setLimit(Math.min(500, limit + 100))}>Show more</button>}
      </div>
      <Err e={err} /><Err e={act.err} /><Ok msg={act.ok} />
      <DataTable
        columns={[
          { label: 'Search', render: (r) => <span dir="auto">{r.query_text}</span> },
          { key: 'language', label: 'Language' },
          { key: 'content_type', label: 'Kind' },
          { label: 'Post id', render: (r) => <Id v={r.content_id} /> },
          { label: 'Grade', render: (r) => <Badge kind={Number(r.grade) >= 2 ? 'green' : Number(r.grade) === 1 ? 'blue' : 'gray'}>{r.grade}</Badge> },
          { label: 'Judged by', render: (r) => (<span>{r.judged_by}{r.synthetic ? <> <Badge kind="gray">synthetic</Badge></> : null}</span>) },
          { label: 'When', render: (r) => fmtDate(r.created_at) },
        ]}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        empty="No judgments yet."
      />
      {!canAct && <Note>Only an ADMIN can add judgments.</Note>}
      {add && (
        <FormModal title="Add a judgment" submitLabel="Save" onClose={() => setAdd(false)}
          intro="Pick a search people might type and one post, then say how good an answer that post is."
          fields={[
            { name: 'query', label: 'The search', required: true, placeholder: 'exactly as a person would type it' },
            { name: 'language', label: 'Language of the search', type: 'select', options: JUDGE_LANGUAGES, value: 'ckb' },
            { name: 'contentId', label: 'Post id (UUID)', required: true },
            { name: 'grade', label: 'How good an answer is it?', type: 'select', options: GRADES, value: '2' },
            { name: 'synthetic', label: 'This is a made-up (synthetic) example', type: 'checkbox', value: false },
          ]}
          onSubmit={async (v) => {
            const id = String(v.contentId || '').trim()
            if (!UUID_RE.test(id)) throw new Error('The post id must be a UUID like 123e4567-e89b-12d3-a456-426614174000.')
            if (!String(v.query || '').trim()) throw new Error('Write the search.')
            await TagSearchApi.judge({ query: String(v.query).trim(), language: v.language || 'ckb', contentType: 'POST', contentId: id, grade: Number(v.grade ?? 2), synthetic: !!v.synthetic })
            setAdd(false); act.setOk('Saved.'); reload()
          }} />
      )}
    </div>
  )
}
