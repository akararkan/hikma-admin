import React, { useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { canManageReleases } from '../../roles.js'
import { Tabs, Warn, PageIntro } from '../../components/ui'
import PlatformPanel from './PlatformPanel'
import { RELEASE_PLATFORMS, PLAYBOOK } from './releaseModel.js'

function Playbook() {
  return (
    <div className="card" id="playbook">
      <h2>Release playbook (the order matters)</h2>
      <p className="muted">The server publishes the policy; the apps decide. Follow these steps in this order for every release.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Step</th><th>Do</th><th>Then</th></tr></thead>
          <tbody>
            {PLAYBOOK.map((p) => (
              <tr key={p.step}>
                <td>{p.step}</td>
                <td>{p.doit}</td>
                <td>{p.then}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">Plan for a normal release: staff first (a few people, rollout 10), then 50, then 100. Web has no policy here: it uses its own version file.</p>
    </div>
  )
}

function ReleaseBody() {
  const [tab, setTab] = useState('ios')
  // Both panels stay mounted once opened, so switching tabs never throws away what was typed.
  const [seen, setSeen] = useState({ ios: true })
  const pick = (id) => { setTab(id); setSeen((s) => ({ ...s, [id]: true })) }
  return (
    <div>
      <PageIntro
        title="Release management"
        lead="Tell the apps which version is newest, who should hear about it, and who must update."
        bullets={[
          'Each platform (iOS, Android) has one policy. Check it and press Save.',
          'See what a person with a given version would see, before you save.',
          'Every change is written down. The Stop everything button is the emergency brake.',
        ]}
      >
        <p className="footnote">The order of the steps matters: read the <a href="#playbook">release playbook</a> first.</p>
      </PageIntro>
      <Tabs tabs={RELEASE_PLATFORMS.map((p) => ({ id: p.id, label: p.label }))} active={tab} onChange={pick} />
      {RELEASE_PLATFORMS.map((p) => (
        <div key={p.id} hidden={tab !== p.id}>
          {seen[p.id] ? <PlatformPanel platform={p.id} label={p.label} /> : null}
        </div>
      ))}
      <Playbook />
    </div>
  )
}

export default function ReleasePage() {
  const { user } = useAuth()
  // Hide, don't just disable: nothing is requested for anybody who is not an administrator.
  if (!canManageReleases(user)) {
    return (
      <div>
        <h1>Release management</h1>
        <Warn>Only administrators can open this page.</Warn>
      </div>
    )
  }
  return <ReleaseBody />
}
