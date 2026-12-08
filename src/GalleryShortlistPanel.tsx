import { useState } from 'react'
import { ModelThumbnail } from './ModelThumbnail'
import { modelThumbnailIdentity } from './modelThumbnailCache'
import { readableModelName } from './workspacePresentation'
import { gallerySelectionSignature, galleryUploadAdapter, type GalleryCandidate, type GalleryShortlist, type GalleryUploadModel } from './galleryShortlist'

export type GalleryCandidateView = { candidate: GalleryCandidate; model?: GalleryUploadModel; frontYaw?: number; running: boolean }
const decisionLabels: Record<string, string> = { PASS: '通过', REVIEW: '人工审核', REJECT: '拒绝', INVALID: '无效', UNTESTED: '未测评' }

export function GalleryShortlistPanel({ selectedKey, shortlist, candidates, ready, busy, error, onRemove, onView, onConfirm }: {
  selectedKey?: string; shortlist: GalleryShortlist; candidates: GalleryCandidateView[]; ready: boolean; busy: boolean; error: string
  onRemove: (candidate: GalleryCandidate) => void; onView: (key: string) => void; onConfirm: (signature: string) => void
}) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [uploading, setUploading] = useState(false)
  const [uploadMessage, setUploadMessage] = useState('')
  const models = candidates.flatMap(item => item.model ? [item.model] : [])
  const signature = gallerySelectionSignature(models)
  const canConfirm = !error && ready && candidates.length > 0 && models.length === candidates.length && candidates.every(item => !item.running && item.model?.decision !== 'UNTESTED')
  const confirmed = canConfirm && shortlist.confirmedSignature === signature
  const matching = candidates.filter(({ candidate }) => `${candidate.modelId} ${candidate.name} ${candidate.fileName ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const pages = Math.max(1, Math.ceil(matching.length / 12)), visiblePage = Math.min(page, pages)
  const upload = async () => {
    if (!confirmed || !shortlist.confirmedAt || !galleryUploadAdapter.available || uploading) return
    setUploading(true)
    try {
      const result = await galleryUploadAdapter.upload({ version: 1, confirmedAt: shortlist.confirmedAt, models })
      setUploadMessage(result.status === 'not-configured' ? result.message : `已上传 ${result.uploadedKeys.length} 个模型。名单已保留。`)
    } catch { setUploadMessage('上传失败，名单已保留，请重试。') }
    finally { setUploading(false) }
  }
  return <aside className="gallery-shortlist" aria-label="Gallery 待选库">
    <header className="gallery-panel-header"><div><h2>Gallery 待选库 <span>{candidates.length}</span></h2><p>点击查看 · 留在库内即保留</p></div><span className={confirmed ? 'gallery-state confirmed' : 'gallery-state'} role="status">{confirmed ? '已确认' : '待选'}</span></header>
    <div className="gallery-search"><input aria-label="搜索待选模型" type="search" value={query} placeholder="搜索待选模型" onChange={event => { setQuery(event.target.value); setPage(1) }}/>{query ? <button type="button" aria-label="清空待选库搜索" onClick={()=>{setQuery('');setPage(1)}}>×</button> : null}</div>
    {error ? <p role="alert" className="gallery-error">{error}</p> : null}
    <div className="gallery-candidates">
      {matching.slice((visiblePage - 1) * 12, visiblePage * 12).map(({ candidate, model, running, frontYaw }) => {
        const thumbnail = model ? modelThumbnailIdentity({ ...model, frontYaw }) : null
        const current = selectedKey === candidate.key
        const status = !ready ? '读取中…' : !model ? '模型暂不可用' : running ? '重新测评中…' : decisionLabels[model.decision] ?? model.decision
        return <article className={'gallery-candidate' + (current ? ' current' : '')} key={candidate.key} data-gallery-key={candidate.key}>
          <button type="button" className="gallery-candidate-view" disabled={!ready || !model || uploading} onClick={() => onView(candidate.key)} aria-current={current ? 'true' : undefined} aria-label={'查看候选 ' + (model?.modelId ?? candidate.modelId)} title={readableModelName(candidate.name) + ' · ' + status}>
            {thumbnail ? <ModelThumbnail cacheKey={thumbnail.key} url={thumbnail.url} paused={busy || !ready}/> : <span className="gallery-missing-preview" aria-hidden="true">◇</span>}
            <span className="gallery-candidate-copy"><strong>{readableModelName(candidate.name)}</strong><small>{model?.modelId ?? candidate.modelId}<span className={'gallery-decision ' + (model?.decision ?? 'UNTESTED').toLowerCase()}>{status}</span></small></span>
          </button>
          <button type="button" className="gallery-remove" disabled={uploading} onClick={() => onRemove(candidate)} aria-label={'移除候选 ' + candidate.modelId} title="移出待选库">×</button>
        </article>
      })}
      {!matching.length ? <div className="gallery-empty"><span aria-hidden="true">◇</span><strong>{candidates.length ? '没有匹配的候选' : '把看中的模型留在这里'}</strong><p>{candidates.length ? '清空搜索可查看全部名单。' : '在模型卡片上点击“加入待选库”，然后继续浏览和筛选。'}</p></div> : null}
    </div>
    {pages > 1 ? <nav className="gallery-pagination" aria-label="待选库分页"><button type="button" disabled={visiblePage === 1} onClick={() => setPage(visiblePage - 1)}>上一页</button><span>{visiblePage} / {pages}</span><button type="button" disabled={visiblePage === pages} onClick={() => setPage(visiblePage + 1)}>下一页</button></nav> : null}
    <footer className="gallery-footer">
      {candidates.length > 0 && !canConfirm && !error ? <p className="gallery-notice">等待模型与结果就绪；不可用候选需恢复或移除。</p> : null}
      {canConfirm && candidates.some(item => item.model?.decision !== 'PASS') ? <p className="gallery-notice">名单包含未通过的模型，请确认是否保留。</p> : null}
      <p className="gallery-confirm-note">{confirmed ? '名单已确认；增删或结果更新后需重确认。' : '确认全部 ' + candidates.length + ' 个候选，含未显示项。'}</p>
      <div className="gallery-footer-actions"><button type="button" disabled={!canConfirm || confirmed || uploading} onClick={() => onConfirm(signature)}>{confirmed ? '名单已确认' : '确认最终名单'}</button><button type="button" className="primary" disabled={!confirmed || !galleryUploadAdapter.available || uploading} onClick={() => void upload()} aria-describedby="gallery-upload-note">{uploading ? '上传中…' : '上传 Gallery'}</button></div>
      <small id="gallery-upload-note">上传暂未接入 · 名单保存在当前浏览器</small>
      {uploadMessage ? <p role="status">{uploadMessage}</p> : null}
    </footer>
  </aside>
}
