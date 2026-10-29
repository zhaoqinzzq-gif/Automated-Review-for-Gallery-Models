import type { GalleryEvaluation } from './galleryEvaluation'

/** The raw payload is formatted only when explicitly requested. */
export function RawEvaluationReport({ evaluation }: { evaluation: GalleryEvaluation }) {
  return <div className="raw-evaluation-report"><p>原始 AI 记录，保留当时的分数与判断。</p>
    <pre>{JSON.stringify(evaluation, (_key,value)=>typeof value==='string'&&value.startsWith('data:image/')?'[证据图片请在问题证据中查看]':value,2)}</pre>
  </div>
}
