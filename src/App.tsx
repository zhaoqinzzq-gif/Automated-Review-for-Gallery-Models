import { GalleryShortlistPanel, type GalleryCandidateView } from './GalleryShortlistPanel'
import { useGalleryShortlist } from './useGalleryShortlist'
import { toggleGalleryCandidate } from './galleryShortlist'
import { AppealScoreDetails } from './AppealScoreDetails'
import { automaticAnimationImport } from './automaticAnimationImport.ts'
import { useEffect, useMemo, useState } from 'react'
import { useRef } from 'react'
import './workbench.css'
import './workspace.css'
import './workspaceTheme.css'
import './workspaceInspection.css'
import './galleryShortlist.css'
import { ModelWorkspaceDetails, type DetailTab } from './ModelWorkspaceDetails'
import { WorkspaceDialog, WorkspaceDisclosure, WorkspaceMenu } from './WorkspaceControls'
import { RawEvaluationReport } from './RawEvaluationReport'
import { ObservationDetails } from './ObservationDetails'
import { modelKey, matchesModelQuery, readableModelName, readWorkspaceNavigation, rememberWorkspaceNavigation, resolveWorkspaceSelection, queueForDecision, formatEvaluationTime, conciseDecisionReason, sortByAppealDescending } from './workspacePresentation'
import { ComponentDownload } from './ComponentDownload'
import { ModelStorageSettings, ModelStorageImportLocation } from './ModelStorageSettings'
import { holdModelStorage } from './modelStorageApi'
import { ModelThumbnail } from './ModelThumbnail'
import { modelThumbnailIdentity } from './modelThumbnailCache'
import { acquireEvaluationWorker } from './evaluationWorkerPool'
import { evaluationParallelism } from './evaluationSlots'
import { startLocalTiming } from './publicTimingAdapter'
import { runConcurrentEvaluations } from './concurrentEvaluation'
import { parseTripoProjectInputs } from './tripoProjectInput'
import { galleryRulesVersion } from './referencePolicy'
import { focusedRulesVersion } from './focusedReview'
import { efficientRulesVersion } from './efficientReview'
import { assessmentPolicyVersion } from './assessmentPolicy'
import { classifyAsIs, type AsIsClassification } from './asIsClassification'
import { ClassificationDetails } from './ClassificationDetails'
import { IssueEvidencePanel } from './IssueEvidencePanel'
import { LocalEvidenceGallery } from './LocalEvidenceGallery'
import {
  loadCalibrationCases,
  saveCalibrationCases,
  selectCalibrationCases,
  upsertCalibrationCase,
} from './calibrationCases'
import {
  evaluateGalleryCandidate,
  getVisualQualityScore,
  isEffectivelyStylizedMaterial,
  type GalleryEvaluation,
  type GalleryVisualType,
} from './galleryEvaluation'
import { analyzeModel, demoModelInspections, type ModelInspection } from './modelAnalysis'
import { ModelPreview, type ModelEvidenceView, type SelectModelEvidence } from './ModelViewer'
import { pendingDefectEvidence, visibleDefectEvidence } from './defectEvidence'
import { cancelPendingPreviewRenders, inspectModelResources } from './modelEvidenceRenderer'
import { agentFetch, agentUrl, readAgentHealth, hasOwnEvaluationProxy } from './agentApi'
import { ViewCalibrationPanel, type CalibratableModel } from './ViewCalibrationPanel'
import { calibratedModelUrl } from './viewCalibration'
import { skinDowngradeReason } from './skinWeightPolicy.ts'
import { summarizeSkinWeights } from './skinWeightAudit.ts'
import { SkinWeightDetails } from './SkinWeightDetails.tsx'
import { applyPostScreening, getFloatingDisposition, postScreeningReason, type PostScreeningDecision } from './postScreening'

type QueueKey = 'untested' | 'rejected' | 'review' | 'passed'

type RatingRow = CalibratableModel & {
  id: string
  prompt: string
  visual: GalleryVisualType
  modelUrl: string
  fileName?: string
  fileSize?: number
  updatedAt?: string
  meshCount?: number
  requiresRigInspection?: boolean
  rig?: import('./skinWeightAudit').RigInfo
  skinWeightAudit?: import('./skinWeightAudit').SkinWeightAudit
  triangleCount?: number
  textureCount?: number
  materialResources?: import('./materialResourceAudit').MaterialResourceAudit
  materialCount?: number
  uvMeshCount?: number
  inputImageUrls?: string[]
  inputImageStatus?: 'ready' | 'unavailable' | 'error'
  inputImageMessage?: string
}

type AiJudgeState = {
  progress?: string
  status: 'loading' | 'ready' | 'error'
  evaluation?: GalleryEvaluation
  model?: string
  evaluatedAt?: string
  error?: string
}

type BatchJudgeState = {
  kind: 'pending' | 'rerun'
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
  inputImageCount?: number
  inputImageStatus?: 'ready' | 'unavailable' | 'error'
  inputImageMessage?: string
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
  { value: 'gpt-6-astra', label: 'GPT-6 ASTRA' },
  { value: 'gpt-6.2-astra', label: 'GPT-6.2 ASTRA（Lumina 路由）' },
  { value: 'gpt-6.2-sol', label: 'GPT-6.2 SOL（Lumina 路由）' },
  { value: 'gpt-6-sol', label: 'GPT-6 SOL' },
  { value: 'gpt-5.4', label: 'GPT-5.4（Lumina 路由）' },
]

const manualScores = [0, 0.2, 0.4, 0.6, 0.8, 1]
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


function displayedMaterialLevel(evaluation: GalleryEvaluation) {
  return isEffectivelyStylizedMaterial(evaluation.materialEvidence) ? 'stylized_effective' : evaluation.materialEvidence.level
}

const decisionLabels = { PASS: '通过', REVIEW: '人工审核', REJECT: '拒绝', INVALID: '无效' } as const

const animationLabels = { pass: '通过', warning: '有警告', fail: '失败', not_applicable: '不适用' } as const
const integrityGateLabels: Record<string, string> = { mesh: '网格结构', texture: '贴图材质', semantic: '语义结构', multiview: '多视角一致性' }
const integrityStatusLabels = { pass: '通过', review: '需审核', fail: '失败' } as const
const issueCategoryLabels: Record<string, string> = {
  multiview_subject_duplication: '多视图主体重复（设定图布局误生成）',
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
      bones: row.rig?.boneCount ?? 0,
      animations: row.rig?.animationCount ?? 0,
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

function AiEvaluationPanel({ state, decision, textureCount = 0, onSelectEvidence, selectedEvidence }: { state?: AiJudgeState; decision: PostScreeningDecision; textureCount?: number; onSelectEvidence?: SelectModelEvidence; selectedEvidence?: ModelEvidenceView | null }) {
  if (!state?.evaluation) return null
  const evaluation = state.evaluation
  const hasDerivedIntentionalFloating = evaluation.issues.some((issue) => issue.category === 'component_floating' && getFloatingDisposition(issue) === 'intentional')

  return (
    <section className="ai-panel">
      <header>
        <div>
          <span>{evaluation.appealScoreBreakdown ? 'AI观察＋规则计分（含局部核查）' : evaluation.localReview ? 'AI 测评（含局部核查）' : 'AI 原始测评'}</span>
          <h3>{state.model ?? 'AI 评测模型'}</h3>
        </div>
        <div className={`gate-pill ${decision.toLowerCase()}`}>
          原始分类：{decisionLabels[evaluation.eligibilityDecision]} · 原始分 {evaluation.retentionProbability.toFixed(2)}
        </div>
      </header>
      <p className="classification-source-note">{evaluation.appealScoreBreakdown?'AI观察记录与固定公式结果':'原始 AI 记录'}；当前分类为{decisionLabels[decision]}。</p>
      <div className="ai-summary-grid">
        <div><span>保留概率</span><b>{evaluation.retentionProbability.toFixed(2)}</b></div>
        <div><span>{evaluation.appealScoreBreakdown?'视觉质量（基础分）':'视觉质量'}</span><b>{getVisualQualityScore(evaluation).toFixed(2)}</b></div>
        <div><span>展示库吸引力</span><b>{evaluation.appealScore.toFixed(2)}</b></div>
        <div><span>判断置信度</span><b>{evaluation.decisionConfidence.toFixed(2)}</b></div>
        <div><span>模型贴图资源</span><b>{textureCount > 0 ? `${textureCount} 张` : '无'}</b></div>
        <div><span>AI 视觉材质表现</span><b>{materialLevelLabels[displayedMaterialLevel(evaluation)]}</b></div>
        <div><span>动画兼容性</span><b>{animationLabels[evaluation.animationCompatibility]}</b></div>
      </div>
      <div className="ai-copy">
        <b>设计参考与判定依据</b>
        {![galleryRulesVersion, focusedRulesVersion, efficientRulesVersion, assessmentPolicyVersion, '2026-10-21-material-appeal-policy-v4.1', '2026-10-21-observed-policy-v4', '2026-10-19-evidence-policy-v2'].includes(evaluation.rulesVersion ?? '') ? (
          <p>这是历史版本的测评，未按当前“材质自适应渲染 + 关键区域定位 + 高清局部复核”流程重新运行。历史截图和评分保持原样，点击“再次进行 AI 测评”后更新。</p>
        ) : (
          <>
            <p>{evaluation.referenceImage?.reason}</p>
            <p>{evaluation.referenceAssessment?.designIntent}</p>
            {evaluation.referenceAssessment?.preservedDesigns.length ? <p>已保留的设计（不作为缺陷）：{evaluation.referenceAssessment.preservedDesigns.join('；')}</p> : null}
            {evaluation.referenceAssessment?.unresolvedQuestions.length ? <p>仍需确认：{evaluation.referenceAssessment.unresolvedQuestions.join('；')}</p> : null}

          </>
        )}
      </div>
      <div className="material-evidence">
        <header>
          <div><span>材质证据</span><b>{materialLevelLabels[displayedMaterialLevel(evaluation)]}</b></div>
          <p>{displayAiText(evaluation.materialEvidence.rationale)}</p>
        </header>
        {evaluation.autonomousReview ? <small>具体材质问题依据局部观察与证据图判断；本轮不额外估算材质辅助指标。</small> : <><small>以下为辅助证据，不作为新增评分；表面信息或纹理贡献少，不等于模型质量差。</small>
        <div>
          <span>语义区分 <b>{evaluation.materialEvidence.semanticSeparation.toFixed(2)}</b></span>
          <span>表面信息 <b>{evaluation.materialEvidence.surfaceInformation.toFixed(2)}</b></span>
          <span>风格意图 <b>{evaluation.materialEvidence.styleIntent.toFixed(2)}</b></span>
          <span>纹理贡献 <b>{evaluation.materialEvidence.textureContribution.toFixed(2)}</b></span>
        </div></>}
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
        <b>原始 AI 问题判断（不是当前分类）</b>
        <p>{issueText(evaluation.issueTags, evaluation.issueSummary)}</p>
      </div>
      {evaluation.issues.length ? (
        <div className="evidence-issues">
          {evaluation.issues.map((issue, index) => (
            <article key={`${issue.category}-${issue.region}-${index}`}>
              <header>
                <b>{issueCategoryLabels[issue.category] ?? issue.category}</b>
                <span>{issue.region}</span>
                {issue.primaryDimension ? <span>主要维度：{({ contour: '轮廓', shape: '形体', surface: '表面', material: '材质', multiview: '完整度' })[issue.primaryDimension]}</span> : null}
                {issue.semanticDamage ? <strong>语义损伤</strong> : null}
              </header>
              {evaluation.autonomousReview ? <div><span>成品影响 <b>{issue.severity >= .75 ? '严重' : issue.severity >= .45 ? '中等' : '轻微'}</b></span></div> : <div>
                <span>严重度 <b>{issue.severity.toFixed(2)}</b></span>
                <span>影响面积 <b>{issue.affectedArea.toFixed(2)}</b></span>
                <span>可读性损失 <b>{issue.readabilityLoss.toFixed(2)}</b></span>
                <span>多视角持续性 <b>{issue.multiviewPersistence.toFixed(2)}</b></span>
                <span>设计意图歧义 <b>{issue.designIntentAmbiguity.toFixed(2)}</b></span>
                {issue.category === 'component_floating' ? <span>悬浮性质 <b>{displayedFloatingIntent(issue)}</b></span> : null}
                {issue.category === 'component_floating' ? <span>连接预期 <b>{displayedConnectionExpectation(issue)}</b></span> : null}
              </div>}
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
      {evaluation.supplementalEvidence?.length ? <div className="evidence-issues">
        <h4>补充核查图（手动指定区域，不参与自动评分）</h4>
        {evaluation.supplementalEvidence.map((evidence, index) => <article key={`${index}-${evidence.region}`}>
          <b>{evidence.region}</b><p>{evidence.rationale}</p>
          <IssueEvidencePanel issue={evidence} index={index} onSelectEvidence={onSelectEvidence} selectedEvidence={selectedEvidence} />
        </article>)}
      </div> : null}

    </section>
  )
}

function ModelCard({ row, postScreeningDecision, classification, evaluation, aiState, aiAvailable, manualScore, flag, onRunAi, onScore, onFlag, focused, onToggleFocus, onPrevious, onNext, hasPrevious, hasNext, inGalleryShortlist, onToggleGallery }: {
  row: RatingRow
  postScreeningDecision: PostScreeningDecision
  classification?: AsIsClassification | null
  evaluation: GalleryEvaluation
  aiState?: AiJudgeState
  aiAvailable: boolean
  manualScore?: number
  flag: string
  onRunAi: (row: RatingRow) => void
  onScore: (row: RatingRow, value: number) => void
  onFlag: (row: RatingRow, value: string) => void
  focused: boolean
  onToggleFocus: () => void
  onPrevious: () => void
  onNext: () => void
  inGalleryShortlist: boolean
  onToggleGallery: () => void
  hasPrevious: boolean
  hasNext: boolean
}) {
  const renderUrl = calibratedModelUrl(row.modelUrl, row.frontYaw ?? 0)
  const hasAiEvaluation = Boolean(aiState?.evaluation)
  const running = aiState?.status === 'loading'
  const issueCount = hasAiEvaluation ? visibleDefectEvidence(evaluation).length + pendingDefectEvidence(evaluation).length : 0
  const [detailsOpen,setDetailsOpen] = useState(true)
  const [detailTab,setDetailTab] = useState<DetailTab>(hasAiEvaluation ? issueCount ? 'evidence' : 'scores' : 'model')
  const showDetails = (tab:DetailTab) => {
    setDetailTab(tab)
    setDetailsOpen(true)
    if(focused)onToggleFocus()
  }
  const [evidenceSelection, setEvidenceSelection] = useState<{ view: ModelEvidenceView; evaluation: GalleryEvaluation; url: string } | null>(null)
  const selectedEvidence = evidenceSelection?.evaluation === aiState?.evaluation && evidenceSelection?.url === renderUrl ? evidenceSelection.view : null
  const selectEvidence:SelectModelEvidence=view=>{
    if(!aiState?.evaluation)return
    setEvidenceSelection({view,evaluation:aiState.evaluation,url:renderUrl})
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1270px)').matches) setDetailsOpen(false)
  }
  // A fresh local source diagnostic (including read failure) wins over an older saved audit.
  const currentSkinAudit = row.skinWeightAudit ?? evaluation.skinWeightAudit
  const visualReasons = classification?.reasons ?? (hasAiEvaluation ? [postScreeningReason(evaluation,postScreeningDecision,`${row.prompt} ${row.fileName??''}`,(row.textureCount??0)>0,row.materialResources,currentSkinAudit)] : [])
  const skinReason = classification ? skinDowngradeReason(classification.decision, currentSkinAudit) : ''
  const reasons = skinReason ? [skinReason, ...visualReasons] : visualReasons
  const primaryReason = skinReason || conciseDecisionReason(classification,reasons[0] ?? '')
  const resource=classification?.materialResources ?? row.materialResources
  return <article className={`model-workspace ${focused?'is-focused':''}`} data-model-id={row.id} data-classification={hasAiEvaluation ? postScreeningDecision : 'UNTESTED'}>
    <header className="workspace-model-header">
      <div className="workspace-model-identity"><div className="workspace-model-kicker"><span>{row.id}</span><span>{visualLabels[row.visual]}</span><span className={`gate-pill ${hasAiEvaluation?postScreeningDecision.toLowerCase():'untested'}`}>{running&&hasAiEvaluation?'上次结果：':''}{hasAiEvaluation?decisionLabels[postScreeningDecision]:'未测评'}</span></div>
        <h2 title={row.prompt}>{readableModelName(row.prompt)}</h2>
        <span className="last-evaluated">{hasAiEvaluation?`最近测评 ${formatEvaluationTime(aiState?.evaluatedAt)}`:'尚未进行 AI 测评'}</span>
      </div>
      <div className="workspace-result-actions">
        <button type="button" className="gallery-toggle" aria-pressed={inGalleryShortlist} disabled={!inGalleryShortlist && (!hasAiEvaluation || running)} onClick={onToggleGallery}>{inGalleryShortlist ? '移出待选库' : '加入待选库'}</button>
        {hasAiEvaluation?<div className="appeal-metric"><span>{running?'上次展示吸引力':'展示吸引力'}</span><strong>{evaluation.appealScore}</strong></div>:null}
        <div className="workspace-model-navigation"><button type="button" aria-label="上一个模型" disabled={!hasPrevious} onClick={onPrevious}>←</button><button type="button" aria-label="下一个模型" disabled={!hasNext} onClick={onNext}>→</button></div>
        <button className="primary" type="button" disabled={!aiAvailable||running} onClick={()=>onRunAi(row)}>{running?'测评中…':hasAiEvaluation?'重新测评':'开始测评'}</button>
      </div>
    </header>
    {running?<div className="workspace-running" role="status"><span className="activity-dot" />{aiState.progress||'测评中'}{hasAiEvaluation?<small>下方保留上次结果</small>:null}</div>:null}
    {aiState?.status==='error'?<div className="workspace-error" role="alert"><b>本轮测评失败{hasAiEvaluation?'，已保留上次结果':''}</b><p>{aiState.error?.split('\n')[0]?.slice(0,180)||'请稍后重试。'}</p><details><summary>错误详情</summary><pre>{aiState.error}</pre></details></div>:null}
    {hasAiEvaluation?<div className={`workspace-verdict verdict-${postScreeningDecision.toLowerCase()}`}><b>{running?'上次判定':'判定原因'}</b><p>{primaryReason}</p><button type="button" className="verdict-details-link" onClick={()=>showDetails('scores')}>查看判定与评分</button></div>:null}
    <ModelWorkspaceDetails activeTab={detailTab} onSelect={showDetails} open={detailsOpen} onToggle={()=>setDetailsOpen(value=>!value)} focused={focused}
      viewer={<section className="selected-model-viewer" aria-label="主3D工作区">
        <ModelPreview url={renderUrl} label={row.prompt} evidence={selectedEvidence} onClearEvidence={()=>setEvidenceSelection(null)} focused={focused} onToggleFocus={onToggleFocus}/>
      </section>}
      tabs={[
        {key:'evidence',label:'问题证据',count:issueCount,content:hasAiEvaluation
          ? <LocalEvidenceGallery evaluation={evaluation} classification={classification} onSelectEvidence={selectEvidence} selectedEvidence={selectedEvidence}/>
          : <p className="inspector-empty">尚未测评，完成后可在这里查看问题证据。</p>},
        {key:'scores',label:'评分详情',content:hasAiEvaluation ? <div className="inspector-content">
          <div className="inspector-score-summary"><span>展示吸引力</span><strong>{evaluation.appealScore}</strong><span className={`gate-pill ${postScreeningDecision.toLowerCase()}`}>{decisionLabels[postScreeningDecision]}</span></div>
          <div className="secondary-scores"><div><span>保留概率</span><b>{evaluation.retentionProbability}</b></div><div><span>{evaluation.appealScoreBreakdown?'视觉质量（基础分）':'视觉质量'}</span><b>{getVisualQualityScore(evaluation)}</b></div><div><span>判断置信度</span><b>{evaluation.decisionConfidence}</b></div></div>
          <AppealScoreDetails evaluation={evaluation} onSelectEvidence={selectEvidence}/>{!evaluation.appealScoreBreakdown?<><h3>各项评分</h3><DimensionBars evaluation={evaluation}/></>:null}
          <section className="inspector-reasons"><h3>判定依据</h3><ul>{reasons.map((reason,index)=><li key={index}>{reason}</li>)}</ul></section>
          {classification?<ClassificationDetails classification={classification}/>:null}
        </div> : <p className="inspector-empty">尚未测评，评分会在测评完成后显示。</p>},
        {key:'model',label:'模型信息',content:<div className="inspector-content">
          <dl className="workspace-model-facts"><div><dt>文件</dt><dd>{row.fileName??row.modelUrl}</dd></div><div><dt>三角面</dt><dd>{row.triangleCount?.toLocaleString()??classification?.triangleCount?.toLocaleString()??'未记录'}</dd></div><div><dt>网格</dt><dd>{row.meshCount??'未记录'}</dd></div>{resource?<><div><dt>颜色贴图 / 辅助贴图</dt><dd>{resource.colorTextureCount} / {resource.auxiliaryTextureCount}</dd></div><div><dt>显式纯色 / 顶点色表面</dt><dd>{resource.explicitColorSurfaces} / {resource.vertexColorSurfaces}</dd></div></>:<div><dt>纹理资源</dt><dd>{row.textureCount??'未记录'}</dd></div>}<div><dt>文件大小</dt><dd>{formatBytes(row.fileSize)}</dd></div></dl>{classification?.material?<p>{classification.material.reason}</p>:null}
          <SkinWeightDetails rig={row.rig ?? evaluation.rig} audit={currentSkinAudit}/>
          <WorkspaceDisclosure title="输入参考图"><ViewCalibrationPanel row={row}/></WorkspaceDisclosure>
        </div>},
        {key:'more',label:'更多信息',content:<div className="inspector-content">
          {hasAiEvaluation?<>
            <WorkspaceDisclosure title="人工评分与标记"><ManualControls row={row} value={manualScore} flag={flag} onScore={onScore} onFlag={onFlag}/></WorkspaceDisclosure>
            <WorkspaceDisclosure title={evaluation.appealScoreBreakdown?'完整测评报告（含规则计分）':'原始 AI 报告'}><AiEvaluationPanel state={aiState} decision={postScreeningDecision} textureCount={row.textureCount} onSelectEvidence={selectEvidence} selectedEvidence={selectedEvidence}/></WorkspaceDisclosure>
            <WorkspaceDisclosure title="观察与机位记录"><ObservationDetails evaluation={evaluation}/></WorkspaceDisclosure>
            <WorkspaceDisclosure title="原始数据 JSON"><RawEvaluationReport evaluation={evaluation}/></WorkspaceDisclosure>
          </>:<p className="inspector-empty">完成测评后，可在这里查看完整报告和添加人工标记。</p>}
        </div>},
      ]}/>
  </article>
}

function App() {
  const initialCases = useMemo(() => loadCalibrationCases(), [])
  const [rows, setRows] = useState<RatingRow[]>([])
  const [resultsReady,setResultsReady] = useState(false)
  const [manifestState, setManifestState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [aiAgentReady, setAiAgentReady] = useState(Boolean(import.meta.env.DEV))
  const [agentUpgradeRequired, setAgentUpgradeRequired] = useState(false)
  const initialNavigation = useMemo(readWorkspaceNavigation, [])
  const [queue, setQueue] = useState<QueueKey>(initialNavigation.queue)
  const [selectedFile,setSelectedFile] = useState(initialNavigation.file)
  const [modelQuery,setModelQuery] = useState('')
  const [showEmptyUntested,setShowEmptyUntested] = useState(false)
  const [listCollapsed,setListCollapsed] = useState(false)
  const [focused,setFocused] = useState(false)
  const [importOpen,setImportOpen] = useState(false)
  const gallery = useGalleryShortlist()
  const galleryKeys = new Set(gallery.shortlist.candidates.map(item => item.key))
  const toggleGallery = (row: RatingRow) => gallery.update(state => toggleGalleryCandidate(state, {
    key: modelKey(row), modelId: row.id, name: row.prompt, fileName: row.fileName,
    modelUrl: row.modelUrl, addedAt: new Date().toISOString(),
  }))
  const prepareAnimationImport=async(projectId:string)=>{
    const response=await agentFetch('/api/tripo/animations?projectId='+encodeURIComponent(projectId),{cache:'no-store'})
    const payload=await response.json()
    if(!response.ok)throw Error((payload as {error?:string}).error||'动画查询失败，未将未知情况当作无动画。')
    return automaticAnimationImport(payload)
  }
  const [supportOpen,setSupportOpen] = useState(false)
  const [storageOpen,setStorageOpen] = useState(false)
  const [storageChanging,setStorageChanging] = useState(false)
  const storageChangingRef = useRef(false)
  const returnFromStorageRef = useRef(false)
  const updateStorageChanging = (changing:boolean) => { storageChangingRef.current=changing; setStorageChanging(changing) }
  const closeStorage = () => { setStorageOpen(false); if(returnFromStorageRef.current){returnFromStorageRef.current=false;setImportOpen(true)} }

  const returnToImportRef = useRef(false)
  const changeSupportOpen = (open: boolean) => {
    setSupportOpen(open)
    if (!open && returnToImportRef.current) {
      returnToImportRef.current = false
      setImportOpen(true)
    }
  }

  const [confirmation,setConfirmation] = useState<'clear'|'rerun'|null>(null)
  const [operationError,setOperationError] = useState('')
  const initialSelectionRestored=useRef(false)
  const [queuePage, setQueuePage] = useState(1)
  const [aiJudgeModel, setAiJudgeModel] = useState('gpt-6-astra')
  const reviewStrategy = 'efficient' as const
  const [calibrationCases, setCalibrationCases] = useState(initialCases)
  const [manualScores, setManualScores] = useState<Record<string, number>>(() => (
    Object.fromEntries(initialCases.filter((item) => typeof item.manualScore === 'number').map((item) => [item.modelId, item.manualScore ?? 0]))
  ))
  const [flags, setFlags] = useState<Record<string, string>>(() => (
    Object.fromEntries(initialCases.filter((item) => item.issueTag).map((item) => [item.modelId, item.issueTag ?? '']))
  ))
  const [aiJudges, setAiJudges] = useState<Record<string, AiJudgeState>>({})
  const aiJudgesRef = useRef<Record<string, AiJudgeState>>({})
  const manifestIdsRef = useRef(new Map<string | undefined, string>())
  const storeRevisionRef = useRef('')
  const refreshPendingRef = useRef(false)
  const [batchJudge, setBatchJudge] = useState<BatchJudgeState>({ kind: 'pending', running: false, total: 0, completed: 0, failed: 0 })
  const batchRunningRef = useRef(false)
  const [tripoProjects, setTripoProjects] = useState<TripoProject[]>([])
  const [tripoTotal, setTripoTotal] = useState(0)
  const [tripoOffset, setTripoOffset] = useState(0)
  const [tripoState, setTripoState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [tripoMessage, setTripoMessage] = useState('')
  const [tripoInputWarnings, setTripoInputWarnings] = useState<string[]>([])
  const [importingProjectId, setImportingProjectId] = useState('')
  const [tripoProjectIds, setTripoProjectIds] = useState('')
  const parsedTripoProjects = useMemo(() => parseTripoProjectInputs(tripoProjectIds), [tripoProjectIds])
  const tripoImportRunningRef = useRef(false)
  const [tripoBatchImport, setTripoBatchImport] = useState<TripoBatchImportState>({ running: false, total: 0, completed: 0, imported: 0, existing: 0, failures: [] })


  const refreshManifest = () => {
    if (batchRunningRef.current || refreshPendingRef.current || Object.values(aiJudgesRef.current).some(state => state.status === 'loading')) return Promise.resolve()
    refreshPendingRef.current = true
    setManifestState('loading')
    setResultsReady(false)
    return Promise.all([
      agentFetch('/models/manifest.json', { cache: 'no-store', signal: AbortSignal.timeout(180000) }),
      import.meta.env.DEV ? Promise.resolve(null) : readAgentHealth(),
    ]).then(([response, health]) => {
        const compatible = health === null || hasOwnEvaluationProxy(health)
        setAiAgentReady(compatible)
        setAgentUpgradeRequired(!compatible)
        if (!response.ok) throw new Error('manifest unavailable')
        return response.json() as Promise<RatingRow[]>
      }).then((manifestRows) => manifestRows.map((row) => ({ ...row, modelUrl: agentUrl(row.modelUrl), inputImageUrls: row.inputImageUrls?.map((url) => agentUrl(url)), inputImages: row.inputImages?.map((image) => ({ ...image, url: agentUrl(image.url) })) })))
      .then(async (manifestRows) => {
        for (const row of manifestRows) {
          if (row.meshCount !== undefined && !row.requiresRigInspection) {
            // Explicitly static current GLB data invalidates a saved audit from an older rigged file.
            if (row.requiresRigInspection === false) {
              row.skinWeightAudit = summarizeSkinWeights('gltf_accessor', [])
              row.rig = { boneCount: 0, boundJointCount: 0, skinnedMeshCount: 0, animationCount: 0, clips: [] }
            }
            continue
          }
          try { Object.assign(row, await inspectModelResources(row.modelUrl)) }
          catch {
            // Failure to inspect the current file is not evidence of bad skin and must not revive an old verdict.
            row.skinWeightAudit = summarizeSkinWeights('unknown', [], '当前模型文件读取失败，无法检查源蒙皮数据；不沿用旧蒙皮结论。')
          }
        }
        const previousIdsByFile = manifestIdsRef.current
        return agentFetch('/api/evaluations', { cache: 'no-store' })
          .then(async response => {
            if (!response.ok) throw new Error('测评记录读取失败，请重新加载页面；已有结果保持显示。')
            return response.json()
          })
          .then((payload: null | { revision?: string; evaluations?: Record<string, StoredEvaluation> }) => {
            if (!payload?.evaluations) throw new Error('测评结果响应不完整，请重新加载页面。')
            manifestIdsRef.current = new Map(manifestRows.map((row) => [row.fileName, row.id]))
            setRows(manifestRows)
            setManifestState('ready')
            storeRevisionRef.current = payload.revision ?? ''
            const restored = Object.fromEntries(manifestRows.flatMap((row) => {
              const record = row.fileName ? payload.evaluations?.[row.fileName] : undefined
              return record ? [[row.id, { status: 'ready', evaluation: record.evaluation, model: record.judgeModel, evaluatedAt: record.evaluatedAt } satisfies AiJudgeState]] : []
            }))
            setAiJudges((current) => {
              const retained = Object.fromEntries(manifestRows.flatMap((row) => {
                const previousId = previousIdsByFile.get(row.fileName)
                const previous = previousId ? current[previousId] : undefined
                return previous?.status === 'loading' ? [[row.id, previous]] : []
              }))
              return { ...restored, ...retained }
            })
            setResultsReady(true)
          })
      })
      .catch((error) => {
        setResultsReady(true)
        setOperationError(error instanceof Error ? error.message : '模型列表读取失败，请重新加载页面。')
        setAiAgentReady(false)
        setAgentUpgradeRequired(false)
        setManifestState('error')
        throw error
      })
      .finally(() => { refreshPendingRef.current = false })
  }

  useEffect(() => {
    saveCalibrationCases(calibrationCases)
  }, [calibrationCases])

  useEffect(() => {
    aiJudgesRef.current = aiJudges
  }, [aiJudges])

  useEffect(() => {
    refreshManifest().catch(() => { setManifestState('error') })
  }, [])

  useEffect(() => {
    let checking = false
    const synchronize = async () => {
      if (checking || document.visibilityState !== 'visible' || batchRunningRef.current || refreshPendingRef.current || Object.values(aiJudgesRef.current).some(state => state.status === 'loading')) return
      checking = true
      try {
        if (!import.meta.env.DEV) {
          const compatible = hasOwnEvaluationProxy(await readAgentHealth())
          setAiAgentReady(compatible)
          setAgentUpgradeRequired(!compatible)
        }
        const response = await agentFetch('/api/evaluations?revision=1', { cache: 'no-store', signal: AbortSignal.timeout(6000) })
        if (!response.ok) return
        const payload = await response.json() as { revision?: string }
        if (payload.revision && payload.revision !== storeRevisionRef.current) await refreshManifest()
      } catch { setAiAgentReady(false); setAgentUpgradeRequired(false); setManifestState('error') } finally { checking = false }
    }
    const timer = window.setInterval(() => void synchronize(), 15000)
    window.addEventListener('focus', synchronize)
    document.addEventListener('visibilitychange', synchronize)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', synchronize); document.removeEventListener('visibilitychange', synchronize) }
  }, [])

  const loadTripoProjects = (offset = tripoOffset) => {
    setTripoState('loading')
    setTripoMessage('')
    agentFetch(`/api/tripo/projects?offset=${offset}&size=12&type=all`, { cache: 'no-store' })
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

  const importTripoProject = async (project: TripoProject) => {
    if(storageChangingRef.current||tripoImportRunningRef.current||importingProjectId)return
    let releaseStorage:(()=>void)|undefined
    setImportingProjectId(project.project_id)
    setTripoMessage('')
    setTripoInputWarnings([])
    try {
    const animationChoice=await prepareAnimationImport(project.project_id)
    releaseStorage = await holdModelStorage()
    await agentFetch('/api/tripo/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.project_id,
        projectName: project.project_name,
        ...animationChoice,
      }),
    })
      .then(async (response) => {
        const result = await response.json() as TripoImportResponse
        if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to import Tripo model')
        return result
      })
      .then(async (result) => {
        await refreshManifest()
        setQueue('untested');setSelectedFile('');setModelQuery('');setQueuePage(1)
        setTripoMessage(`${result.alreadyImported ? '模型已存在' : '模型已导入'}：${result.fileName}；输入图 ${result.inputImageCount || 0} 张。`)
        if (result.inputImageStatus !== 'ready') setTripoInputWarnings([result.inputImageMessage || '输入图未获取，可重新导入重试。'])
      })
      .catch((error) => {
        setTripoMessage(error instanceof Error ? error.message : 'Unable to import Tripo model')
      })
    } catch(error) { setTripoMessage(error instanceof Error?error.message:'导入准备失败。') }
    finally { releaseStorage?.(); setImportingProjectId('') }
  }

  const importTripoProjectIds = async () => {
    if (tripoImportRunningRef.current || storageChangingRef.current) return
    const { projectIds, invalid } = parseTripoProjectInputs(tripoProjectIds)
    if (invalid.length) {
      setTripoMessage(`有 ${invalid.length} 项无法识别，请按下方提示修正后再加载；本次未提交任何导入请求。`)
      return
    }
    if (!projectIds.length) {
      setTripoMessage('请输入至少一个 Tripo Project ID 或官网模型 URL。')
      return
    }

    tripoImportRunningRef.current = true
    setTripoMessage('')
    setTripoInputWarnings([])
    setTripoBatchImport({ running: true, total: projectIds.length, completed: 0, imported: 0, existing: 0, failures: [] })
    let imported = 0
    let existing = 0
    let inputImageCount = 0
    const imageWarnings: string[] = []
    const failures: Array<{ projectId: string; error: string }> = []

    let releaseStorage:(()=>void)|undefined
    try {
      releaseStorage = await holdModelStorage()
      for (const [index, projectId] of projectIds.entries()) {
        try {
          const animationChoice=await prepareAnimationImport(projectId)
          const response = await agentFetch('/api/tripo/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId, projectName: projectId, ...animationChoice }),
          })
          const result = await response.json() as TripoImportResponse
          if (!response.ok || !result.ok) throw new Error(result.error || 'Unable to import Tripo model')
          if (result.alreadyImported) existing += 1
          else imported += 1
          inputImageCount += result.inputImageCount || 0
          if (result.inputImageStatus !== 'ready') imageWarnings.push(`${projectId}：${result.inputImageMessage || '输入图未获取，可重新导入重试。'}`)
        } catch (error) {
          failures.push({ projectId, error: error instanceof Error ? error.message : 'Unable to import Tripo model' })
        }
        setTripoBatchImport({ running: true, total: projectIds.length, completed: index + 1, imported, existing, failures: [...failures] })
        setTripoInputWarnings([...imageWarnings])
      }
  
      if (imported || existing) await refreshManifest().catch(() => undefined)
      setQueue('untested')
      setSelectedFile('')
      setModelQuery('')
      setQueuePage(1)
      setTripoBatchImport({ running: false, total: projectIds.length, completed: projectIds.length, imported, existing, failures })
      setTripoMessage(`批量导入完成：新增 ${imported}，已存在 ${existing}，模型失败 ${failures.length}；输入图 ${inputImageCount} 张，未获取输入图 ${imageWarnings.length} 项。`)
      if (!failures.length) setTripoProjectIds('')
    } catch(error) {
      setTripoMessage(error instanceof Error?error.message:'导入准备失败。')
    } finally {
      releaseStorage?.()
      tripoImportRunningRef.current = false
      setTripoBatchImport((current) => ({ ...current, running: false }))
    }
  }

  const evaluations = useMemo(() => {
    return Object.fromEntries(rows.map((row) => [row.id, aiJudges[row.id]?.evaluation ?? localEvaluationFor(row)]))
  }, [aiJudges, rows])

  const classifications = useMemo(() => Object.fromEntries(rows.map(row => [row.id, aiJudges[row.id]?.evaluation ? classifyAsIs(evaluations[row.id], row.materialResources) : null])), [aiJudges, evaluations, rows])
  const postScreeningDecisions = useMemo(() => {
    return Object.fromEntries(rows.map((row) => [row.id, applyPostScreening(evaluations[row.id], `${row.prompt} ${row.fileName ?? ''}`, (row.textureCount ?? 0) > 0, row.materialResources, row.skinWeightAudit)])) as Record<string, PostScreeningDecision>
  }, [evaluations, rows])

  const untestedRows = rows.filter((row) => !aiJudges[row.id]?.evaluation)
  const evaluatedRows = rows.filter((row) => Boolean(aiJudges[row.id]?.evaluation))
  const rejectedRows = evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'REJECT')
  const reviewRows = sortByAppealDescending(evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'REVIEW'), row => evaluations[row.id]?.appealScore)
  const passedRows = evaluatedRows.filter((row) => postScreeningDecisions[row.id] === 'PASS')
  const queueRows: Record<QueueKey, RatingRow[]> = { untested: untestedRows, rejected: rejectedRows, review: reviewRows, passed: passedRows }
  const defaultQueue: QueueKey = reviewRows.length ? 'review' : passedRows.length ? 'passed' : rejectedRows.length ? 'rejected' : 'untested'
  const activeQueue: QueueKey = !(queue in queueRows) || (queue === 'untested' && !untestedRows.length && !showEmptyUntested) ? defaultQueue : queue
  const visibleRows = queueRows[activeQueue].filter(row => matchesModelQuery(row, modelQuery))
  const navigation = resolveWorkspaceSelection(visibleRows,selectedFile,queuePage,modelsPerPage)
  const totalQueuePages = navigation.pages
  const visiblePage = navigation.visiblePage
  const pagedRows = navigation.pageRows
  const selectedRow = navigation.selected
  const galleryCandidates: GalleryCandidateView[] = gallery.shortlist.candidates.map(candidate => {
    const row = rows.find(item => modelKey(item) === candidate.key)
    return { candidate, running: Boolean(row && aiJudges[row.id]?.status === 'loading'), frontYaw: row?.frontYaw,
      model: row ? { ...candidate, modelId: row.id, name: row.prompt, modelUrl: row.modelUrl, fileName: row.fileName,
        fileSize: row.fileSize, updatedAt: row.updatedAt, evaluationAt: aiJudges[row.id]?.evaluatedAt ?? '',
        decision: aiJudges[row.id]?.evaluation ? postScreeningDecisions[row.id] : 'UNTESTED' } : undefined }
  })

  useEffect(() => {
    if (manifestState !== 'ready' || !resultsReady || initialSelectionRestored.current) return
    initialSelectionRestored.current=true
    const restored=rows.find(row=>modelKey(row)===initialNavigation.file)
    if(restored){setQueue(aiJudges[restored.id]?.evaluation ? queueForDecision(postScreeningDecisions[restored.id]) : 'untested');setSelectedFile(modelKey(restored))}
  },[manifestState,resultsReady,aiJudges,rows,postScreeningDecisions,initialNavigation.file])

  useEffect(() => {
    if(!resultsReady || (initialNavigation.file && !initialSelectionRestored.current))return
    const prior=rows.find(row=>modelKey(row)===selectedFile)
    const priorQueue=prior ? aiJudges[prior.id]?.evaluation?queueForDecision(postScreeningDecisions[prior.id]):'untested' : undefined
    if(prior&&matchesModelQuery(prior,modelQuery)&&priorQueue!==activeQueue){setQueue(priorQueue!);return}
    if(!selectedRow)return
    if(selectedFile!==modelKey(selectedRow))setSelectedFile(modelKey(selectedRow))
    rememberWorkspaceNavigation(modelKey(selectedRow),activeQueue)
  },[selectedRow,selectedFile,activeQueue,initialNavigation.file,resultsReady,rows,modelQuery,aiJudges,postScreeningDecisions])
  useEffect(() => { if(queuePage!==visiblePage)setQueuePage(visiblePage) },[queuePage,visiblePage])
  useEffect(() => {
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&focused&&!document.querySelector('dialog[open]'))setFocused(false)}
    document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape)
  },[focused])
  const selectRow=(row:RatingRow)=>{cancelPendingPreviewRenders();setSelectedFile(modelKey(row));setQueuePage(Math.max(1,Math.floor(visibleRows.indexOf(row)/modelsPerPage)+1))}
  const changeQueue=(nextQueue:QueueKey)=>{
    cancelPendingPreviewRenders();setQueue(nextQueue);setQueuePage(1)
    const next=queueRows[nextQueue].find(row=>matchesModelQuery(row,modelQuery));setSelectedFile(next?modelKey(next):'')
  }
  const changeQueuePage=(nextPage:number)=>{
    const page=Math.max(1,Math.min(totalQueuePages,nextPage));setQueuePage(page)
    const next=visibleRows[(page-1)*modelsPerPage];if(next)selectRow(next)
  }
  const moveSelection=(offset:number)=>{const index=selectedRow?visibleRows.indexOf(selectedRow):-1;const next=visibleRows[index+offset];if(next)selectRow(next)}
  const searchModels=(value:string)=>{setModelQuery(value);setQueuePage(1);const next=queueRows[activeQueue].find(row=>matchesModelQuery(row,value));setSelectedFile(next?modelKey(next):'')}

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

  const updateAiJudge = (id: string, next: AiJudgeState) => {
    aiJudgesRef.current = { ...aiJudgesRef.current, [id]: next }
    setAiJudges((current) => ({ ...current, [id]: next }))
  }

  const handleRunAi = async (row: RatingRow, trigger: 'single' | 'batch_pending' | 'batch_rerun' = 'single') => {
    if (!aiAgentReady || storageChangingRef.current || (trigger === 'single' && batchRunningRef.current)) return false
    if (aiJudgesRef.current[row.id]?.status === 'loading') return false
    const previousState = aiJudgesRef.current[row.id]
    if (trigger === 'batch_pending' && previousState?.evaluation) return true
    const forceRefresh = Boolean(previousState?.evaluation)
    let timing: ReturnType<typeof startLocalTiming> | undefined
    let execution: Awaited<ReturnType<typeof acquireEvaluationWorker>> | undefined
    updateAiJudge(row.id, {
      status: 'loading',
      evaluation: previousState?.evaluation,
      model: previousState?.model,
      evaluatedAt: previousState?.evaluatedAt,
      progress: '排队等待独立执行器',
    })

    let releaseStorage: (() => void) | undefined
    try {
      execution = await acquireEvaluationWorker()
    // The virtual adapter is replaced with a no-op in all production/installer builds.
      timing = import.meta.env.DEV ? startLocalTiming({
      modelId:row.id, modelName:row.prompt, fileName:row.fileName ?? row.modelUrl,
      assetRevision:`${row.updatedAt ?? 'unknown'}:${row.fileSize ?? 'unknown'}:yaw=${row.frontYaw ?? 0}`,
      judgeModel:aiJudgeModel, reasoning:aiJudgeModel.startsWith('gpt-6') ? 'high' : 'API 默认',
      rulesVersion:assessmentPolicyVersion, trigger, rerun:forceRefresh,
    }) : undefined
      timing?.progress('准备模型存储会话')
      updateAiJudge(row.id, { ...aiJudgesRef.current[row.id], status: 'loading', progress: '准备模型存储会话' })
      releaseStorage = await holdModelStorage()
      const currentEvaluation = evaluations[row.id] ?? localEvaluationFor(row)
      const issueTag = flags[row.id] || currentEvaluation.issueTags[0]
      const calibrationContext = selectCalibrationCases(calibrationCases, {
        modelId: row.id,
        prompt: row.prompt,
        visual: row.visual,
        fileName: row.fileName,
        issueTag,
      })
      const result = await execution.run({
        id: row.id,
        prompt: row.prompt,
        visual: row.visual,
        modelUrl: calibratedModelUrl(row.modelUrl, row.frontYaw ?? 0),
        judgeModel: aiJudgeModel,
        reviewStrategy,
        fileName: row.fileName,
        textureCount: row.textureCount,
        materialResources: row.materialResources,
        materialCount: row.materialCount,
        uvMeshCount: row.uvMeshCount,
        meshCount: row.meshCount,
        triangleCount: row.triangleCount,
        assetVersion:`${row.updatedAt ?? ""}:${row.fileSize ?? ""}`,
        frontYaw: row.frontYaw ?? 0,
        forceRefresh: forceRefresh || row.frontYaw !== undefined,
        calibrationCases: calibrationContext,
        onProgress: (progress) => {
          timing?.progress(progress)
          const current = aiJudgesRef.current[row.id]
          if (current?.status === 'loading') updateAiJudge(row.id, { ...current, progress })
        },
      })
      timing?.progress('保存测评结果')
      updateAiJudge(row.id, { ...aiJudgesRef.current[row.id], status: 'loading', progress: '保存测评结果' })
      const evaluatedAt = new Date().toISOString()
      const persistenceResponse = await agentFetch('/api/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: row.id,
          prompt: row.prompt,
          visual: row.visual,
          modelUrl: row.modelUrl,
          fileName: row.fileName ?? row.modelUrl,
          judgeModel: result.model,
          evaluatedAt,
          evaluation: result.evaluation,
        } satisfies StoredEvaluation),
      })
      if (!persistenceResponse.ok) throw new Error('AI result completed but could not be saved to disk')
      const persisted = await persistenceResponse.json() as { ok?: boolean; error?: string }
      if (persisted.ok !== true) throw new Error(persisted.error || 'AI result completed but could not be saved to disk')
      // Stay in loading state through persistence so a batch cannot finish or start again too early.
      // The successful run has just re-read source weights. Do not let the older manifest scan override them.
      if (result.evaluation.skinWeightAudit || result.evaluation.rig) setRows(current => current.map(item =>
        modelKey(item) === modelKey(row) ? {
          ...item,
          ...(result.evaluation.skinWeightAudit ? { skinWeightAudit: result.evaluation.skinWeightAudit } : {}),
          ...(result.evaluation.rig ? { rig: result.evaluation.rig } : {}),
        } : item))
      updateAiJudge(row.id, { status: 'ready', evaluation: result.evaluation, model: result.model, evaluatedAt })
      timing?.finish('success', { actualModel:result.model })
      return true
    } catch (error) {
      timing?.finish('failed', { note:'测评或结果保存失败；不计入成功用时对比。' })
      await agentFetch('/api/evaluation-failures',{method:'POST',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json'},body:JSON.stringify({modelId:row.id,fileName:row.fileName,stage:aiJudgesRef.current[row.id]?.progress||'unknown',message:error instanceof Error?error.message:'测评失败',at:new Date().toISOString()})}).catch(()=>undefined)
      updateAiJudge(row.id, {
        status: 'error',
        evaluation: previousState?.evaluation,
        model: previousState?.model,
        evaluatedAt: previousState?.evaluatedAt,
        error: error instanceof Error ? error.message : 'AI Judge failed',
      })
      return false
    } finally { releaseStorage?.(); execution?.release() }
  }

  const handleRunAllAi = async () => {
    if (!aiAgentReady || !resultsReady || manifestState !== 'ready' || storageChangingRef.current || batchRunningRef.current || refreshPendingRef.current) return
    const pendingRows = rows.filter((row) => {
      const state = aiJudgesRef.current[row.id]
      return !state?.evaluation && state?.status !== 'loading'
    })
    if (!pendingRows.length) return

    // A ref closes the double-click window before React commits the disabled buttons.
    batchRunningRef.current = true
    setOperationError('')
    setQueue('untested')
    setSelectedFile('')
    setModelQuery('')
    setQueuePage(1)
    cancelPendingPreviewRenders()
    setBatchJudge({ kind: 'pending', running: true, total: pendingRows.length, completed: 0, failed: 0 })
    try {
      await runConcurrentEvaluations(pendingRows, row => handleRunAi(row, 'batch_pending'), (progress) => {
        setBatchJudge({ kind: 'pending', running: true, ...progress })
      })
    } finally {
      batchRunningRef.current = false
      setBatchJudge((current) => ({ ...current, running: false }))
    }
  }

  const handleReRunAllAi = async () => {
    if (!aiAgentReady || storageChangingRef.current || batchRunningRef.current || refreshPendingRef.current) return
    const pendingRows = evaluatedRows.filter((row) => aiJudgesRef.current[row.id]?.status !== 'loading')
    if (!pendingRows.length) return
    const initialEvaluations = new Map(pendingRows.map((row) => [row.id, aiJudgesRef.current[row.id]?.evaluation]))

    // Retain the existing sequential re-evaluation behavior; this change targets pending models only.
    batchRunningRef.current = true
    setBatchJudge({ kind: 'rerun', running: true, total: pendingRows.length, completed: 0, failed: 0 })
    let failed = 0
    try {
      for (const [index, row] of pendingRows.entries()) {
        const currentState = aiJudgesRef.current[row.id]
        const wasUpdatedManually = currentState?.evaluation !== initialEvaluations.get(row.id)
        if (currentState?.status !== 'loading' && !wasUpdatedManually) {
          const succeeded = await handleRunAi(row, 'batch_rerun')
          if (!succeeded) failed += 1
        }
        setBatchJudge({ kind: 'rerun', running: true, total: pendingRows.length, completed: index + 1, failed })
      }
    } finally {
      batchRunningRef.current = false
      setBatchJudge((current) => ({ ...current, running: false }))
    }
  }

  const handleClearEvaluations = async () => {
    if (batchRunningRef.current || Object.values(aiJudgesRef.current).some(state => state.status === 'loading')) return
    const response = await agentFetch('/api/evaluations', { method: 'DELETE' })
    if (!response.ok) throw new Error('Unable to clear evaluation records')
    setAiJudges({})
    aiJudgesRef.current = {}
    setCalibrationCases([])
    setManualScores({})
    setFlags({})
    setQueue('untested')
    setQueuePage(1)
    setBatchJudge({ kind: 'pending', running: false, total: 0, completed: 0, failed: 0 })
  }

  const loadingCount = Object.values(aiJudges).filter((state) => state.status === 'loading').length

  const selectedIndex = selectedRow ? visibleRows.indexOf(selectedRow) : -1
  const busy = batchJudge.running || loadingCount > 0 || storageChanging
  const connectionLabel = manifestState === 'loading' ? '连接中' : manifestState === 'error' ? '未连接' : agentUpgradeRequired ? '需要升级' : '已连接'
  const confirmAction=async()=>{
    const action=confirmation;setConfirmation(null);setOperationError('')
    try{if(action==='clear')await handleClearEvaluations();else if(action==='rerun')await handleReRunAllAi()}
    catch(error){setOperationError(error instanceof Error?error.message:'操作失败，请重试。')}
  }
  return (
    <main className={`app-shell workspace-app${focused?' focus-view':''}`}>
      <header className="workspace-topbar">
        <div className="workspace-brand"><span aria-hidden="true" className="brand-mark">G</span><div><h1>3D模型测评工具</h1><button className={`connection-status ${aiAgentReady?'ready':'attention'}`} type="button" onClick={()=>setSupportOpen(true)}><i aria-hidden="true"/>{connectionLabel}</button></div></div>
        <div className="workspace-header-actions">
          <ComponentDownload open={supportOpen} onOpenChange={changeSupportOpen} connectionLabel={connectionLabel} onReconnect={()=>void refreshManifest().catch(()=>undefined)} reconnectDisabled={busy||manifestState==='loading'}/>
        <div className="workspace-primary-actions">
          <button type="button" onClick={()=>setStorageOpen(true)} disabled={busy||tripoBatchImport.running||Boolean(importingProjectId)}>存储设置</button>
          <button type="button" disabled={storageChanging} onClick={()=>setImportOpen(true)}>导入模型</button>
          <label className="judge-model-select"><span>AI 模型</span><select aria-label="AI 测评模型" value={aiJudgeModel} onChange={event=>setAiJudgeModel(event.target.value)}>{aiJudgeModels.map(model=><option value={model.value} key={model.value}>{model.label}</option>)}</select></label>
          <button className="primary" type="button" title={`一次提交全部未测评模型；后台${evaluationParallelism}个独立执行器自动补位，已成功及正在测评的模型自动跳过`} disabled={!aiAgentReady||!resultsReady||manifestState!=='ready'||busy||!untestedRows.length} onClick={handleRunAllAi}>{batchJudge.running&&batchJudge.kind==='pending'?'测评中…':`测评未测模型 (${untestedRows.length})`}</button>
          <WorkspaceMenu><button type="button" disabled={!aiAgentReady||busy||!evaluatedRows.length} onClick={()=>setConfirmation('rerun')}>重新测评全部已测模型</button><hr/><button type="button" className="danger-action" disabled={busy||!evaluatedRows.length} onClick={()=>setConfirmation('clear')}>清空测评记录</button></WorkspaceMenu>
        </div>
        </div>
      </header>
      {manifestState==='error'||agentUpgradeRequired?<div className="workspace-connection-alert" role="alert"><span>{manifestState==='error'?'未连接本地组件。':'请升级本地组件至 1.6.0，以支持当前 v6 证据计分、描边观察及模型导入。'}已有结果不会被删除。</span><button type="button" onClick={()=>setSupportOpen(true)}>处理连接</button></div>:null}
      {batchJudge.total>0?<div className="workspace-batch-status" role="status"><span>{batchJudge.running?'批量测评中':'本批已结束'} · {batchJudge.completed}/{batchJudge.total}</span>{batchJudge.running?<span>执行中 {loadingCount} · 等待 {Math.max(0,batchJudge.total-batchJudge.completed-loadingCount)} · 后台最多{evaluationParallelism}个独立执行器</span>:null}<span>{batchJudge.failed?`失败 ${batchJudge.failed}`:'无失败任务'}</span></div>:loadingCount>0?<div className="workspace-batch-status" role="status">{loadingCount} 个模型测评中</div>:null}
      {operationError?<div className="workspace-connection-alert" role="alert">{operationError}<button type="button" onClick={()=>setOperationError('')}>关闭</button></div>:null}
      <section className={`workspace-shell${listCollapsed||focused?' list-collapsed':''}`} aria-label="模型审核工作区">
        <aside className="workspace-sidebar" aria-label="模型列表" hidden={listCollapsed||focused}>
          <header><h2>模型 <span>{rows.length}</span></h2><button className="icon-action" type="button" aria-label="收起模型列表" onClick={()=>setListCollapsed(true)}>‹</button></header>
          <div className="workspace-search"><input type="search" aria-label="搜索模型编号或名称" placeholder="搜索编号、名称或文件" value={modelQuery} onChange={event=>searchModels(event.target.value)}/>{modelQuery?<button type="button" aria-label="清空模型搜索" onClick={()=>searchModels('')}>×</button>:null}</div>
          <div className="workspace-filters" aria-label="按测评结果筛选">
            {!untestedRows.length ? <button type="button" className="workspace-filter-reveal" aria-label={showEmptyUntested?'收起未测评分类':'展开未测评分类'} title={showEmptyUntested?'收起未测评分类':'显示未测评分类（0）'} aria-expanded={showEmptyUntested} onClick={()=>{if(showEmptyUntested&&activeQueue==='untested')changeQueue(defaultQueue);setShowEmptyUntested(value=>!value)}}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={showEmptyUntested?'M10 4 6 8l4 4':'m6 4 4 4-4 4'}/></svg>
            </button> : null}
            {untestedRows.length>0||showEmptyUntested?<button type="button" aria-pressed={activeQueue==='untested'} onClick={()=>changeQueue('untested')}>未测评 <b>{untestedRows.length}</b></button>:null}{([['rejected','拒绝',rejectedRows.length],['review','人工审核',reviewRows.length],['passed','通过',passedRows.length]] as const).map(([key,label,count])=><button type="button" aria-pressed={activeQueue===key} className={key} key={key} onClick={()=>changeQueue(key)}>{label} <b>{count}</b></button>)}</div>
          <nav className="workspace-model-list" aria-label="模型选择">
            {pagedRows.map(row => {
              const state = aiJudges[row.id]
              const decision = state?.evaluation ? postScreeningDecisions[row.id] : 'UNTESTED'
              const selected = Boolean(selectedRow && modelKey(selectedRow) === modelKey(row))
              const thumbnail = modelThumbnailIdentity(row)
              return <div className="workspace-model-list-item" key={modelKey(row)}><button type="button" className={`workspace-model-row${selected ? ' selected' : ''}`} aria-current={selected ? 'true' : undefined} data-list-model-id={row.id} onClick={() => selectRow(row)}>
                <ModelThumbnail cacheKey={thumbnail.key} url={thumbnail.url} paused={busy || focused || listCollapsed || !resultsReady}/>
                <div className="model-row-copy">
                  <div className="model-row-top"><span>{row.id}</span><span className={`row-decision ${decision.toLowerCase()}`}>{decision === 'UNTESTED' ? '未测评' : decisionLabels[decision]}</span></div>
                  <strong title={row.prompt}>{readableModelName(row.prompt)}</strong>
                  <div className="model-row-bottom"><span>{state?.status === 'loading' ? '测评中…' : state?.status === 'error' ? '本轮失败' : visualLabels[row.visual]}</span><span>{state?.evaluation ? `吸引力 ${state.evaluation.appealScore}` : '—'}</span></div>
                </div>
              </button>
              <button type="button" className="gallery-toggle gallery-row-toggle" aria-pressed={galleryKeys.has(modelKey(row))} disabled={!galleryKeys.has(modelKey(row)) && (!state?.evaluation || state.status === 'loading')} onClick={()=>toggleGallery(row)} aria-label={(galleryKeys.has(modelKey(row)) ? '移出待选库 ' : '加入待选库 ') + row.id}>{galleryKeys.has(modelKey(row)) ? '已入库 · 移出' : '+ 加入待选库'}</button>
              </div>
            })}
            {!pagedRows.length?<div className="workspace-list-empty">{manifestState==='loading'?'正在读取模型…':modelQuery?'没有匹配的模型。':rows.length?'此分类暂无模型。':'还没有导入模型。'}{modelQuery?<button type="button" onClick={()=>searchModels('')}>清空搜索</button>:null}</div>:null}
          </nav>
          <footer className="workspace-list-footer"><span>{visibleRows.length} 个{modelQuery?'匹配结果':''}</span><div><button type="button" aria-label="上一页模型" disabled={visiblePage===1} onClick={()=>changeQueuePage(visiblePage-1)}>‹</button><span>{visiblePage}/{totalQueuePages}</span><button type="button" aria-label="下一页模型" disabled={visiblePage===totalQueuePages} onClick={()=>changeQueuePage(visiblePage+1)}>›</button></div></footer>
        </aside>
        <section className="workspace-selected" aria-label="当前模型">
          {listCollapsed&&!focused?<button className="show-model-list" type="button" onClick={()=>setListCollapsed(false)}>展开模型列表</button>:null}
          {!resultsReady&&manifestState!=='error'?<div className="workspace-empty" role="status"><h2>正在读取模型与结果…</h2></div>:selectedRow?<ModelCard key={modelKey(selectedRow)} inGalleryShortlist={galleryKeys.has(modelKey(selectedRow))} onToggleGallery={()=>toggleGallery(selectedRow)} row={selectedRow} postScreeningDecision={postScreeningDecisions[selectedRow.id]} classification={classifications[selectedRow.id]} evaluation={evaluations[selectedRow.id]} aiState={aiJudges[selectedRow.id]} aiAvailable={aiAgentReady && !batchJudge.running} manualScore={manualScores[selectedRow.id]} flag={flags[selectedRow.id]??''} onRunAi={handleRunAi} onScore={handleScore} onFlag={handleFlag} focused={focused} onToggleFocus={()=>setFocused(v=>!v)} onPrevious={()=>moveSelection(-1)} onNext={()=>moveSelection(1)} hasPrevious={selectedIndex>0} hasNext={selectedIndex>=0&&selectedIndex<visibleRows.length-1}/>:<div className="workspace-empty"><div aria-hidden="true">◇</div><h2>{rows.length?'选择其他分类或模型':'导入模型，开始查看'}</h2><p>{rows.length?'选择模型后，即可在这里查看3D与测评结果。':'支持批量粘贴模型 ID 或 Tripo 链接。'}</p><button className="primary" type="button" onClick={()=>setImportOpen(true)}>导入模型</button></div>}
        </section>
      <GalleryShortlistPanel selectedKey={selectedRow ? modelKey(selectedRow) : undefined} shortlist={gallery.shortlist} candidates={galleryCandidates} ready={resultsReady && manifestState==='ready'} busy={busy} error={gallery.error}
        onRemove={candidate=>gallery.update(state=>toggleGalleryCandidate(state,candidate))}
        onConfirm={signature=>gallery.update(state=>({...state,confirmedSignature:signature,confirmedAt:new Date().toISOString()}))}
        onView={key=>{const row=rows.find(item=>modelKey(item)===key);if(!row)return;cancelPendingPreviewRenders();setModelQuery('');setQueue(aiJudges[row.id]?.evaluation?queueForDecision(postScreeningDecisions[row.id]):'untested');setSelectedFile(key);setQueuePage(1)}}/>
      </section>
      <ModelStorageSettings open={storageOpen} onClose={closeStorage} taskBusy={batchJudge.running||loadingCount>0||tripoBatchImport.running||Boolean(importingProjectId)} onChanging={updateStorageChanging} onChanged={async()=>{cancelPendingPreviewRenders();await refreshManifest()}}/>
      <WorkspaceDialog open={importOpen} title="导入模型" wide onClose={()=>setImportOpen(false)}>
      <section className="tripo-pool" aria-label="Tripo 样例模型池">
        <p className="tripo-message">自动发现并导入项目的全部已有动画，无需选择。不会生成新动画或自动启动 AI 测评；动画不可用或骨骼不匹配时会明确报错。</p>
        <header>
          <div>
            <span>导入模型</span>
            <b>{tripoState === 'ready' ? `${tripoTotal.toLocaleString()} 个账户项目` : '粘贴链接或从账户选择'}</b>
          </div>
          <div className="tripo-actions">
            {tripoState === 'ready' ? <>
              <button type="button" title="上一页" disabled={tripoOffset === 0} onClick={() => loadTripoProjects(Math.max(0, tripoOffset - 12))}>上一页</button>
              <span>{tripoOffset + 1}-{Math.min(tripoOffset + tripoProjects.length, tripoTotal)}</span>
              <button type="button" title="下一页" disabled={tripoOffset + tripoProjects.length >= tripoTotal} onClick={() => loadTripoProjects(tripoOffset + 12)}>下一页</button>
            </> : null}
            <button className="primary" type="button" disabled={tripoState === 'loading'} onClick={() => loadTripoProjects(0)}>
              {tripoState === 'loading' ? '加载中...' : tripoState === 'ready' ? '刷新' : '加载我的 Tripo 项目'}
            </button>
          </div>
        </header>
        <aside className="import-cli-notice" aria-label="导入前准备">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></svg>
          <div><strong>首次使用，请先下载 Tripo CLI</strong><p>安装本地组件并登录你的 Tripo 账号后，即可导入模型。已安装并登录可直接使用，无需重复下载。</p></div>
          <button type="button" aria-haspopup="dialog" onClick={() => { returnToImportRef.current = true; setImportOpen(false); setSupportOpen(true) }}>下载 CLI 与安装说明</button>
        </aside>
        <ModelStorageImportLocation onOpen={()=>{returnFromStorageRef.current=true;setImportOpen(false);setStorageOpen(true)}}/>
        <div className="tripo-id-import">
          <label htmlFor="tripo-project-ids">
            <span>模型 ID 或链接</span>
            <textarea
              id="tripo-project-ids"
              value={tripoProjectIds}
              disabled={tripoBatchImport.running}
              placeholder={'粘贴模型 ID 或 Tripo 链接，每行一个；支持直接粘贴表格'}
              aria-describedby="tripo-input-summary"
              aria-invalid={parsedTripoProjects.invalid.length > 0}
              onChange={(event) => setTripoProjectIds(event.target.value)}
            />
            <small id="tripo-input-summary" className={parsedTripoProjects.invalid.length ? 'tripo-input-summary invalid' : 'tripo-input-summary'} role="status" aria-live="polite">
              {tripoProjectIds.trim()
                ? `已识别 ${parsedTripoProjects.projectIds.length} 个不同模型${parsedTripoProjects.duplicateCount ? `，已去重 ${parsedTripoProjects.duplicateCount} 项` : ''}${parsedTripoProjects.invalid.length ? `；${parsedTripoProjects.invalid.length} 项无效，请先修正` : ''}`
                : '支持批量粘贴 ID 或链接，自动去重。'}
            </small>
          </label>
          <div className="tripo-id-actions">
            <button type="button" disabled={tripoBatchImport.running || !parsedTripoProjects.projectIds.length || parsedTripoProjects.invalid.length > 0} onClick={importTripoProjectIds}>
              {tripoBatchImport.running ? `加载中 ${tripoBatchImport.completed}/${tripoBatchImport.total}` : '批量加载模型'}
            </button>
            
          </div>
        </div>
        {parsedTripoProjects.invalid.length ? <details className="tripo-import-failures tripo-input-errors" open>
          <summary>输入格式问题（{parsedTripoProjects.invalid.length}）</summary>
          <ul>{parsedTripoProjects.invalid.map((item, index) => <li key={index}><b>{item.input}</b><span>{item.reason}</span></li>)}</ul>
        </details> : null}
        {tripoBatchImport.failures.length ? <details className="tripo-import-failures">
          <summary>查看失败项目（{tripoBatchImport.failures.length}）</summary>
          <ul>{tripoBatchImport.failures.map((failure) => <li key={failure.projectId}><b>{failure.projectId}</b><span>{failure.error}</span></li>)}</ul>
        </details> : null}
        {tripoMessage ? <p className={tripoState === 'error' ? 'tripo-message error' : 'tripo-message'}>{tripoMessage}</p> : null}
        {tripoInputWarnings.length ? <details className="tripo-import-failures">
          <summary>输入图获取说明（{tripoInputWarnings.length}）</summary>
          <ul>{tripoInputWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </details> : null}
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

      </WorkspaceDialog>
      <WorkspaceDialog open={confirmation!==null} title={confirmation==='clear'?'清空测评记录':'重新测评全部已测模型'} onClose={()=>setConfirmation(null)}>
        <p>{confirmation==='clear'?'将清空当前全部测评记录与人工校准记录，模型文件保留。确认继续吗？':`将对全部 ${evaluatedRows.length} 个已测模型重新发起测评，可能产生 API 费用。当前搜索和分类筛选不会限制此操作范围。`}</p>
        <div className="dialog-actions"><button type="button" onClick={()=>setConfirmation(null)}>取消</button><button type="button" className={confirmation==='clear'?'danger-action':'primary'} disabled={busy} onClick={()=>void confirmAction()}>{confirmation==='clear'?'确认清空':'确认重新测评'}</button></div>
      </WorkspaceDialog>
    </main>
  )
}

export default App

