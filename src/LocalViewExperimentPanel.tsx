import { useRef, useState } from 'react'
import type { GalleryEvaluation, GalleryVisualType } from './galleryEvaluation'
import { runLocalViewExperiment, type LocalViewExperiment } from './modelEvidenceRenderer'
import { localViewTargets } from './localViewTargets'

export function LocalViewExperimentPanel({ url, visual, evaluation, disabled }: { url: string; visual: GalleryVisualType; evaluation?: GalleryEvaluation; disabled?: boolean }) {
  const [results, setResults] = useState<LocalViewExperiment[]>([])
  const [progress, setProgress] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const runningRef = useRef(false)
  const targets = localViewTargets(evaluation)
  const run = async () => {
    if (runningRef.current) return
    runningRef.current = true
    setRunning(true)
    setError('')
    setResults([])
    setProgress('加载模型')
    try { setResults(await runLocalViewExperiment(url, visual, targets, setProgress)) }
    catch (failure) { setError(failure instanceof Error ? failure.message : '局部实验失败') }
    finally { setRunning(false); runningRef.current = false; setProgress('') }
  }
  return <details className="local-view-experiment">
    <summary>局部机位实验 · 不参与评分</summary>
    <p>用已有部位候选定位三维表面，计算遮挡并选择机位；没有候选时不猜测部位，不调用 AI 或修改测评结果。</p>
    <button type="button" disabled={disabled || running || !targets.length} onClick={() => void run()}>{running ? progress : '验证局部机位'}</button>
    {!targets.length ? <p>尚无部位候选；当前实验无法独立识别部位。</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {results.map((result, index) => <article key={result.seed.id}>
      <h4>{result.region}</h4>
      <p>{result.plan.reason}</p>
      {result.plan.selected ? <p>采样点可见比例 {Math.round((result.plan.baseline?.visibleFraction ?? 0) * 100)}% → {Math.round(result.plan.selected.visibleFraction * 100)}%；朝向指标 {(result.plan.baseline?.frontality ?? 0).toFixed(2)} → {result.plan.selected.frontality.toFixed(2)}；比较 {result.plan.candidateCount} 个机位。</p> : null}
      <small>可见比例仅统计原机位采样表面，不代表完整部位覆盖率；其他部件可能混入采样，原本隐藏的表面尚未定位。</small>
      {result.transparencyApproximation ? <p>含透明材质：射线将表面按不透明处理，遮挡结果需核查。</p> : null}
      <div className="local-view-images">
        {([{ key: 'original', label: '原机位局部' }, { key: 'detail', label: result.plan.selectedOriginal ? '保留原机位' : '计算选出的局部机位' }, { key: 'geometry', label: '同机位灰模' }] as const).map(({ key, label }) => result[key] ? <figure key={key}>
          <a href={result[key]} download={`local-view-${index + 1}-${key}.jpg`}><img src={result[key]} alt={`${result.region}：${label}`} /></a>
          <figcaption>{label} · 点击下载</figcaption>
        </figure> : null)}
      </div>
    </article>)}
    {results.length ? <a download="local-view-experiment.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({ version: 1, modelUrl: url, visual, limitation: '候选表面机位实验，不证明语义定位成功，不参与评分', results }, null, 2))}`}>下载实验记录与图片</a> : null}
  </details>
}
