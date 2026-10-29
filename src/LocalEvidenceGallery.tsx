import type { GalleryEvaluation } from './galleryEvaluation'
import type { AsIsClassification } from './asIsClassification'
import { IssueEvidencePanel } from './IssueEvidencePanel'
import { pendingDefectEvidence, visibleDefectEvidence } from './defectEvidence'
import { acceptancePresentation, issueAcceptance } from './workspacePresentation'
import type { ModelEvidenceView, SelectModelEvidence } from './ModelViewer'

export function LocalEvidenceGallery({ evaluation, classification, onSelectEvidence, selectedEvidence }: { evaluation: GalleryEvaluation; classification?: AsIsClassification | null; onSelectEvidence?: SelectModelEvidence; selectedEvidence?: ModelEvidenceView | null }) {
  const confirmed = visibleDefectEvidence(evaluation).map(item => {
    const finding=issueAcceptance(evaluation,classification,item.issue,'confirmed')
    return {key:'issue-'+item.index,issue:item.issue,index:item.index,summary:item.summary,finding,presentation:acceptancePresentation(finding),uncertain:false}
  })
  const pending = pendingDefectEvidence(evaluation).map((issue,index)=>{
    const finding=issueAcceptance(evaluation,classification,issue,'uncertain')
    return {key:issue.id,issue,index:confirmed.length+index,summary:issue.summary,finding,presentation:acceptancePresentation(finding,true),uncertain:true}
  })
  const items=[...confirmed,...pending].sort((a,b)=>a.presentation.rank-b.presentation.rank||a.index-b.index)
  return <section className="local-evidence-gallery" aria-label="问题证据">
    <header><h3>问题证据</h3><span>{items.length} 项</span></header>
    {!items.length ? <p className="evidence-empty-state">当前记录未列出缺陷或具体疑点。</p> : null}
    {items.map(item=><article key={item.key} className={`local-evidence-card ${item.presentation.tone}`}>
      <header className="evidence-item-heading"><b>{item.issue.region}</b><span className={`acceptance-tag ${item.presentation.tone}`}>{item.presentation.label}</span></header>
      <p>{item.summary}</p>
      <IssueEvidencePanel issue={item.issue} index={item.index} defaultExpanded compact onSelectEvidence={onSelectEvidence} selectedEvidence={selectedEvidence} comparisons={item.uncertain ? ['baseColor','geometry'] : undefined} />
      {item.finding ? <details className="evidence-reason"><summary>判定依据</summary><p>{item.finding.reason}</p><small>缺陷存在置信度 {item.finding.confidence?.toFixed(2) ?? '未知'}</small></details> : null}
    </article>)}
  </section>
}
