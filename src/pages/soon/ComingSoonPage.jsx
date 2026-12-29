import React from 'react'
import { PageIntro, Note } from '../../components/ui'
import { Callout } from '../../components/nibras'

/** Placeholder for screens whose backend ships in a later release. The sidebar shows the same entry disabled. */
export default function ComingSoonPage({ title, lead, what }) {
  return (
    <div>
      <PageIntro title={title} lead={lead} />
      <Callout kind="info" title="Coming with the Tag & Search / Chat release">
        This screen is not built yet. The backend for it is being finished first; the admin screens are added after that.
      </Callout>
      {Array.isArray(what) && what.length > 0 && (
        <div className="card">
          <h2>What will be here</h2>
          <ul>{what.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
      <Note>Nothing on this page changes anything.</Note>
    </div>
  )
}
