import React, { useState } from 'react'
import { PageIntro, HowTo, Tabs } from '../../components/ui'
import TagsTab from './tagsearch/TagsTab'
import AliasesTab from './tagsearch/AliasesTab'
import TrendingTab from './tagsearch/TrendingTab'
import QualityTab from './tagsearch/QualityTab'
import JudgmentsTab from './tagsearch/JudgmentsTab'
import IndexTab from './tagsearch/IndexTab'
import SensitiveTab from './tagsearch/SensitiveTab'
import ConfigTab from './tagsearch/ConfigTab'
import AuditTab from './tagsearch/AuditTab'

const TABS = [
  { id: 'tags', label: 'Tags' },
  { id: 'aliases', label: 'Spellings & translations' },
  { id: 'trending', label: 'Trending' },
  { id: 'quality', label: 'How well search works' },
  { id: 'judged', label: 'Judged searches' },
  { id: 'index', label: 'Index & repair' },
  { id: 'sensitive', label: 'Sensitive searches' },
  { id: 'config', label: 'Settings in effect' },
  { id: 'audit', label: 'History' },
]

export default function TagSearchAdminPage() {
  const [tab, setTab] = useState('tags')
  return (
    <div>
      <PageIntro
        title="Tags and search quality"
        lead="Tags are topics people can browse. This page lets you look after them and see how well search is working."
        bullets={[
          'You can merge, restrict, hide or ban a tag, and give it a short description.',
          'You can approve other spellings and translations so one topic is found in every language.',
          'You can check or pin trending topics before the public sees them.',
          'You can see the searches that found nothing, rebuild the search index, and read every setting in effect.',
        ]}
      />
      <HowTo steps={[
        'Start with "Spellings & translations" and "Trending": things wait there for a person to decide.',
        'To act on one tag, open "Tags", search for it, and click its row.',
        'After a change to how text is read, use "Index & repair" to rebuild. Search keeps working meanwhile.',
        'The older tag tools are still under "Tags & trending" in the menu. This page is the new search system.',
      ]} />
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'tags' && <TagsTab />}
      {tab === 'aliases' && <AliasesTab />}
      {tab === 'trending' && <TrendingTab />}
      {tab === 'quality' && <QualityTab />}
      {tab === 'judged' && <JudgmentsTab />}
      {tab === 'index' && <IndexTab />}
      {tab === 'sensitive' && <SensitiveTab />}
      {tab === 'config' && <ConfigTab />}
      {tab === 'audit' && <AuditTab />}
    </div>
  )
}
