import React from 'react'
import { TagSearchApi } from '../../../api'
import { useLoad } from '../../../util'
import { Err, Note, Loading, KV } from '../../../components/ui'
import { Callout, Facts } from '../../../components/nibras'

const SECTIONS = {
  index: 'Index and reconcile', limits: 'Limits', ranking: 'Ranking weights in effect', suggest: 'Suggestions',
  trending: 'Trending', enrichment: 'Reading text in pictures and speech (OCR / ASR)', tags: 'Tags',
}

/** Read-only: every number is a starting guess to be tuned on the judged set. */
export default function ConfigTab() {
  const { data: c, err, loading } = useLoad(() => TagSearchApi.config(), [])
  return (
    <div>
      <Err e={err} /><Loading on={loading} />
      {c && (
        <>
          <Callout kind={c.enabled ? 'info' : 'muted'} title={c.enabled ? 'New search is ON' : 'New search is OFF'}>
            Engine: <strong>{String(c.engine)}</strong>. Ranking version in effect: <strong>{String(c.rankingActiveVersion)}</strong>.
          </Callout>
          {c.note && <Note>{c.note}</Note>}
          <Callout kind="muted" title="Rolling back a ranking version">
            The ranking version is the kill switch: set <code>nibras.search.ranking.active-version</code> back to the previous version and restart. There is no button for it on this page because the server has no endpoint that changes it.
          </Callout>
          <Facts rows={[['New search switched on', c.enabled ? 'yes' : 'no'], ['Engine', String(c.engine)], ['Ranking version', String(c.rankingActiveVersion)]]} />
          {Object.entries(SECTIONS).map(([k, label]) => c[k] != null && (
            <details className="card" key={k} open={k === 'ranking'}>
              <summary><strong>{label}</strong></summary>
              <KV obj={c[k]} />
            </details>
          ))}
        </>
      )}
    </div>
  )
}
