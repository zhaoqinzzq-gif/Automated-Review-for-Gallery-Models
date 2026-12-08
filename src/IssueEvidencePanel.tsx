import { agentUrl } from './agentApi'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GalleryIssueEvidence } from './galleryEvaluation'
import type { IssueScreenshot } from './issueEvidence'
import type { EvidenceChannel, ModelEvidenceView, SelectModelEvidence } from './ModelViewer'

export function IssueEvidencePanel({ issue, index, defaultExpanded = false, compact = false, comparisons, onSelectEvidence, selectedEvidence }: { issue: Pick<GalleryIssueEvidence, 'region' | 'screenshot'>; index: number; defaultExpanded?: boolean; compact?: boolean; comparisons?: Array<NonNullable<IssueScreenshot['comparison']>>; onSelectEvidence?: SelectModelEvidence; selectedEvidence?: ModelEvidenceView | null }) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [preview, setPreview] = useState<{ source: string; label: string } | null>(null)
  useEffect(() => {
    if (!preview) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [preview])
  const screenshot = issue.screenshot
  if (!screenshot) return <p className="issue-evidence-note">此结果没有局部证据图。</p>
  if (screenshot.status !== 'ready') return <p className="issue-evidence-note">{screenshot.note}</p>
  const comparison = screenshot.comparison ?? 'geometry'
  const comparisonLabels = { detail: '材质', geometry: '几何', baseColor: '无光照颜色', normalOnly: '灰色法线', withoutNormal: '关闭法线' }
  const images = [
    { key: 'overview', label: '原视角定位', source: screenshot.overview },
    { key: 'detail', label: screenshot.evidenceScope === 'global' ? '全局证据' : '材质', source: screenshot.detail },
    ...(comparisons ?? [comparison]).filter(key => key !== 'detail').map(key => ({ key, label: comparisonLabels[key], source: screenshot[key] })),
  ].filter(item => (!compact || item.key !== 'overview') && typeof item.source === 'string' && (/^data:image\/jpeg;base64,/.test(item.source)||/^\/api\/evidence-images\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(item.source)))
  const renderedImages=images.map(item=>({...item,source:item.source!.startsWith('/api/evidence-images/')?agentUrl(item.source!):item.source}))
  return <section className="issue-evidence-panel">
    {!compact ? <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '查看'}问题证据图</button> : null}
    {!compact ? <p>{screenshot.note}</p> : null}
    {!images.length ? <p className="issue-evidence-note">截图记录缺少可显示的图片。</p> : null}
    {expanded ? <div className="issue-evidence-grid">
      {renderedImages.map(item => {
        const canLocate = Boolean(onSelectEvidence && screenshot.camera && item.key !== 'overview')
        const selected = canLocate && selectedEvidence?.screenshot === screenshot && selectedEvidence.channel === item.key
        return <figure key={item.key}>
          <button className="issue-image-button" type="button" aria-pressed={canLocate ? selected : undefined} aria-label={(canLocate ? '在主3D视窗查看' : '放大查看') + issue.region + '：' + item.label} onClick={() => {
            if (canLocate) onSelectEvidence!({ screenshot, channel: item.key as EvidenceChannel, region: issue.region })
            else setPreview({ source: item.source!, label: item.label })
          }}><img src={item.source} alt={issue.region + '：' + item.label} loading="lazy" /></button>
          <figcaption><span>{item.label}</span><a href={item.source} download={'issue-' + (index + 1) + '-' + item.key + '.jpg'}>原图</a></figcaption>
        </figure>
      })}
    </div> : null}
    {expanded && onSelectEvidence && !screenshot.camera ? <small>此历史截图未记录机位，可查看原图。</small> : null}
    {preview ? createPortal(<div className="issue-image-overlay" role="dialog" aria-modal="true" aria-label={issue.region + '：' + preview.label} onClick={() => setPreview(null)}>
      <div onClick={event => event.stopPropagation()}><header><span>{issue.region + ' · ' + preview.label}</span><button type="button" autoFocus onClick={() => setPreview(null)}>关闭大图</button></header><img src={preview.source} alt={issue.region + '：' + preview.label} /></div>
    </div>, document.body) : null}
  </section>
}
