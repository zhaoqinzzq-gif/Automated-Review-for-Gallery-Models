import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { useRef } from 'react'
import './workbench.css'
import { runAiGalleryJudge } from './aiGalleryJudge'
import {
  loadCalibrationCases,
  saveCalibrationCases,
  selectCalibrationCases,
  upsertCalibrationCase,
} from './calibrationCases'
import { createGalleryEvidencePackage } from './evidencePackage'
import {
  evaluateGalleryCandidate,
  isEffectivelyStylizedMaterial,
  type GalleryEvaluation,
  type GalleryVisualType,
} from './galleryEvaluation'
import { analyzeModel, demoModelInspections, type ModelInspection } from './modelAnalysis'
import { ModelPreview, ModelSnapshot } from './ModelViewer'
import { cancelPendingPreviewRenders } from './modelEvidenceRenderer'
import type { ModelView } from './modelViews'
import { applyPostScreening, getFloatingDisposition, postScreeningReason, type PostScreeningDecision } from './postScreening'

type QueueKey = 'untested' | 'rejected' | 'review' | 'passed'

type RatingRow = {
  id: string
  prompt: string
  visual: GalleryVisualType
  modelUrl: string
  fileName?: string
  fileSize?: number
  updatedAt?: string
  meshCount?: number
  triangleCount?: number
  textureCount?: number
  materialCount?: number
  uvMeshCount?: number
}

type AiJudgeState = {
  status: 'loading' | 'ready' | 'error'
  evaluation?: GalleryEvaluation
  model?: string
  error?: string
}

type BatchJudgeState = {
  running: boolean
  total: number
  completed: number
  failed: number
}

type TripoProject = {
  project_id: string
  project_name: string
  operator?: {
    operator_id?: string
    status?: string
    type?: string
    created_at?: number
  }
}

type TripoProjectsResponse = {
  ok: boolean
  total?: number
  projects?: TripoProject[]
  error?: string
}

type TripoImportResponse = {
  ok: boolean
  alreadyImported?: boolean
  fileName?: string
  fileSize?: number
  error?: string
}

type TripoBatchImportState = {
  running: boolean
  total: number
  completed: number
  imported: number
  existing: number
  failures: Array<{ projectId: string; error: string }>
}

type StoredEvaluation = {
  modelId: string
  prompt: string
  visual: GalleryVisualType
  modelUrl: string
  fileName: string
  judgeModel: string
  evaluatedAt: string
  evaluation: GalleryEvaluation
}

const aiJudgeModels = [
  { value: 'gpt-5.6', label: 'GPT-5.6' },
  { value: 'gpt-5.4', label: 'GPT-5.4' },
  { value: 'gpt-5.2', label: 'GPT-5.2' },
  { value: 'gpt-5.1', label: 'GPT-5.1' },
  { value: 'gpt-4.1', label: 'GPT-4.1' },
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
]

const uiViews = [
  { key: 'hero', label: '主视图' },
  { key: 'front', label: '正面' },
  { key: 'back', label: '背面' },
] satisfies Array<{ key: ModelView; label: string }>

const manualScores = [0, 0.2, 0.4, 0.6, 0.8, 1]
const filterThreshold = 0.7
const modelsPerPage = 12

const issueOptions = [
  { value: '', label: '没有明显问题' },
  { value: 'no_mesh', label: '没有可渲染网格' },
  { value: 'no_texture', label: '没有贴图' },
  { value: 'untextured_geometry_showcase_review', label: '优秀无贴图模型，建议审核' },
  { value: 'complex_attachment_review', label: '复杂部件结构，建议审核' },
  { value: 'texture_alignment_review', label: '贴图位置需要审核' },
  { value: 'texture_projection_damage_review', label: '纹理投射损坏' },
  { value: 'key_region_texture_damage_review', label: '关键区域纹理瑕疵' },
  { value: 'key_region_texture_damage_reject', label: '拒绝：关键区域纹理损坏' },
  { value: 'missing_texture_regions_reject', label: '拒绝：关键区域缺少贴图' },
  { value: 'normal_shading_error_reject', label: '拒绝：法线或明暗错误' },
  { value: 'multiview_consistency_review', label: '多视角一致性需要审核' },
  { value: 'low_gallery_appeal', label: '展示库展示吸引力不足' },
  { value: 'animation_binding_review', label: '动画绑定需要审核' },
  { value: 'face_blur_reject', label: '拒绝：面部细节失败' },
  { value: 'front_large_blur_reject', label: '拒绝：正面大面积模糊' },
]

const dimensionLabels: Record<string, string> = {
  contour: '轮廓',
  shape: '形体',
  surface: '表面',
  material: '材质',
  multiview: '完整度',
}

const visualLabels: Record<GalleryVisualType, string> = {
  'hard-surface': '硬表面',
  character: '角色',
  organic: '有机体',
  vehicle: '载具',
  prop: '道具',
}

const materialLevelLabels = {
  rich_effective: '材质表达充分',
  stylized_effective: '有效风格化材质',
  stylized_limited: '风格化材质表达受限',
  weak_monochrome: '低信息量统一材质',
  missing_or_damaged: '贴图缺失或损坏',
} as const

const materialLevelGuidance = {
  rich_effective: '材质有效支持结构、语义和展示可读性',
  stylized_effective: '配色或细节简洁，但语义分区清楚，可正常参与通过判断',
  stylized_limited: '设计意图成立，但关键结构或语义的材质支持仍不足',
  weak_monochrome: '问题在于信息量和可读性不足，而不是颜色数量少',
  missing_or_damaged: '无贴图时最多进入人工审核；可见贴图损坏或关键特征缺失时拒绝',
} as const

function displayedMaterialLevel(evaluation: GalleryEvaluation) {
  return isEffectivelyStylizedMaterial(evaluation.materialEvidence) ? 'stylized_effective' : evaluation.materialEvidence.level
}

const decisionLabels = { PASS: '通过', REVIEW: '人工审核', REJECT: '拒绝', INVALID: '无效' } as const

const animationLabels = { pass: '通过', warning: '有警告', fail: '失败', not_applicable: '不适用' } as const
const integrityGateLabels: Record<string, string> = { mesh: '网格结构', texture: '贴图材质', semantic: '语义结构', multiview: '多视角一致性' }
const integrityStatusLabels = { pass: '通过', review: '需审核', fail: '失败' } as const
const issueCategoryLabels: Record<string, string> = {
  component_missing: '部件缺失', component_disconnected: '部件分离', component_floating: '部件漂浮', component_intersection: '部件错误穿插',
  shape_deformation: '形体变形', proportion_failure: '比例异常', surface_breakage: '表面破损', surface_faceting: '表面面片化', normal_shading_failure: '法线或明暗异常',
  texture_missing: '贴图缺失', texture_projection_damage: '纹理投射损坏', texture_misalignment: '纹理位置错位', texture_stretch: '纹理拉伸', texture_blur: '纹理模糊', texture_seam: '纹理接缝', texture_placeholder: '占位纹理', material_discontinuity: '材质不连续',
  view_inconsistency: '多视角不一致', backside_incomplete: '背面不完整', component_visibility_instability: '部件可见性不稳定', detail_coverage_imbalance: '细节覆盖不均', feature_unreadable: '关键特征不可读', feature_malformed: '关键特征变形', identity_loss: '身份特征丢失', design_intent_uncertain: '设计意图不确定',
}

const floatingIntentLabels: Record<string, string> = {
  intentional_design: '明确设计型悬浮',
  detached_defect: '明确断件漂浮',
  uncertain: '设计意图不确定',
}

const expectedConnectionLabels: Record<string, string> = {
  should_connect: '本应连接主体',
  should_float: '本应独立悬浮',
  unknown: '无法确认连接关系',
}

function displayedFloatingIntent(issue: GalleryEvaluation['issues'][number]) {
  const disposition = getFloatingDisposition(issue)
  if (disposition === 'intentional') return '明确设计型悬浮'
  if (disposition === 'defect') return '明确断件漂浮'
  return floatingIntentLabels[issue.floatingIntent ?? 'uncertain']
}

function displayedConnectionExpectation(issue: GalleryEvaluation['issues'][number]) {
  const disposition = getFloatingDisposition(issue)
  if (disposition === 'intentional') return '本应独立悬浮'
  if (disposition === 'defect') return '本应连接主体'
  return expectedConnectionLabels[issue.expectedConnection ?? 'unknown']
}

function displayAiText(text: string) {
  if (/^\?{8,}\s*Gallery\s*\?{3,}$/.test(text.trim())) {
    return '存在严重且明确的不合理部件分离或漂浮，不满足 Gallery 展示要求'
  }
  return text
}


const issueLabelMap = Object.fromEntries(issueOptions.map((item) => [item.value, item.label]))

const demoRows: RatingRow[] = [
  { id: 'R-001', prompt: 'Futuristic Weapon Grip', visual: 'hard-surface', modelUrl: '/models/weapon-grip.glb' },
  { id: 'R-002', prompt: 'Pastel Stethoscope', visual: 'organic', modelUrl: '/models/stethoscope.glb' },
  { id: 'R-003', prompt: 'Rugged Leather Backpack', visual: 'prop', modelUrl: '/models/backpack.glb' },
  { id: 'R-004', prompt: 'Stylized Hair', visual: 'character', modelUrl: '/models/stylized-hair.glb' },
]

function clampScore(value: number) {
  return Math.max(0, Math.min(1, value))
}

function formatBytes(value?: number) {
  if (!value) return '未知'
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

function issueText(tags: string[], fallback?: string) {
  if (!tags.length) return fallback && !fallback.includes('�') ? fallback : '没有明显问题'
  return tags.map((tag) => issueLabelMap[tag] ?? tag).join(' / ')
}

function inspectionFor(row: RatingRow): ModelInspection {
  return demoModelInspections[row.id]
    ?? analyzeModel({
      fileName: row.fileName ?? row.prompt,
      version: 'Local GLB',
      meshes: row.meshCount ? Array.from({ length: row.meshCount }, (_, index) => ({
        triangleCount: index === 0 ? row.triangleCount ?? 0 : 0,
        hasUv: index < (row.uvMeshCount ?? 0),
        materialCount: index === 0 ? row.materialCount ?? 0 : 0,
      })) : [],
      textures: row.textureCount ?? 0,
      bones: 0,
      animations: 0,
    })
}

function localEvaluationFor(row: RatingRow) {
  return evaluateGalleryCandidate({
    prompt: row.prompt,
    visual: row.visual,
    fileName: row.fileName,
    inspection: inspectionFor(row),
  })
}

function ScoreRing({ label, value, tone = 'blue' }: { label: string; value: number; tone?: 'blue' | 'green' | 'red' }) {
  return (
    <div className={`score-ring ${tone}`} style={{ '--score': `${clampScore(value) * 360}deg` } as CSSProperties}>
      <div>
        <b>{clampScore(value).toFixed(2)}</b>
        <span>{label}</span>
      </div>
    </div>
  )
}

function DimensionBars({ evaluation }: { evaluation: GalleryEvaluation }) {
  return (
    <div className="dimension-bars">
      {evaluation.dimensions.map((dimension) => (
        <div key={dimension.key}>
          <span>{dimensionLabels[dimension.key] ?? dimension.label}</span>
          <i><em style={{ width: `${clampScore(dimension.value) * 100}%` }} /></i>
          <b>{dimension.value.toFixed(2)}</b>
        </div>
      ))}
    </div>
  )
}

function ManualControls({
  row,
  value,
  flag,
  onScore,
  onFlag,
}: {
  row: RatingRow
  value?: number
  flag: string
  onScore: (row: RatingRow, value: number) => void
  onFlag: (row: RatingRow, value: string) => void
}) {
  return (
    <section className="manual-panel">
      <div>
        <span>人工评分</span>
        <div className="score-buttons">
          {manualScores.map((score) => (
            <button
              className={value === score ? 'active' : ''}
              type="button"
              onClick={() => onScore(row, score)}
              key={score}
            >
              {score.toFixed(1)}
            </button>
          ))}
        </div>
      </div>
      <label>
        <span>人工问题标签</span>
        <select value={flag} onChange={(event) => onFlag(row, event.target.value)}>
          {issueOptions.map((option) => (
            <option value={option.value} key={option.value || 'none'}>{option.label}</option>
          ))}
        </select>
      </label>
    </section>
  )
}

function AiEvaluationPanel({ state, textureCount = 0 }: { state?: AiJudgeState; textureCount?: number }) {
  if (!state?.evaluation) return null
  const evaluation = state.evaluation
  const metricEntries = Object.entries(evaluation.metrics ?? {}).filter(([, value]) => typeof value === 'number')
  const hasDerivedIntentionalFloating = evaluation.issues.some((issue) => issue.category === 'component_floating' && getFloatingDisposition(issue) === 'intentional')

  return (
    <section className="ai-panel">
      <header>
        <div>
          <span>AI 原始测评</span>
          <h3>{state.model ?? 'AI 评测模型'}</h3>
        </div>
        <div className={`gate-pill ${evaluation.gate === 'GALLERY_REJECT' ? 'reject' : ''}`}>
          {decisionLabels[evaluation.eligibilityDecision]} · {evaluation.retentionProbability.toFixed(2)}
        </div>
      </header>
      <div className="ai-summary-grid">
        <div><span>保留概率</span><b>{evaluation.retentionProbability.toFixed(2)}</b></div>
        <div><span>视觉质量</span><b>{evaluation.visualScore.toFixed(2)}</b></div>
        <div><span>展示库吸引力</span><b>{evaluation.appealScore.toFixed(2)}</b></div>
        <div><span>判断置信度</span><b>{evaluation.decisionConfidence.toFixed(2)}</b></div>
        <div><span>GLB 真实贴图资源</span><b>{textureCount > 0 ? `${textureCount} 张` : '无'}</b></div>
        <div><span>AI 视觉材质表现</span><b>{materialLevelLabels[displayedMaterialLevel(evaluation)]}</b></div>
        <div><span>动画兼容性</span><b>{animationLabels[evaluation.animationCompatibility]}</b></div>
      </div>
      <div className="material-evidence">
        <header>
          <div><span>材质证据</span><b>{materialLevelLabels[displayedMaterialLevel(evaluation)]}</b></div>
          <p>{displayAiText(evaluation.materialEvidence.rationale)}</p>
        </header>
        <div>
          <span>语义区分 <b>{evaluation.materialEvidence.semanticSeparation.toFixed(2)}</b></span>
          <span>表面信息 <b>{evaluation.materialEvidence.surfaceInformation.toFixed(2)}</b></span>
          <span>风格意图 <b>{evaluation.materialEvidence.styleIntent.toFixed(2)}</b></span>
          <span>纹理贡献 <b>{evaluation.materialEvidence.textureContribution.toFixed(2)}</b></span>
        </div>
      </div>
      {evaluation.textureEffectiveness ? (
        <div className="material-evidence">
          <header>
            <div><span>贴图有效性证据</span><b>{evaluation.textureEffectiveness.applicable ? '适用' : '不适用'}</b></div>
            <p>{displayAiText(evaluation.textureEffectiveness.rationale)}</p>
          </header>
          <div>
            <span>对齐准确度 <b>{evaluation.textureEffectiveness.alignmentAccuracy.toFixed(2)}</b></span>
            <span>关键区域清晰度 <b>{evaluation.textureEffectiveness.keyRegionClarity.toFixed(2)}</b></span>
            <span>有效细节明确度 <b>{evaluation.textureEffectiveness.detailSpecificity.toFixed(2)}</b></span>
            <span>含糊细节覆盖率 <b>{evaluation.textureEffectiveness.ambiguousDetailCoverage.toFixed(2)}</b></span>
            <span>结构对应性 <b>{evaluation.textureEffectiveness.structureCorrespondence.toFixed(2)}</b></span>
            <span>语义损伤 <b>{evaluation.textureEffectiveness.semanticDamage ? '是' : '否'}</b></span>
            <span>检查区域 <b>{evaluation.textureEffectiveness.keyRegions.length ? evaluation.textureEffectiveness.keyRegions.join('、') : '未列出'}</b></span>
          </div>
        </div>
      ) : null}
      <div className="integrity-gates">
        {Object.entries(evaluation.integrityGates).map(([key, gate]) => (
          <article className={`is-${gate.status}`} key={key}>
            <header><span>{integrityGateLabels[key] ?? key}</span><b>{integrityStatusLabels[gate.status]}</b></header>
            <p>{key === 'mesh' && gate.status === 'review' && hasDerivedIntentionalFloating
              ? 'AI 原始测评曾将悬浮物列为疑似结构异常；二次机筛已确认其具有完整独立语义，按设计型悬浮处理，不作为断件'
              : gate.reasons.length ? gate.reasons.map(displayAiText).join(' / ') : '未发现不可补偿的完整性问题'}</p>
          </article>
        ))}
      </div>
      {evaluation.rejectionReasons.length ? (
        <div className="rejection-reasons">
          <b>AI 原始拒绝原因</b>
          <p>{evaluation.rejectionReasons.map(displayAiText).join(' / ')}</p>
        </div>
      ) : null}
      <div className="ai-copy">
        <b>AI 问题判断</b>
        <p>{issueText(evaluation.issueTags, evaluation.issueSummary)}</p>
      </div>
      {evaluation.issues.length ? (
        <div className="evidence-issues">
          {evaluation.issues.map((issue, index) => (
            <article key={`${issue.category}-${issue.region}-${index}`}>
              <header>
                <b>{issueCategoryLabels[issue.category] ?? issue.category}</b>
                <span>{issue.region}</span>
                {issue.semanticDamage ? <strong>语义损伤</strong> : null}
              </header>
              <div>
                <span>严重度 <b>{issue.severity.toFixed(2)}</b></span>
                <span>影响面积 <b>{issue.affectedArea.toFixed(2)}</b></span>
                <span>可读性损失 <b>{issue.readabilityLoss.toFixed(2)}</b></span>
                <span>多视角持续性 <b>{issue.multiviewPersistence.toFixed(2)}</b></span>
                <span>设计意图歧义 <b>{issue.designIntentAmbiguity.toFixed(2)}</b></span>
                {issue.category === 'component_floating' ? <span>悬浮性质 <b>{displayedFloatingIntent(issue)}</b></span> : null}
                {issue.category === 'component_floating' ? <span>连接预期 <b>{displayedConnectionExpectation(issue)}</b></span> : null}
              </div>
              <p>{displayAiText(issue.rationale)}</p>
            </article>
          ))}
        </div>
      ) : null}
      {evaluation.judgeNotes?.length ? (
        <div className="ai-copy">
          <b>AI 备注</b>
          <ul>
            {evaluation.judgeNotes.map((note, index) => <li key={`${index}-${note}`}>{displayAiText(note)}</li>)}
          </ul>
        </div>
      ) : null}
      <details className="raw-block">
        <summary>查看 AI 原始测评数据</summary>
        {metricEntries.length ? (
          <div className="metric-list">
            <small>以下指标是 AI 根据截图进行的视觉估算，不是程序直接测量的几何或像素数据。</small>
            {metricEntries.map(([key, value]) => <span key={key}>{key}: {(value as number).toFixed(2)}</span>)}
          </div>
        ) : null}
        <pre>{JSON.stringify(evaluation, null, 2)}</pre>
      </details>
    </section>
  )
}

function ModelCard({
  row,
  rejected,
  postScreeningDecision,
  evaluation,
  aiState,
  manualScore,
  flag,
  calibrationCount,
  onRunAi,
  onScore,
  onFlag,
}: {
  row: RatingRow
  rejected: boolean
  postScreeningDecision: PostScreeningDecision
  evaluation: GalleryEvaluation
  aiState?: AiJudgeState
  manualScore?: number
  flag: string
  calibrationCount: number
  onRunAi: (row: RatingRow) => void
  onScore: (row: RatingRow, value: number) => void
  onFlag: (row: RatingRow, value: string) => void
}) {
  const inspection = inspectionFor(row)
  const evidencePackage = createGalleryEvidencePackage({ modelId: row.id, prompt: row.prompt, modelUrl: row.modelUrl })
  const hasAiEvaluation = Boolean(aiState?.evaluation)
  const displayScore = manualScore ?? evaluation.retentionProbability
  const weakest = [...evaluation.dimensions].sort((left, right) => left.value - right.value)[0]
  const tone = rejected || postScreeningDecision === 'REJECT' ? 'red' : evaluation.retentionProbability >= 0.85 ? 'green' : 'blue'
  const aiLabel = aiState?.status === 'loading' ? 'AI 测评中' : aiState?.evaluation ? '再次进行 AI 测评' : '开始 AI 测评'

  return (
    <article className={`model-card ${rejected ? 'is-rejected' : ''}`}>
      <header className="model-head">
        <div>
          <span>{row.id} · {visualLabels[row.visual]}</span>
          <h2>{row.prompt}</h2>
          <p>{row.fileName ?? row.modelUrl}</p>
        </div>
        <div className="head-actions">
          <div className={`gate-pill ${hasAiEvaluation && postScreeningDecision === 'REJECT' ? 'reject' : ''}`}>
            {hasAiEvaluation ? decisionLabels[postScreeningDecision] : '未测评'}
          </div>
          <button type="button" disabled={aiState?.status === 'loading'} onClick={() => onRunAi(row)}>
            {aiLabel}
          </button>
        </div>
      </header>

      <div className={`model-body ${hasAiEvaluation ? '' : 'asset-only'}`}>
        <section className="preview-column">
          <ModelPreview url={row.modelUrl} label={row.prompt} />
        </section>
        <section className="snapshot-grid">
          {uiViews.map((view) => (
            <ModelSnapshot url={row.modelUrl} view={view.key} label={`${row.prompt} ${view.label}`} key={view.key} />
          ))}
        </section>
        {hasAiEvaluation ? <section className="score-column">
          <div className="score-top">
            <ScoreRing label={manualScore === undefined ? hasAiEvaluation ? '保留概率' : '本地评估' : '人工评分'} value={displayScore} tone={tone} />
            <ScoreRing label="展示吸引力" value={evaluation.appealScore} tone={evaluation.appealScore >= 0.85 ? 'green' : 'blue'} />
          </div>
          <DimensionBars evaluation={evaluation} />
          <ManualControls row={row} value={manualScore} flag={flag} onScore={onScore} onFlag={onFlag} />
        </section> : null}
      </div>

      {hasAiEvaluation ? <section className="model-meta">
        <div><span>网格</span><b>{inspection.meshCount}</b><small>{inspection.geometrySummary}</small></div>
        <div><span>贴图资源</span><b>{row.textureCount ?? 0} 张图片</b><small>{row.materialCount ?? 0} 个材质 · UV {row.uvMeshCount ?? 0}/{row.meshCount ?? 0}</small></div>
        <div><span>AI 材质判断</span><b>{materialLevelLabels[displayedMaterialLevel(evaluation)]}</b><small>{materialLevelGuidance[displayedMaterialLevel(evaluation)]}</small></div>
        <div><span>最低评分项</span><b>{dimensionLabels[weakest.key] ?? weakest.label} {weakest.value.toFixed(2)}</b><small>保留参考线 {filterThreshold.toFixed(2)}</small></div>
        <div><span>证据</span><b>{evidencePackage.views.length} 个视角</b><small>界面显示 3 个，AI 接收全部视角</small></div>
        <div><span>文件</span><b>{formatBytes(row.fileSize)}</b><small>{row.updatedAt ? new Date(row.updatedAt).toLocaleDateString('zh-CN') : '本地模型'}</small></div>
        <div><span>校准</span><b>{calibrationCount}</b><small>已记录人工评分</small></div>
      </section> : null}

      {hasAiEvaluation ? <section className="issue-strip">
        <span>当前判定</span>
        <b>{postScreeningReason(evaluation, postScreeningDecision, `${row.prompt} ${row.fileName ?? ''}`, (row.textureCount ?? 0) > 0)}</b>
      </section> : null}

      {aiState?.status === 'error' ? <div className="error-strip">{aiState.error}</div> : null}
      <AiEvaluationPanel state={aiState} textureCount={row.textureCount} />
    </article>
  )
}

function App() {
  const initialCases = useMemo(() => loadCalibrationCases(), [])
  const [rows, setRows] = useState<RatingRow[]>([])
  const [manifestState, setManifestState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [queue, setQueue] = useState<QueueKey>('untested')
  const [queuePage, setQueuePage] = useState(1)
  const [aiJudgeModel, setAiJudgeModel] = useState('gpt-5.6')
  const [calibrationCases, setCalibrationCases] = useState(initialCases)
  const [manualScores, setManualScores] = useState<Record<string, number>>(() => (
    Object.fromEntries(initialCases.filter((item) => typeof item.manualScore === 'number').map((item) => [item.modelId, item.manualScore ?? 0]))
  ))
  const [flags, setFlags] = useState<Record<string, string>>(() => (
    Object.fromEntries(initialCases.filter((item) => item.issueTag).map((item) => [item.modelId, item.issueTag ?? '']))
  ))
  const [aiJudges, setAiJudges] = useState<Record<string, AiJudgeState>>({})
  const aiJudgesRef = useRef<Record<string, AiJudgeState>>({})
  const [batchJudge, setBatchJudge] = useState<BatchJudgeState>({ running: false, total: 0, completed: 0, failed: 0 })
  const [tripoProjects, setTripoProjects] = useState<TripoProject[]>([])
  const [tripoTotal, setTripoTotal] = useState(0)
  const [tripoOffset, setTripoOffset] = useState(0)
  const [tripoState, setTripoState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [tripoMessage, setTripoMessage] = useState('')
  const [importingProjectId, setImportingProjectId] = useState('')
  const [tripoProjectIds, setTripoProjectIds] = useState('')
  const [tripoBatchImport, setTripoBatchImport] = useState<TripoBatchImportState>({ running: false, total: 0, completed: 0, imported: 0, existing: 0, failures: [] })

  const refreshManifest = () => {
    setManifestState('loading')
    return fetch('/models/manifest.json', { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('manifest unavailable')
        return response.json() as Promise<RatingRow[]>
      })
      .then((manifestRows) => {
        setRows(manifestRows)
        setManifestState('ready')
        return fetch('/api/evaluations', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() : null)
          .then((payload: null | { evaluations?: Record<string, StoredEvaluation> }) => {
            if (!payload?.evaluations) return
            const restored = Object.fromEntries(manifestRows.flatMap((row) => {
              const record = row.fileName ? payload.evaluations?.[row.fileName] : undefined
              return record ? [[row.id, { status: 'ready', evaluation: record.evaluation, model: record.judgeModel } satisfies AiJudgeState]] : []
            }))
            setAiJudges((current) => ({ ...restored, ...current }))
          })
      })
      .catch((error) => {
        setManifestState('error')
        throw error
      })
  }

  useEffect(() => {
    saveCalibrationCases(calibrationCases)
  }, [calibrationCases])

  useEffect(() => {
    aiJudgesRef.current = aiJudges
  }, [aiJudges])

  useEffect(() => {
    refreshManifest().catch(() => setRows(demoRows))
  }, [])

  const loadTripoProjects = (offset = tripoOffset) => {
    setTripoState('loading')
    setTripoMessage('')
    fetch(`/api/tripo/projects?offset=${offset}&size=12&type=all`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json() as TripoProjectsResponse
        if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to load Tripo projects')
        return result
      })
      .then((result) => {
        setTripoProjects(result.projects ?? [])
        setTripoTotal(result.total ?? 0)
        setTripoOffset(offset)
        setTripoState('ready')
      })
      .catch((error) => {
        setTripoState('error')
        setTripoMessage(error instanceof Error ? error.message : 'Unable to load Tripo projects')
      })
  }

  const importTripoProject = (project: TripoProject) => {
    setImportingProjectId(project.project_id)
    setTripoMessage('')
    fetch('/api/tripo/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.project_id,
        projectName: project.project_name,
        operatorId: project.operator?.operator_id,
      }),
    })
      .then(async (response) => {
        const result = await response.json() as TripoImportResponse
        if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to import Tripo model')
        return result
      })
      .then(async (result) => {
        await refreshManifest()
        setTripoMessage(result.alreadyImported ? `${result.fileName} is already in the local pool.` : `Imported ${result.fileName}.`)
      })
      .catch((error) => {
        setTripoMessage(error instanceof Error ? error.message : 'Unable to import Tripo model')
      })
      .finally(() => setImportingProjectId(''))
  }

  const importTripoProjectIds = async () => {
    if (tripoBatchImport.running) return
    const projectIds = [...new Set(tripoProjectIds.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean))]
    if (!projectIds.length) {
      setTripoMessage('请输入至少一个 Tripo Project ID。')
      return
    }

    setTripoMessage('')
    setTripoBatchImport({ running: true, total: projectIds.length, completed: 0, imported: 0, existing: 0, failures: [] })
    let imported = 0
    let existing = 0
    const failures: Array<{ projectId: string; error: string }> = []

    for (const [index, projectId] of projectIds.entries()) {
      try {
        const response = await fetch('/api/tripo/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId, projectName: projectId }),
        })
        const result = await response.json() as TripoImportResponse
        if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to import Tripo model')
        if (result.alreadyImported) existing += 1
        else imported += 1
      } catch (error) {
        failures.push({ projectId, error: error instanceof Error ? error.message : 'Unable to import Tripo model' })
      }
      setTripoBatchImport({ running: true, total: projectIds.length, completed: index + 1, imported, existing, failures: [...failures] })
    }

    if (imported || existing) await refreshManifest().catch(() => undefined)
    setQueue('untested')
    setTripoBatchImport({ running: false, total: projectIds.length, completed: projectIds.length, imported, existing, failures })
    setTripoMessage(`批量导入完成：新增 ${imported}，已存在 ${existing}，失败 ${failures.length}。`)
    if (!failures.length) setTripoProjectIds('')
  }

  const evaluations = useMemo(() => {
    return Object.fromEntries(rows.map((row) => [row.id, aiJudges[row.id]?.evaluation ?? localEvaluationFor(row)]))
  }, [aiJudges, rows])

  const postScreeningDecisions = useMemo(() => {
    return Object.fromEntries(rows.map((row) => [row.id, applyPostScreening(evaluations[row.id], `${row.prompt} ${row.fileName ?? ''}`, (row.textureCount ?? 0) > 0)])) as Record<string, PostScreeningDecision>
  }, [evaluations, rows])

  const untestedRows = rows.filter((row) => !aiJudges[row.id]?.evaluation)
  const evaluatedRows = rows.filter((row) => Boolean(aiJudges[row.id]?.evaluation))
  const rejectedRows = evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'REJECT')
  const reviewRows = evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'REVIEW')
  const passedRows = evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'PASS')
  const queueRows: Record<QueueKey, RatingRow[]> = { untested: untestedRows, rejected: rejectedRows, review: reviewRows, passed: passedRows }
  const visibleRows = queueRows[queue]
  const totalQueuePages = Math.max(1, Math.ceil(visibleRows.length / modelsPerPage))
  const visiblePage = Math.min(queuePage, totalQueuePages)
  const pagedRows = visibleRows.slice((visiblePage - 1) * modelsPerPage, visiblePage * modelsPerPage)

  useEffect(() => {
    setQueuePage(1)
  }, [queue])

  useEffect(() => {
    if (queuePage > totalQueuePages) setQueuePage(totalQueuePages)
  }, [queuePage, totalQueuePages])

  const changeQueue = (nextQueue: QueueKey) => {
    cancelPendingPreviewRenders()
    setQueue(nextQueue)
  }

  const changeQueuePage = (nextPage: number, scrollToTop = false) => {
    cancelPendingPreviewRenders()
    setQueuePage(Math.max(1, Math.min(totalQueuePages, nextPage)))
    if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const recordCalibration = (row: RatingRow, patch: { manualScore?: number; issueTag?: string }) => {
    const evaluation = aiJudges[row.id]?.evaluation ?? localEvaluationFor(row)
    setCalibrationCases((current) => upsertCalibrationCase(current, {
      modelId: row.id,
      prompt: row.prompt,
      visual: row.visual,
      fileName: row.fileName,
      manualScore: patch.manualScore ?? manualScores[row.id],
      issueTag: patch.issueTag ?? flags[row.id],
      aiScore: evaluation.score,
      aiAppealScore: evaluation.appealScore,
      aiGate: evaluation.gate,
      aiGrade: evaluation.grade,
      aiIssueSummary: evaluation.issueSummary,
      aiIssueTags: evaluation.issueTags,
    }))
  }

  const handleScore = (row: RatingRow, value: number) => {
    setManualScores((current) => ({ ...current, [row.id]: value }))
    recordCalibration(row, { manualScore: value })
  }

  const handleFlag = (row: RatingRow, value: string) => {
    setFlags((current) => ({ ...current, [row.id]: value }))
    recordCalibration(row, { issueTag: value })
  }

  const handleRunAi = async (row: RatingRow) => {
    if (aiJudgesRef.current[row.id]?.status === 'loading') return false
    const previousState = aiJudgesRef.current[row.id]
    const forceRefresh = Boolean(previousState?.evaluation)
    const loadingState: AiJudgeState = {
      status: 'loading',
      evaluation: previousState?.evaluation,
      model: previousState?.model,
    }
    aiJudgesRef.current = { ...aiJudgesRef.current, [row.id]: loadingState }
    setAiJudges((current) => ({ ...current, [row.id]: loadingState }))
    const currentEvaluation = evaluations[row.id] ?? localEvaluationFor(row)
    const issueTag = flags[row.id] || currentEvaluation.issueTags[0]
    const calibrationContext = selectCalibrationCases(calibrationCases, {
      modelId: row.id,
      prompt: row.prompt,
      visual: row.visual,
      fileName: row.fileName,
      issueTag,
    })

    try {
      const result = await runAiGalleryJudge({
        id: row.id,
        prompt: row.prompt,
        visual: row.visual,
        modelUrl: row.modelUrl,
        judgeModel: aiJudgeModel,
        fileName: row.fileName,
        textureCount: row.textureCount,
        materialCount: row.materialCount,
        uvMeshCount: row.uvMeshCount,
        meshCount: row.meshCount,
        forceRefresh,
        calibrationCases: calibrationContext,
      })
      setAiJudges((current) => ({
        ...current,
        [row.id]: { status: 'ready', evaluation: result.evaluation, model: result.model },
      }))
      aiJudgesRef.current = { ...aiJudgesRef.current, [row.id]: { status: 'ready', evaluation: result.evaluation, model: result.model } }
      const persistenceResponse = await fetch('/api/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: row.id,
          prompt: row.prompt,
          visual: row.visual,
          modelUrl: row.modelUrl,
          fileName: row.fileName ?? row.modelUrl,
          judgeModel: result.model,
          evaluatedAt: new Date().toISOString(),
          evaluation: result.evaluation,
        } satisfies StoredEvaluation),
      })
      if (!persistenceResponse.ok) throw new Error('AI result completed but could not be saved to disk')
      return true
    } catch (error) {
      setAiJudges((current) => ({
        ...current,
        [row.id]: {
          status: 'error',
          evaluation: previousState?.evaluation,
          model: previousState?.model,
          error: error instanceof Error ? error.message : 'AI Judge failed',
        },
      }))
      aiJudgesRef.current = { ...aiJudgesRef.current, [row.id]: { status: 'error', evaluation: previousState?.evaluation, model: previousState?.model, error: error instanceof Error ? error.message : 'AI Judge failed' } }
      return false
    }
  }

  const handleRunAllAi = async () => {
    if (batchJudge.running) return
    const pendingRows = rows.filter((row) => !aiJudges[row.id]?.evaluation && aiJudges[row.id]?.status !== 'loading')
    if (!pendingRows.length) return

    setQueue('untested')
    setBatchJudge({ running: true, total: pendingRows.length, completed: 0, failed: 0 })
    let failed = 0
    for (const [index, row] of pendingRows.entries()) {
      const currentState = aiJudgesRef.current[row.id]
      if (!currentState?.evaluation && currentState?.status !== 'loading') {
        const succeeded = await handleRunAi(row)
        if (!succeeded) failed += 1
      }
      setBatchJudge({ running: true, total: pendingRows.length, completed: index + 1, failed })
    }
    setBatchJudge({ running: false, total: pendingRows.length, completed: pendingRows.length, failed })
  }

  const handleReRunAllAi = async () => {
    if (batchJudge.running) return
    const pendingRows = evaluatedRows.filter((row) => aiJudges[row.id]?.status !== 'loading')
    if (!pendingRows.length) return
    const initialEvaluations = new Map(pendingRows.map((row) => [row.id, aiJudgesRef.current[row.id]?.evaluation]))

    setBatchJudge({ running: true, total: pendingRows.length, completed: 0, failed: 0 })
    let failed = 0
    for (const [index, row] of pendingRows.entries()) {
      const currentState = aiJudgesRef.current[row.id]
      const wasUpdatedManually = currentState?.evaluation !== initialEvaluations.get(row.id)
      if (currentState?.status !== 'loading' && !wasUpdatedManually) {
        const succeeded = await handleRunAi(row)
        if (!succeeded) failed += 1
      }
      setBatchJudge({ running: true, total: pendingRows.length, completed: index + 1, failed })
    }
    setBatchJudge({ running: false, total: pendingRows.length, completed: pendingRows.length, failed })
  }

  const handleClearEvaluations = async () => {
    if (batchJudge.running) return
    const response = await fetch('/api/evaluations', { method: 'DELETE' })
    if (!response.ok) throw new Error('Unable to clear evaluation records')
    setAiJudges({})
    aiJudgesRef.current = {}
    setCalibrationCases([])
    setManualScores({})
    setFlags({})
    setQueue('untested')
    setQueuePage(1)
    setBatchJudge({ running: false, total: 0, completed: 0, failed: 0 })
  }

  const aiReadyCount = Object.values(aiJudges).filter((state) => state.evaluation).length
  const loadingCount = Object.values(aiJudges).filter((state) => state.status === 'loading').length

  return (
    <main className="app-shell">
      <header className="app-topbar">
        <div className="brand-block">
          <span>Gen3D 展示库评测</span>
          <h1>3D 模型展示库审核</h1>
        </div>
        <div className="topbar-controls">
          <label>
          <span>AI 模型</span>
            <select value={aiJudgeModel} onChange={(event) => setAiJudgeModel(event.target.value)}>
              {aiJudgeModels.map((model) => <option value={model.value} key={model.value}>{model.label}</option>)}
            </select>
          </label>
          <button
            className="batch-judge-button"
            type="button"
            disabled={batchJudge.running || !untestedRows.length || loadingCount > 0}
            onClick={handleRunAllAi}
          >
            {batchJudge.running ? `测评中 ${batchJudge.completed}/${batchJudge.total}` : `一键测评 ${untestedRows.length}`}
          </button>
          <button className="batch-judge-button" type="button" disabled={batchJudge.running || !evaluatedRows.length || loadingCount > 0} onClick={handleReRunAllAi}>
            {batchJudge.running ? `重新测评中 ${batchJudge.completed}/${batchJudge.total}` : `重新测评已测模型 ${evaluatedRows.length}`}
          </button>
          <button className="batch-judge-button" type="button" disabled={batchJudge.running} onClick={() => void handleClearEvaluations()}>
            清空测评记录
          </button>
          {batchJudge.total > 0 && !batchJudge.running ? <small className={batchJudge.failed ? 'batch-status error' : 'batch-status'}>
            已完成 {batchJudge.completed}/{batchJudge.total}{batchJudge.failed ? `，失败 ${batchJudge.failed}` : ''}
          </small> : null}
        </div>
      </header>

      <section className="metric-strip">
        <div><span>本地模型</span><b>{manifestState === 'loading' ? '...' : rows.length}</b><small>{manifestState === 'error' ? '清单加载失败，当前使用演示队列' : '模型目录：public/models'}</small></div>
        <div><span>未测评</span><b>{untestedRows.length}</b><small>等待 AI 测评</small></div>
        <div><span>拒绝</span><b>{rejectedRows.length}</b><small>未通过自动筛选</small></div>
        <div><span>人工审核</span><b>{reviewRows.length}</b><small>等待人工选择</small></div>
        <div><span>通过</span><b>{passedRows.length}</b><small>通过自动筛选</small></div>
        <div><span>已完成 AI 测评</span><b>{aiReadyCount}</b><small>{loadingCount ? `${loadingCount} 个测评中` : '空闲'}</small></div>
        <div><span>校准案例</span><b>{calibrationCases.length}</b><small>已保存到本地浏览器</small></div>
      </section>

      <section className="tripo-pool" aria-label="Tripo 样例模型池">
        <header>
          <div>
            <span>Tripo 样例模型池</span>
            <b>{tripoState === 'ready' ? `${tripoTotal.toLocaleString()} 个账户项目` : '按需导入测试模型'}</b>
          </div>
          <div className="tripo-actions">
            {tripoState === 'ready' ? <>
              <button type="button" title="上一页" disabled={tripoOffset === 0} onClick={() => loadTripoProjects(Math.max(0, tripoOffset - 12))}>上一页</button>
              <span>{tripoOffset + 1}-{Math.min(tripoOffset + tripoProjects.length, tripoTotal)}</span>
              <button type="button" title="下一页" disabled={tripoOffset + tripoProjects.length >= tripoTotal} onClick={() => loadTripoProjects(tripoOffset + 12)}>下一页</button>
            </> : null}
            <button className="primary" type="button" disabled={tripoState === 'loading'} onClick={() => loadTripoProjects(0)}>
              {tripoState === 'loading' ? '加载中...' : tripoState === 'ready' ? '刷新' : '连接命令行工具'}
            </button>
          </div>
        </header>
        <div className="tripo-id-import">
          <label htmlFor="tripo-project-ids">
            <span>按 Project ID 批量加载</span>
            <textarea
              id="tripo-project-ids"
              value={tripoProjectIds}
              disabled={tripoBatchImport.running}
              placeholder={'每行输入一个 Project ID，也支持逗号或空格分隔'}
              onChange={(event) => setTripoProjectIds(event.target.value)}
            />
          </label>
          <div className="tripo-id-actions">
            <button type="button" disabled={tripoBatchImport.running || !tripoProjectIds.trim()} onClick={importTripoProjectIds}>
              {tripoBatchImport.running ? `加载中 ${tripoBatchImport.completed}/${tripoBatchImport.total}` : '批量加载模型'}
            </button>
            <small>模型将导出为 GLB 并保存到 public/models</small>
          </div>
        </div>
        {tripoBatchImport.failures.length ? <details className="tripo-import-failures">
          <summary>查看失败项目（{tripoBatchImport.failures.length}）</summary>
          <ul>{tripoBatchImport.failures.map((failure) => <li key={failure.projectId}><b>{failure.projectId}</b><span>{failure.error}</span></li>)}</ul>
        </details> : null}
        {tripoMessage ? <p className={tripoState === 'error' ? 'tripo-message error' : 'tripo-message'}>{tripoMessage}</p> : null}
        {tripoState === 'ready' ? <div className="tripo-projects">
          {tripoProjects.map((project) => (
            <article key={project.project_id}>
              <div>
                <b title={project.project_name}>{project.project_name || 'Untitled project'}</b>
                <span>{project.operator?.type ?? 'unknown'} · {project.operator?.status ?? 'unknown'}</span>
              </div>
              <button
                type="button"
                disabled={project.operator?.status !== 'success' || Boolean(importingProjectId)}
                onClick={() => importTripoProject(project)}
              >
                {importingProjectId === project.project_id ? '导入中...' : '导入'}
              </button>
            </article>
          ))}
        </div> : null}
      </section>

      <section className="workbench">
        <div className="queue-tabs">
          <button className={queue === 'untested' ? 'active' : ''} type="button" onClick={() => changeQueue('untested')}>
            未测评 <b>{untestedRows.length}</b>
          </button>
          <button className={queue === 'rejected' ? 'active' : ''} type="button" onClick={() => changeQueue('rejected')}>
            拒绝 <b>{rejectedRows.length}</b>
          </button>
          <button className={queue === 'review' ? 'active' : ''} type="button" onClick={() => changeQueue('review')}>
            人工审核 <b>{reviewRows.length}</b>
          </button>
          <button className={queue === 'passed' ? 'active' : ''} type="button" onClick={() => changeQueue('passed')}>
            通过 <b>{passedRows.length}</b>
          </button>
        </div>

        <div className="queue-note">
          {queue === 'untested' ? '等待 AI 测评的模型。实时工作流中，此状态通常只会短暂存在。'
            : queue === 'rejected' ? '未通过二次自动筛选的模型。仍可进行人工评分，用于校准。'
              : queue === 'review' ? '处于边界条件或存在不确定性的模型，等待人工选择。'
                : '已通过二次自动筛选，可进入展示库候选池的模型。'}
        </div>

        {visibleRows.length > modelsPerPage ? <div className="queue-pagination">
          <button type="button" title="上一页" disabled={visiblePage === 1} onClick={() => changeQueuePage(visiblePage - 1)}>←</button>
          <span>第 {visiblePage} / {totalQueuePages} 页 · 当前显示 {(visiblePage - 1) * modelsPerPage + 1}-{Math.min(visiblePage * modelsPerPage, visibleRows.length)} / {visibleRows.length}</span>
          <button type="button" title="下一页" disabled={visiblePage === totalQueuePages} onClick={() => changeQueuePage(visiblePage + 1)}>→</button>
        </div> : null}

        <div className="model-list">
          {pagedRows.length ? pagedRows.map((row) => (
            <ModelCard
              row={row}
              rejected={queue === 'rejected'}
              postScreeningDecision={postScreeningDecisions[row.id]}
              evaluation={evaluations[row.id]}
              aiState={aiJudges[row.id]}
              manualScore={manualScores[row.id]}
              flag={flags[row.id] ?? ''}
              calibrationCount={calibrationCases.length}
              onRunAi={handleRunAi}
              onScore={handleScore}
              onFlag={handleFlag}
              key={row.id}
            />
          )) : <div className="empty-state">此队列中没有模型。</div>}
        </div>

        {visibleRows.length > modelsPerPage ? <div className="queue-pagination bottom">
          <button type="button" title="上一页" disabled={visiblePage === 1} onClick={() => changeQueuePage(visiblePage - 1, true)}>←</button>
          <span>第 {visiblePage} / {totalQueuePages} 页</span>
          <button type="button" title="下一页" disabled={visiblePage === totalQueuePages} onClick={() => changeQueuePage(visiblePage + 1, true)}>→</button>
        </div> : null}
      </section>
    </main>
  )
}

export default App

