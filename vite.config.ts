import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { tripoSyncPlugin } from './tripoSyncPlugin.ts'
import { evaluationStorePlugin, getStoredEvaluation, saveStoredEvaluation } from './evaluationStorePlugin.ts'

const modelExtensions = new Set(['.glb', '.gltf', '.fbx', '.obj'])

const galleryIssueCategories = [
  'component_missing', 'component_disconnected', 'component_floating', 'component_intersection',
  'shape_deformation', 'proportion_failure', 'surface_breakage', 'surface_faceting', 'normal_shading_failure',
  'texture_missing', 'texture_projection_damage', 'texture_misalignment', 'texture_stretch', 'texture_blur',
  'texture_seam', 'texture_placeholder', 'material_discontinuity', 'view_inconsistency', 'backside_incomplete',
  'component_visibility_instability', 'detail_coverage_imbalance', 'feature_unreadable', 'feature_malformed',
  'identity_loss', 'design_intent_uncertain',
] as const
type GalleryIssueCategory = typeof galleryIssueCategories[number]

type GalleryIssueEvidence = {
  category: GalleryIssueCategory
  region: string
  severity: number
  affectedArea: number
  readabilityLoss: number
  multiviewPersistence: number
  semanticDamage: boolean
  designIntentAmbiguity: number
  floatingIntent?: 'intentional_design' | 'detached_defect' | 'uncertain'
  expectedConnection?: 'should_connect' | 'should_float' | 'unknown'
  evidenceViews: string[]
  rationale: string
}

type MaterialInformationLevel = 'rich_effective' | 'stylized_effective' | 'stylized_limited' | 'weak_monochrome' | 'missing_or_damaged'
type GalleryShowcaseProfile = 'standard_3d' | 'relief_or_front_facing' | 'uncertain'
type MaterialEvidence = { level: MaterialInformationLevel; semanticSeparation: number; surfaceInformation: number; styleIntent: number; textureContribution: number; rationale: string }
type TextureEffectivenessEvidence = { applicable: boolean; alignmentAccuracy: number; keyRegionClarity: number; detailSpecificity: number; ambiguousDetailCoverage: number; structureCorrespondence: number; semanticDamage: boolean; keyRegions: string[]; rationale: string }

type IntegrityStatus = 'pass' | 'review' | 'fail'
type IntegrityGateKey = 'mesh' | 'texture' | 'semantic' | 'multiview'
type IntegrityGateResult = { status: IntegrityStatus; confidence: number; reasons: string[] }
type IntegrityGateResults = Record<IntegrityGateKey, IntegrityGateResult>

function issueImpact(issue: GalleryIssueEvidence) {
  return issue.severity * (issue.affectedArea * 0.45 + issue.multiviewPersistence * 0.35 + issue.readabilityLoss * 0.2)
}

function makeGate(status: IntegrityStatus, confidence: number, reasons: string[]): IntegrityGateResult {
  return { status, confidence: Math.max(0, Math.min(1, confidence)), reasons }
}

function evaluateIntegrityGates(input: { meshOk: boolean; textured: boolean; materialEvidence: MaterialEvidence; issueTags: string[]; issues: GalleryIssueEvidence[]; decisionConfidence: number }): IntegrityGateResults {
  const { issues, issueTags } = input
  if (!input.meshOk || issueTags.includes('no_mesh') || issueTags.includes('render_failure_reject')) {
    const invalid = makeGate('fail', 1, ['无可渲染 Mesh 或标准化渲染失败'])
    return { mesh: invalid, texture: makeGate('review', 0, ['无法检查贴图']), semantic: makeGate('review', 0, ['无法检查语义结构']), multiview: makeGate('review', 0, ['无法检查多视角']) }
  }
  const structuralCategories = new Set<GalleryIssueCategory>(['component_missing', 'component_disconnected', 'component_floating', 'component_intersection', 'shape_deformation', 'proportion_failure', 'surface_breakage', 'surface_faceting', 'normal_shading_failure'])
  const textureCategories = new Set<GalleryIssueCategory>(['texture_missing', 'texture_projection_damage', 'texture_misalignment', 'texture_stretch', 'texture_blur', 'texture_seam', 'texture_placeholder', 'material_discontinuity'])
  const multiviewCategories = new Set<GalleryIssueCategory>(['view_inconsistency', 'backside_incomplete', 'component_visibility_instability', 'detail_coverage_imbalance'])
  const semanticCategories = new Set<GalleryIssueCategory>(['feature_unreadable', 'feature_malformed', 'identity_loss'])
  const structural = issues.filter((issue) => structuralCategories.has(issue.category) && !(
    issue.category === 'component_floating'
    && (issue.floatingIntent === 'intentional_design' || issue.expectedConnection === 'should_float')
  ))
  const texture = issues.filter((issue) => textureCategories.has(issue.category))
  const multiview = issues.filter((issue) => multiviewCategories.has(issue.category))
  const semantic = issues.filter((issue) => issue.semanticDamage || semanticCategories.has(issue.category))
  const structuralBurden = structural.reduce((sum, issue) => sum + issueImpact(issue), 0)
  const textureBurden = texture.reduce((sum, issue) => sum + issueImpact(issue), 0)
  const ambiguousStructural = structural.some((issue) => issue.designIntentAmbiguity >= 0.5)
  const definiteStructural = structural.filter((issue) => issue.designIntentAmbiguity < 0.5)
  const severeStructural = definiteStructural.some((issue) => issue.severity >= 0.75 && (issue.affectedArea >= 0.2 || issue.multiviewPersistence >= 0.55)) || (definiteStructural.length >= 2 && structuralBurden >= 0.48)
  const textureResourceAbsence = !input.textured && input.materialEvidence.level === 'missing_or_damaged'
  const limitedMaterialExpression = input.materialEvidence.level === 'weak_monochrome' || textureResourceAbsence
  const severeTexture = (input.textured && input.materialEvidence.level === 'missing_or_damaged')
    || issueTags.includes('gallery_material_expression_reject')
    || issueTags.includes('missing_texture_regions_reject') || texture.some((issue) => issue.severity >= 0.72 && (issue.affectedArea >= 0.2 || issue.multiviewPersistence >= 0.6)) || (texture.length >= 2 && textureBurden >= 0.38 && texture.reduce((sum, issue) => sum + issue.multiviewPersistence, 0) / texture.length >= 0.6)
  const severeSemantic = semantic.some((issue) => issue.designIntentAmbiguity < 0.5 && issue.severity >= 0.68 && (issue.readabilityLoss >= 0.45 || issue.affectedArea >= 0.25 || issue.multiviewPersistence >= 0.55))
  const severeMultiview = issueTags.includes('multiview_inconsistency_reject') || multiview.some((issue) => issue.category === 'view_inconsistency' && issue.severity >= 0.72 && issue.multiviewPersistence >= 0.55)
  const meshGate = severeStructural ? makeGate('fail', input.decisionConfidence, ['主体结构、连接或表面几何存在不可补偿的展示失败']) : ambiguousStructural ? makeGate('review', input.decisionConfidence, ['疑似结构缺失或异常，但可能属于原始设计，需要参考图确认']) : structural.some((issue) => issue.severity >= 0.5) ? makeGate('review', input.decisionConfidence, ['存在中度结构问题，证据尚不足以判定展示失败']) : makeGate('pass', input.decisionConfidence, [])
  const textureGate = severeTexture
    ? makeGate('fail', input.decisionConfidence, ['贴图缺失、占位、错位或损坏已破坏关键特征与连续展示效果'])
    : limitedMaterialExpression
      ? makeGate('review', input.decisionConfidence, [textureResourceAbsence ? '模型没有贴图资源，不允许直接通过；结构和语义优质时可进入人工审核' : '模型采用低信息量单色材质，不允许直接通过；设计明确且其他方面优质时可进入人工审核'])
      : texture.some((issue) => issue.severity >= 0.45)
      ? makeGate('review', input.decisionConfidence, ['存在局部贴图问题，但尚未达到完整性失败'])
      : makeGate('pass', input.decisionConfidence, [])
  const semanticGate = severeSemantic ? makeGate('fail', input.decisionConfidence, ['关键部件或识别特征发生明确语义损伤']) : semantic.some((issue) => issue.designIntentAmbiguity >= 0.5) ? makeGate('review', input.decisionConfidence, ['异常可能属于原始设计，需要输入参考图确认']) : makeGate('pass', input.decisionConfidence, [])
  const multiviewGate = severeMultiview ? makeGate('fail', input.decisionConfidence, ['模型在不同视角下出现不可补偿的不一致或完成度崩坏']) : multiview.some((issue) => issue.severity >= 0.5) ? makeGate('review', input.decisionConfidence, ['问题跨多个视角持续出现，需要复核']) : makeGate('pass', input.decisionConfidence, [])
  return { mesh: meshGate, texture: textureGate, semantic: semanticGate, multiview: multiviewGate }
}

function decideEligibility(input: { meshOk: boolean; integrityGates: IntegrityGateResults; retentionProbability: number; decisionConfidence: number }) {
  if (!input.meshOk) return 'INVALID' as const
  if (Object.values(input.integrityGates).some((gate) => gate.status === 'fail')) return 'REJECT' as const
  if (Object.values(input.integrityGates).some((gate) => gate.status === 'review') || input.decisionConfidence < 0.65) return 'REVIEW' as const
  if (input.retentionProbability < 0.55) return 'REJECT' as const
  if (input.retentionProbability < 0.7) return 'REVIEW' as const
  return 'PASS' as const
}

function gateForDecision(decision: 'PASS' | 'REVIEW' | 'REJECT' | 'INVALID', retentionProbability: number) {
  if (decision === 'INVALID' || decision === 'REJECT') return 'GALLERY_REJECT'
  if (decision === 'REVIEW') return 'GALLERY_REVIEW'
  return retentionProbability >= 0.87 ? 'GALLERY_FEATURED' : 'GALLERY_CANDIDATE'
}

function inferVisual(fileName: string) {
  const words = ` ${toPrompt(fileName).toLowerCase()} `
  if (/\b(motorcycle|motorbike|vehicle|car|truck|pickup|rover|tank|aircraft|airplane|helicopter|ship|boat|train|bus)\b/.test(words)) return 'vehicle'
  if (/\b(anime|girl|boy|woman|man|female|male|human|humanoid|character|warrior|knight|orc|slayer|stormtrooper|soldier|samurai|ninja|witch|mage|attendant|dancer|princess|superhero|batman|fireman|cowgirl|mascot|bust|face)\b/.test(words)) return 'character'
  if (/\b(mecha|gundam|robot|weapon|gun|rifle|sword|dagger|sci-fi|industrial|machine|door|gate|armor|helmet)\b/.test(words)) return 'hard-surface'
  if (/\b(mushroom|creature|crab|rose|chicken|angel|statue|sculpture|figurine|animal|panda|fox|dog|bear|rabbit|monkey|cat|whale|fish|shiva)\b/.test(words)) return 'organic'
  return 'prop'
}

function toPrompt(fileName: string) {
  return path.basename(fileName, path.extname(fileName)).replace(/[+_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function toModelUrl(fileName: string) {
  return encodeURI(`/models/${fileName.replaceAll('#', '%23').replaceAll('?', '%3F')}`)
}

type LocalModelMetadata = { meshCount?: number; triangleCount?: number; textureCount?: number; materialCount?: number; uvMeshCount?: number }

function inspectGlb(filePath: string): LocalModelMetadata {
  if (path.extname(filePath).toLowerCase() !== '.glb') return {}
  try {
    const buffer = fs.readFileSync(filePath)
    if (buffer.length < 20 || buffer.toString('ascii', 0, 4) !== 'glTF') return {}
    const jsonChunkLength = buffer.readUInt32LE(12)
    const json = JSON.parse(buffer.toString('utf8', 20, 20 + jsonChunkLength).trimEnd()) as {
      accessors?: Array<{ count?: number }>
      images?: unknown[]
      materials?: unknown[]
      meshes?: Array<{ primitives?: Array<{ attributes?: Record<string, number>; indices?: number }> }>
    }
    const primitives = (json.meshes ?? []).flatMap((mesh) => mesh.primitives ?? [])
    const triangleCount = primitives.reduce((sum, primitive) => {
      const accessorIndex = primitive.indices ?? primitive.attributes?.POSITION
      const count = typeof accessorIndex === 'number' ? json.accessors?.[accessorIndex]?.count ?? 0 : 0
      return sum + Math.floor(count / 3)
    }, 0)
    return {
      meshCount: json.meshes?.length ?? 0,
      triangleCount,
      textureCount: json.images?.length ?? 0,
      materialCount: json.materials?.length ?? 0,
      uvMeshCount: primitives.filter((primitive) => typeof primitive.attributes?.TEXCOORD_0 === 'number').length,
    }
  } catch {
    return {}
  }
}

function scanLocalModels(root: string) {
  const dir = path.join(root, 'public', 'models')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && modelExtensions.has(path.extname(entry.name).toLowerCase()))
    .sort((left, right) => left.name.localeCompare(right.name, 'en'))
    .map((entry, index) => {
      const fullPath = path.join(dir, entry.name)
      const stat = fs.statSync(fullPath)
      const metadata = inspectGlb(fullPath)
      return {
        id: `LOCAL-${String(index + 1).padStart(3, '0')}`,
        prompt: toPrompt(entry.name),
        visual: inferVisual(entry.name),
        modelUrl: toModelUrl(entry.name),
        fileName: entry.name,
        fileSize: stat.size,
        updatedAt: stat.mtime.toISOString(),
        ...metadata,
      }
    })
}

function writeLocalModelManifest(root: string) {
  const dir = path.join(root, 'public', 'models')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(scanLocalModels(root), null, 2)}\n`)
}

function localModelManifestPlugin(): Plugin {
  return {
    name: 'local-model-manifest',
    buildStart() {
      writeLocalModelManifest(process.cwd())
    },
    configureServer(server) {
      server.middlewares.use('/models/manifest.json', (_request, response) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify(scanLocalModels(process.cwd()), null, 2))
      })
    },
  }
}

const allowedIssueTags = [
  'no_mesh',
  'no_texture',
  'untextured_geometry_showcase_review',
  'gallery_material_expression_reject',
  'render_failure_reject',
  'body_missing_reject',
  'severe_shape_damage_reject',
  'black_surface_reject',
  'multiview_inconsistency_reject',
  'silhouette_fragment_review',
  'silhouette_break_review',
  'thin_structure_review',
  'framing_review',
  'shape_intersection_review',
  'floating_component_review',
  'floating_component_reject',
  'hole_or_open_boundary_review',
  'surface_faceting_review',
  'texture_blur_review',
  'texture_stretch_review',
  'texture_seam_review',
  'back_detail_drop_review',
  'complex_attachment_review',
  'texture_alignment_review',
  'texture_projection_damage_review',
  'key_region_texture_damage_review',
  'key_region_texture_damage_reject',
  'multiview_consistency_review',
  'low_gallery_appeal',
  'animation_binding_review',
  'face_blur_reject',
  'front_large_blur_reject',
  'missing_texture_regions_reject',
  'normal_shading_error_reject',
]

const galleryEvaluationSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'retentionProbability',
    'visualScore',
    'decisionConfidence',
    'appealScore',
    'grade',
    'gate',
    'hasTexture',
    'materialEvidence',
    'textureEffectiveness',
    'dimensions',
    'issueTags',
    'issues',
    'issueSummary',
    'animationCompatibility',
    'animationNote',
    'showcaseProfile',
    'judgeNotes',
    'metrics',
  ],
  properties: {
    retentionProbability: { type: 'number', minimum: 0, maximum: 1 },
    visualScore: { type: 'number', minimum: 0, maximum: 1 },
    decisionConfidence: { type: 'number', minimum: 0, maximum: 1 },
    appealScore: { type: 'number', minimum: 0, maximum: 1 },
    grade: { type: 'string', enum: ['S', 'A', 'B', 'C', 'Fail'] },
    gate: {
      type: 'string',
      enum: ['GALLERY_FEATURED', 'GALLERY_CANDIDATE', 'GALLERY_REVIEW', 'GALLERY_REJECT'],
    },
    hasTexture: { type: 'boolean' },
    materialEvidence: {
      type: 'object',
      additionalProperties: false,
      required: ['level', 'semanticSeparation', 'surfaceInformation', 'styleIntent', 'textureContribution', 'rationale'],
      properties: {
        level: { type: 'string', enum: ['rich_effective', 'stylized_effective', 'stylized_limited', 'weak_monochrome', 'missing_or_damaged'] },
        semanticSeparation: { type: 'number', minimum: 0, maximum: 1 },
        surfaceInformation: { type: 'number', minimum: 0, maximum: 1 },
        styleIntent: { type: 'number', minimum: 0, maximum: 1 },
        textureContribution: { type: 'number', minimum: 0, maximum: 1 },
        rationale: { type: 'string' },
      },
    },
    textureEffectiveness: {
      type: 'object',
      additionalProperties: false,
      required: ['applicable', 'alignmentAccuracy', 'keyRegionClarity', 'detailSpecificity', 'ambiguousDetailCoverage', 'structureCorrespondence', 'semanticDamage', 'keyRegions', 'rationale'],
      properties: {
        applicable: { type: 'boolean' },
        alignmentAccuracy: { type: 'number', minimum: 0, maximum: 1 },
        keyRegionClarity: { type: 'number', minimum: 0, maximum: 1 },
        detailSpecificity: { type: 'number', minimum: 0, maximum: 1 },
        ambiguousDetailCoverage: { type: 'number', minimum: 0, maximum: 1 },
        structureCorrespondence: { type: 'number', minimum: 0, maximum: 1 },
        semanticDamage: { type: 'boolean' },
        keyRegions: { type: 'array', maxItems: 8, items: { type: 'string' } },
        rationale: { type: 'string' },
      },
    },
    dimensions: {
      type: 'array',
      minItems: 5,
      maxItems: 5,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'label', 'weight', 'value'],
        properties: {
          key: {
            type: 'string',
            enum: ['contour', 'shape', 'surface', 'material', 'multiview'],
          },
          label: { type: 'string' },
          weight: { type: 'number' },
          value: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
    },
    issueTags: {
      type: 'array',
      items: { type: 'string', enum: allowedIssueTags },
    },
    issues: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['category', 'region', 'severity', 'affectedArea', 'readabilityLoss', 'multiviewPersistence', 'semanticDamage', 'designIntentAmbiguity', 'floatingIntent', 'expectedConnection', 'evidenceViews', 'rationale'],
        properties: {
          category: { type: 'string', enum: galleryIssueCategories },
          region: { type: 'string' },
          severity: { type: 'number', minimum: 0, maximum: 1 },
          affectedArea: { type: 'number', minimum: 0, maximum: 1 },
          readabilityLoss: { type: 'number', minimum: 0, maximum: 1 },
          multiviewPersistence: { type: 'number', minimum: 0, maximum: 1 },
          semanticDamage: { type: 'boolean' },
          designIntentAmbiguity: { type: 'number', minimum: 0, maximum: 1 },
          floatingIntent: { type: 'string', enum: ['intentional_design', 'detached_defect', 'uncertain'] },
          expectedConnection: { type: 'string', enum: ['should_connect', 'should_float', 'unknown'] },
          evidenceViews: { type: 'array', items: { type: 'string' } },
          rationale: { type: 'string' },
        },
      },
    },
    issueSummary: { type: 'string' },
    animationCompatibility: { type: 'string', enum: ['pass', 'warning', 'fail', 'not_applicable'] },
    animationNote: { type: 'string' },
    showcaseProfile: { type: 'string', enum: ['standard_3d', 'relief_or_front_facing', 'uncertain'] },
    judgeNotes: {
      type: 'array',
      minItems: 3,
      maxItems: 6,
      items: { type: 'string' },
    },
    metrics: {
      type: 'object',
      additionalProperties: false,
      required: [
        'silhouetteFragmentRatio',
        'silhouetteBreakRatio',
        'screenOccupancyRatio',
        'selfIntersectionRatio',
        'floatingComponentRatio',
        'openBoundaryRatio',
        'blackPixelRatio',
        'normalFlipRatio',
        'facetingRatio',
        'textureSharpness',
        'textureStretchRatio',
        'backFrontDetailRatio',
        'viewComponentVariance',
      ],
      properties: {
        silhouetteFragmentRatio: { type: 'number', minimum: 0, maximum: 1 },
        silhouetteBreakRatio: { type: 'number', minimum: 0, maximum: 1 },
        screenOccupancyRatio: { type: 'number', minimum: 0, maximum: 1 },
        selfIntersectionRatio: { type: 'number', minimum: 0, maximum: 1 },
        floatingComponentRatio: { type: 'number', minimum: 0, maximum: 1 },
        openBoundaryRatio: { type: 'number', minimum: 0, maximum: 1 },
        blackPixelRatio: { type: 'number', minimum: 0, maximum: 1 },
        normalFlipRatio: { type: 'number', minimum: 0, maximum: 1 },
        facetingRatio: { type: 'number', minimum: 0, maximum: 1 },
        textureSharpness: { type: 'number', minimum: 0, maximum: 1 },
        textureStretchRatio: { type: 'number', minimum: 0, maximum: 1 },
        backFrontDetailRatio: { type: 'number', minimum: 0, maximum: 1 },
        viewComponentVariance: { type: 'number', minimum: 0, maximum: 1 },
      },
    },
  },
}

interface GalleryJudgeRequest {
  modelId?: string
  model?: string
  prompt?: string
  visual?: string
  fileName?: string
  textureCount?: number
  materialCount?: number
  uvMeshCount?: number
  meshCount?: number
  forceRefresh?: boolean
  calibrationCases?: Array<{
    modelId?: string
    prompt?: string
    visual?: string
    fileName?: string
    manualScore?: number
    issueTag?: string
    aiScore?: number
    aiAppealScore?: number
    aiGate?: string
    aiGrade?: string
    aiIssueSummary?: string
    aiIssueTags?: string[]
    note?: string
    createdAt?: string
    updatedAt?: string
  }>
  evidenceImages?: Array<{
    view?: string
    imageDataUrl?: string
  }>
}

interface OpenAiResponsePayload {
  output_text?: string
  output?: Array<{
    content?: Array<{
      type?: string
      text?: string
    }>
  }>
  error?: {
    message?: string
  }
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(payload))
}

async function readJsonBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > 8 * 1024 * 1024) throw new Error('request body is too large')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as GalleryJudgeRequest
}

function extractResponseText(payload: OpenAiResponsePayload) {
  if (payload.output_text) return payload.output_text
  for (const output of payload.output ?? []) {
    for (const content of output.content ?? []) {
      if (content.type === 'output_text' && content.text) return content.text
      if (content.text) return content.text
    }
  }
  return ''
}

function isGalleryEvaluation(value: unknown) {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.retentionProbability === 'number'
    && typeof candidate.visualScore === 'number'
    && typeof candidate.decisionConfidence === 'number'
    && typeof candidate.appealScore === 'number'
    && typeof candidate.grade === 'string'
    && typeof candidate.gate === 'string'
    && typeof candidate.hasTexture === 'boolean'
    && Boolean(candidate.materialEvidence)
    && typeof candidate.materialEvidence === 'object'
    && Array.isArray(candidate.dimensions)
    && Array.isArray(candidate.issueTags)
    && Array.isArray(candidate.issues)
    && typeof candidate.issueSummary === 'string'
    && typeof candidate.animationCompatibility === 'string'
    && typeof candidate.animationNote === 'string'
    && Array.isArray(candidate.judgeNotes)
}

function clampDimensionValue(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  const normalized = value > 1 && value <= 5 ? value / 5 : value
  return Math.max(0, Math.min(1, normalized))
}

function normalizeGalleryEvaluation(value: Record<string, unknown>, hasTextureResources?: boolean) {
  const expectedDimensions = [
    { key: 'contour', label: '轮廓', weight: 18 },
    { key: 'shape', label: '形体', weight: 24 },
    { key: 'surface', label: '表面', weight: 17 },
    { key: 'material', label: '材质', weight: 25 },
    { key: 'multiview', label: '完整度', weight: 16 },
  ]
  const receivedDimensions = new Map((value.dimensions as Array<Record<string, unknown>>).map((dimension) => [dimension.key, dimension]))
  const dimensions = expectedDimensions.map((expected) => ({
    ...expected,
    value: clampDimensionValue(receivedDimensions.get(expected.key)?.value),
  }))
  const issueTags = Array.isArray(value.issueTags)
    ? [...new Set(value.issueTags.filter((tag): tag is string => typeof tag === 'string' && allowedIssueTags.includes(tag)))]
    : []
  const issues: GalleryIssueEvidence[] = Array.isArray(value.issues)
    ? value.issues.filter((issue): issue is Record<string, unknown> => Boolean(issue) && typeof issue === 'object').slice(0, 12).map((issue) => ({
      category: typeof issue.category === 'string' && galleryIssueCategories.includes(issue.category as GalleryIssueCategory) ? issue.category as GalleryIssueCategory : 'design_intent_uncertain',
      region: typeof issue.region === 'string' ? issue.region : 'unknown',
      severity: clampDimensionValue(issue.severity),
      affectedArea: clampDimensionValue(issue.affectedArea),
      readabilityLoss: clampDimensionValue(issue.readabilityLoss),
      multiviewPersistence: clampDimensionValue(issue.multiviewPersistence),
      semanticDamage: Boolean(issue.semanticDamage),
      designIntentAmbiguity: clampDimensionValue(issue.designIntentAmbiguity),
      floatingIntent: issue.floatingIntent === 'intentional_design' || issue.floatingIntent === 'detached_defect' || issue.floatingIntent === 'uncertain' ? issue.floatingIntent : undefined,
      expectedConnection: issue.expectedConnection === 'should_connect' || issue.expectedConnection === 'should_float' || issue.expectedConnection === 'unknown' ? issue.expectedConnection : undefined,
      evidenceViews: Array.isArray(issue.evidenceViews) ? issue.evidenceViews.filter((view): view is string => typeof view === 'string').slice(0, 7) : [],
      rationale: typeof issue.rationale === 'string' ? issue.rationale : '',
    }))
    : []
  if (issueTags.includes('texture_projection_damage_review')) {
    for (const dimension of dimensions) {
      if (dimension.key === 'material') dimension.value = Math.min(dimension.value, 0.7)
      if (dimension.key === 'multiview') dimension.value = Math.min(dimension.value, 0.75)
    }
  }
  if (issueTags.includes('key_region_texture_damage_review')) {
    for (const dimension of dimensions) {
      if (dimension.key === 'material') dimension.value = Math.min(dimension.value, 0.8)
      if (dimension.key === 'multiview') dimension.value = Math.min(dimension.value, 0.84)
    }
  }
  if (issueTags.includes('key_region_texture_damage_reject')) {
    for (const dimension of dimensions) {
      if (dimension.key === 'material') dimension.value = Math.min(dimension.value, 0.55)
      if (dimension.key === 'multiview') dimension.value = Math.min(dimension.value, 0.65)
    }
  }
  const weightedScore = dimensions.reduce((sum, dimension) => sum + dimension.value * dimension.weight, 0) / 100
  const materialInput = value.materialEvidence as Record<string, unknown>
  const materialLevels = ['rich_effective', 'stylized_effective', 'stylized_limited', 'weak_monochrome', 'missing_or_damaged'] as const
  const materialLevel = typeof materialInput.level === 'string' && materialLevels.includes(materialInput.level as MaterialInformationLevel) ? materialInput.level as MaterialInformationLevel : 'missing_or_damaged'
  const materialEvidence: MaterialEvidence = {
    level: materialLevel,
    semanticSeparation: clampDimensionValue(materialInput.semanticSeparation),
    surfaceInformation: clampDimensionValue(materialInput.surfaceInformation),
    styleIntent: clampDimensionValue(materialInput.styleIntent),
    textureContribution: clampDimensionValue(materialInput.textureContribution),
    rationale: typeof materialInput.rationale === 'string' ? materialInput.rationale : '',
  }
  const effectivelyStylizedMaterial = (materialEvidence.level === 'stylized_effective' || materialEvidence.level === 'stylized_limited')
    && materialEvidence.styleIntent >= 0.65
    && materialEvidence.semanticSeparation >= 0.65
    && (materialEvidence.surfaceInformation >= 0.55 || materialEvidence.textureContribution >= 0.45)
  if (effectivelyStylizedMaterial) materialEvidence.level = 'stylized_effective'
  const textureEffectivenessInput = value.textureEffectiveness && typeof value.textureEffectiveness === 'object'
    ? value.textureEffectiveness as Record<string, unknown>
    : undefined
  const textureEffectiveness: TextureEffectivenessEvidence | undefined = textureEffectivenessInput
    ? {
        applicable: Boolean(textureEffectivenessInput.applicable),
        alignmentAccuracy: clampDimensionValue(textureEffectivenessInput.alignmentAccuracy),
        keyRegionClarity: clampDimensionValue(textureEffectivenessInput.keyRegionClarity),
        detailSpecificity: clampDimensionValue(textureEffectivenessInput.detailSpecificity),
        ambiguousDetailCoverage: clampDimensionValue(textureEffectivenessInput.ambiguousDetailCoverage),
        structureCorrespondence: clampDimensionValue(textureEffectivenessInput.structureCorrespondence),
        semanticDamage: Boolean(textureEffectivenessInput.semanticDamage),
        keyRegions: Array.isArray(textureEffectivenessInput.keyRegions)
          ? textureEffectivenessInput.keyRegions.filter((item): item is string => typeof item === 'string').slice(0, 8)
          : [],
        rationale: typeof textureEffectivenessInput.rationale === 'string' ? textureEffectivenessInput.rationale : '',
      }
    : undefined
  const materialExpressionInsufficient = materialEvidence.level === 'stylized_limited'
    && materialEvidence.styleIntent < 0.55
    && (materialEvidence.semanticSeparation < 0.4 || materialEvidence.surfaceInformation < 0.45)
    && materialEvidence.textureContribution < 0.2
  if (materialExpressionInsufficient && !issueTags.includes('gallery_material_expression_reject')) {
    materialEvidence.level = 'weak_monochrome'
    issueTags.push('gallery_material_expression_reject')
  }
  const hasTexture = typeof hasTextureResources === 'boolean' ? hasTextureResources : Boolean(value.hasTexture)
  if (textureEffectiveness) textureEffectiveness.applicable = hasTexture
  const visualScore = clampDimensionValue(value.visualScore) || weightedScore
  const appealScore = clampDimensionValue(value.appealScore)
  const rawRetentionProbability = clampDimensionValue(value.retentionProbability)
  const decisionConfidence = clampDimensionValue(value.decisionConfidence)
  const noMesh = issueTags.includes('no_mesh')
  const noTextureResources = !hasTexture
  const materialFailure = (hasTexture && materialEvidence.level === 'missing_or_damaged')
    || materialExpressionInsufficient
  if (materialFailure) {
    for (const dimension of dimensions) {
      if (dimension.key === 'material') dimension.value = Math.min(dimension.value, 0.35)
    }
  }
  const detachedComponentIssues = issues.filter((issue) =>
    issue.category === 'component_disconnected'
    || (issue.category === 'component_floating' && issue.floatingIntent !== 'intentional_design' && issue.expectedConnection !== 'should_float')
  )
  const severeDetachedComponent = detachedComponentIssues.some((issue) => issue.designIntentAmbiguity < 0.5 && (issue.severity >= 0.78 || (issue.severity >= 0.65 && (issue.affectedArea >= 0.12 || issue.multiviewPersistence >= 0.7))))
    || detachedComponentIssues.filter((issue) => issue.designIntentAmbiguity < 0.5 && issue.severity >= 0.45).length >= 2
  const reviewDetachedComponent = detachedComponentIssues.some((issue) => issue.severity >= 0.28 && (issue.multiviewPersistence >= 0.45 || issue.affectedArea >= 0.03))
  if (severeDetachedComponent && !issueTags.includes('floating_component_reject')) issueTags.push('floating_component_reject')
  else if (reviewDetachedComponent && !issueTags.includes('floating_component_review')) issueTags.push('floating_component_review')
  const integrityGates = evaluateIntegrityGates({ meshOk: !noMesh, textured: !noTextureResources, materialEvidence, issueTags, issues, decisionConfidence })
  const textureEffectivenessReject = textureEffectiveness?.applicable === true && (
    textureEffectiveness.semanticDamage
    || textureEffectiveness.keyRegionClarity < 0.45
    || textureEffectiveness.alignmentAccuracy < 0.5
    || textureEffectiveness.ambiguousDetailCoverage > 0.6
    || [
      textureEffectiveness.keyRegionClarity < 0.55,
      textureEffectiveness.alignmentAccuracy < 0.6,
      textureEffectiveness.detailSpecificity < 0.5,
      textureEffectiveness.structureCorrespondence < 0.55,
    ].filter(Boolean).length >= 2
  )
  const textureEffectivenessReview = textureEffectiveness?.applicable === true && (
    textureEffectiveness.keyRegionClarity < 0.7
    || textureEffectiveness.detailSpecificity < 0.65
    || textureEffectiveness.alignmentAccuracy < 0.75
    || textureEffectiveness.structureCorrespondence < 0.7
    || textureEffectiveness.ambiguousDetailCoverage > 0.3
  )
  if (textureEffectivenessReject) {
    integrityGates.texture = { status: 'fail', confidence: decisionConfidence, reasons: ['贴图在关键区域的对齐、清晰度或有效细节不足，已影响 Gallery 展示质量'] }
  } else if (textureEffectivenessReview && integrityGates.texture.status === 'pass') {
    integrityGates.texture = { status: 'review', confidence: decisionConfidence, reasons: ['贴图有效性处于边界状态，关键区域清晰度、对齐或细节明确度需要人工确认'] }
  }
  if (severeDetachedComponent) integrityGates.mesh = { status: 'fail', confidence: decisionConfidence, reasons: ['存在严重且明确的不合理部件分离或漂浮，不满足 Gallery 展示要求'] }
  else if (reviewDetachedComponent && integrityGates.mesh.status === 'pass') integrityGates.mesh = { status: 'review', confidence: decisionConfidence, reasons: ['存在疑似部件分离或漂浮，需要确认是否属于设计效果'] }
  const provisionalDecision = decideEligibility({ meshOk: !noMesh, integrityGates, retentionProbability: rawRetentionProbability, decisionConfidence })
  const retentionProbability = provisionalDecision === 'INVALID' ? 0 : provisionalDecision === 'REJECT' ? Math.min(rawRetentionProbability, 0.29) : provisionalDecision === 'REVIEW' ? Math.min(rawRetentionProbability, 0.69) : rawRetentionProbability
  const eligibilityDecision = decideEligibility({ meshOk: !noMesh, integrityGates, retentionProbability, decisionConfidence })
  const rejectionReasons = Object.values(integrityGates).filter((gate) => gate.status === 'fail').flatMap((gate) => gate.reasons)
  const score = retentionProbability
  const grade = eligibilityDecision === 'INVALID' || eligibilityDecision === 'REJECT'
    ? 'Fail'
    : score >= 0.87 && hasTexture ? 'S' : score >= 0.8 ? 'A' : score >= 0.7 ? 'B' : score >= 0.5 ? 'C' : 'Fail'
  const gate = gateForDecision(eligibilityDecision, retentionProbability)
  const judgeNotes = Array.isArray(value.judgeNotes)
    ? value.judgeNotes.filter((note): note is string => typeof note === 'string').slice(0, 6)
    : []
  const metrics = value.metrics && typeof value.metrics === 'object' ? {
    silhouetteFragmentRatio: clampDimensionValue((value.metrics as Record<string, unknown>).silhouetteFragmentRatio),
    silhouetteBreakRatio: clampDimensionValue((value.metrics as Record<string, unknown>).silhouetteBreakRatio),
    screenOccupancyRatio: clampDimensionValue((value.metrics as Record<string, unknown>).screenOccupancyRatio),
    selfIntersectionRatio: clampDimensionValue((value.metrics as Record<string, unknown>).selfIntersectionRatio),
    floatingComponentRatio: clampDimensionValue((value.metrics as Record<string, unknown>).floatingComponentRatio),
    openBoundaryRatio: clampDimensionValue((value.metrics as Record<string, unknown>).openBoundaryRatio),
    blackPixelRatio: clampDimensionValue((value.metrics as Record<string, unknown>).blackPixelRatio),
    normalFlipRatio: clampDimensionValue((value.metrics as Record<string, unknown>).normalFlipRatio),
    facetingRatio: clampDimensionValue((value.metrics as Record<string, unknown>).facetingRatio),
    textureSharpness: clampDimensionValue((value.metrics as Record<string, unknown>).textureSharpness),
    textureStretchRatio: clampDimensionValue((value.metrics as Record<string, unknown>).textureStretchRatio),
    backFrontDetailRatio: clampDimensionValue((value.metrics as Record<string, unknown>).backFrontDetailRatio),
    viewComponentVariance: clampDimensionValue((value.metrics as Record<string, unknown>).viewComponentVariance),
  } : undefined
  return {
    score,
    retentionProbability,
    visualScore,
    decisionConfidence,
    eligibilityDecision,
    integrityGates,
    rejectionReasons,
    appealScore,
    grade,
    gate,
    hasTexture,
    materialEvidence,
    textureEffectiveness,
    dimensions,
    issueTags,
    issues,
    issueSummary: typeof value.issueSummary === 'string' ? value.issueSummary : '',
    animationCompatibility: typeof value.animationCompatibility === 'string' ? value.animationCompatibility : 'not_applicable',
    animationNote: typeof value.animationNote === 'string' ? value.animationNote : '',
    showcaseProfile: value.showcaseProfile === 'relief_or_front_facing' || value.showcaseProfile === 'standard_3d' || value.showcaseProfile === 'uncertain' ? value.showcaseProfile as GalleryShowcaseProfile : 'uncertain',
    judgeNotes,
    metrics,
  }
}

function aiGalleryJudgePlugin(env: Record<string, string>): Plugin {
  const getEnv = (key: string) => process.env[key] ?? env[key]
  return {
    name: 'ai-gallery-judge',
    configureServer(server) {
      server.middlewares.use('/api/evaluate-gallery', async (request, response) => {
        if (request.method !== 'POST') {
          sendJson(response, 405, { ok: false, error: 'POST is required' })
          return
        }
        const apiKey = getEnv('COMETAPI_API_KEY') ?? getEnv('OPENAI_API_KEY')
        if (!apiKey) {
          sendJson(response, 501, { ok: false, error: 'COMETAPI_API_KEY or OPENAI_API_KEY is not configured for this dev server' })
          return
        }
        try {
          const body = await readJsonBody(request)
          const images = body.evidenceImages ?? []
          if (!body.prompt || !images.length) {
            sendJson(response, 400, { ok: false, error: 'prompt and evidenceImages are required' })
            return
          }
          const model = body.model?.trim() || getEnv('COMETAPI_MODEL') || getEnv('OPENAI_MODEL') || 'gpt-5.6'
          const cachedEvaluation = getStoredEvaluation(body.fileName)
          if (cachedEvaluation && !body.forceRefresh) {
            sendJson(response, 200, { ok: true, cached: true, model: cachedEvaluation.judgeModel, evaluation: cachedEvaluation.evaluation })
            return
          }
          const apiBaseUrl = (getEnv('COMETAPI_BASE_URL') ?? getEnv('OPENAI_BASE_URL') ?? 'https://api.cometapi.com/v1').replace(/\/$/, '')
          const calibrationCases = (body.calibrationCases ?? []).slice(0, 8)
          const content: Array<{ type: string; text?: string; image_url?: string }> = [{
            type: 'input_text',
            text: [
              'You are the visual evidence analyst for a real-time 3D gallery eligibility system. Evaluate this model independently against a fixed professional standard. Never compare it with the current batch or rank it against other models.',
              'Your first job is observation, not gate selection. Identify visible defects and describe each one in issues with category, region, severity, affectedArea, readabilityLoss, multiviewPersistence, semanticDamage, designIntentAmbiguity, floatingIntent, expectedConnection, evidenceViews, and rationale.',
              'All issue measurements use 0 to 1. affectedArea is the share of the relevant visible region, not always the whole object. multiviewPersistence measures how consistently the defect appears across supplied views.',
              'category must be selected from the fixed cross-subject taxonomy in the response schema. Choose the underlying failure mechanism, never invent an object-specific category. Put the actual object part in region and the concrete observation in rationale.',
              'Use component_missing for any expected meaningful component that appears absent; component_disconnected for a present component that is not correctly joined; component_floating for visibly isolated or suspended geometry; component_intersection for incorrect overlap; shape_deformation or proportion_failure for malformed shape.',
              'For every issue, output floatingIntent and expectedConnection. For non-floating issues use floatingIntent=uncertain and expectedConnection=unknown. For component_floating, classify intent explicitly: intentional_design + should_float for a clearly deliberate floating design; detached_defect + should_connect for geometry that clearly broke away from a parent; uncertain + unknown when the screenshots cannot resolve intent.',
              'Clearly intentional floating designs include magic cards, spell orbs, halos, runes, orbiting weapons, drones, funnels, and similar elements whose composition visibly communicates suspension. Hair fragments, armor plates, eyes, wheels, body parts, clothing pieces, or ordinary attachments that should physically join the model are detached defects when separated.',
              'A floating element with complete independent semantics that fits the subject and composition should be treated as intentional design even without a visible connector. For example, a clearly readable magic card, spell orb, halo, rune, drone, funnel, or orbiting weapon should normally use intentional_design + should_float. Do not mark it uncertain merely because no string, bracket, or physical connector is visible.',
              'Any confirmed unreasonable component_floating or component_disconnected is a Gallery hard failure regardless of severity, size, region, or object type. A confirmed incorrect component_intersection is also a hard failure. Clearly intentional floating design is not a structural defect. If design intent is uncertain, the result must remain REVIEW and must never PASS.',
              'For character models, clearly blurred faces, unreadable eyes, facial texture misalignment, or eyes/features placed on the wrong surface must be explicitly reported with the relevant issue category and must never receive a PASS-compatible assessment. For mecha and hard-surface models, blur or loss of readable detail on armor panels, faceplates, weapons, joints, chest cores, or thrusters must be reported when it harms feature readability and must not PASS.',
              'Apply the same attachment rule to every subject and every region. Do not decide by mild versus severe: decide whether the element should connect or should float. Confirmed detached defects reject; confirmed intentional floating designs are allowed as design; uncertain intent requires GALLERY_REVIEW. Do not excuse a detached defect because it is hair, clothing, an accessory, a weapon, a prop, a base, or a small fragment.',
              'Use the same categories for every subject. A missing roof, wheel, handle, limb, branch, or scene element are examples of component_missing only when the component is actually expected. These examples clarify mapping and are not independent rules.',
              'Texture categories describe the mechanism rather than the subject: texture_missing, texture_projection_damage, texture_misalignment, texture_stretch, texture_blur, texture_seam, texture_placeholder, or material_discontinuity.',
              'Use view_inconsistency, backside_incomplete, component_visibility_instability, or detail_coverage_imbalance for cross-view completion problems. Use feature_unreadable, feature_malformed, or identity_loss only for semantic recognition damage.',
              'semanticDamage is true only when the defect changes, destroys, disconnects, or makes the intended object or feature meaning unreadable. Mild jaggies, small stains, painterly marks, or localized texture drift with a readable feature are not semantic damage.',
              'designIntentAmbiguity measures whether an apparent missing, asymmetric, damaged, or unusual part may be intentional design. Use high ambiguity when no reference image can resolve it; do not use ambiguity to excuse obvious generation breakage or texture corruption.',
              'A defect in a face, eyes, emblem, front logo, or primary display surface is not automatically reject-level. Separate mild visible imperfection from severe feature failure.',
              'Return retentionProbability from 0 to 1: the probability that a professional curator following these rules would retain the model for human second-stage selection. This is the primary real-time score and is not a five-dimension average.',
              'Return visualScore from 0 to 1 as technical visible quality. Return appealScore separately for art direction, first impression, style coherence, distinctiveness, and display value. Subject category, bust versus full body, and theme popularity must not affect appealScore.',
              'Return decisionConfidence from 0 to 1 for how sufficient and unambiguous the supplied evidence is. Lower it when a suspected defect is visible in only one ambiguous view, hidden, or difficult to separate from intentional style.',
              'Do not use gate or grade to make the final product decision. They are compatibility fields only; the server recomputes eligibility from structured evidence and retentionProbability. Use GALLERY_REVIEW and grade B unless the evidence is clearly invalid.',
              'A hard visual failure normally combines high severity with semantic or readability damage, meaningful affected area, persistence across views, or cumulative damage from multiple medium defects.',
              'Texture integrity and mesh integrity are non-compensatory. Clear widespread texture breakup cannot be rescued by excellent shape or appeal. Clear body or mesh failure cannot be rescued by detailed textures.',
              'Texture resource presence is a verified GLB file fact supplied below. Return hasTexture exactly equal to that verified fact; never infer or override it from screenshots. materialEvidence separately describes visible material usefulness, richness, damage, and texture contribution.',
              'Classify materialEvidence.level by effectiveness, never by color count alone. Use rich_effective when materials strongly support structure, semantic separation, and readable presentation, including mostly black, white, gray, metallic, ceramic, stone, or other limited-palette assets. Use stylized_effective when a deliberately simplified or graphic material treatment remains crisp, coherent, structurally aligned, and semantically clear. Use stylized_limited only when the artistic intent is valid but important structure or semantic readability is genuinely under-supported. Use weak_monochrome only for a low-information uniform coating with weak separation, weak surface information, and little meaningful appearance contribution. Use missing_or_damaged only when textures are absent, placeholder-like, materially missing, or visibly corrupted.',
              'Evaluate textureEffectiveness independently from material richness. Many colors, contrast, stains, noise, mottling, cloudy patches, or dense linework do not prove that a texture contains effective detail. Effective detail must be specific, readable, intentionally placed, and correspond to the geometry or part structure.',
              'Set textureEffectiveness.applicable=true only when verified texture image resources exist. When no texture resources exist, set applicable=false, use neutral numeric values, semanticDamage=false, list the visually checked key regions, and explain that this evidence is not applicable; the server handles the no-texture policy separately.',
              'For characters, inspect face, eyes, mouth, hairline, and other identity-defining regions. For mecha and hard-surface assets, inspect the head or faceplate, chest core, shoulder armor, joints, weapons, and thrusters. For vehicles, inspect the front, lights, windows, wheels, and markings. For props, inspect the primary display face, functional structures, and identifiers. Put the actually inspected regions in textureEffectiveness.keyRegions.',
              'textureEffectiveness.alignmentAccuracy measures whether texture features align with geometry, UV islands, and part boundaries. keyRegionClarity measures whether important regions remain visibly sharp and readable. detailSpecificity measures whether marks describe concrete panels, facial features, seams, symbols, material transitions, or other interpretable content instead of generic noise. ambiguousDetailCoverage measures the share of relevant visible surfaces covered by vague, smeared, cloudy, repetitive, or uninterpretable pseudo-detail. structureCorrespondence measures whether texture changes follow the object structure instead of floating across unrelated parts. semanticDamage is true when these failures damage identity or key feature recognition.',
              'Do not punish a clean minimalist or stylized texture merely for having few details. Simple color blocks, graphic shapes, or smooth materials can score well when they are crisp, deliberately placed, aligned, semantically useful, and coherent with the form. Conversely, visually busy but vague texture should receive low detailSpecificity and possibly high ambiguousDetailCoverage.',
              'Keep dimension responsibilities separate: surface evaluates geometric surface continuity, faceting, normals, and shading stability; material evaluates material/color differentiation and overall appearance contribution; textureEffectiveness evaluates texture alignment, key-region clarity, meaningful detail specificity, and correspondence to structure. Never raise surface merely because the texture looks busy, and do not lower shape or contour to represent a texture-only defect.',
              'Texture effectiveness is REVIEW-level when any of these are true without a reject-level failure: keyRegionClarity below 0.70, detailSpecificity below 0.65, alignmentAccuracy below 0.75, structureCorrespondence below 0.70, or ambiguousDetailCoverage above 0.30. It is REJECT-level when semanticDamage is true, keyRegionClarity is below 0.45, alignmentAccuracy is below 0.50, ambiguousDetailCoverage is above 0.60, or at least two severe weaknesses occur among keyRegionClarity below 0.55, alignmentAccuracy below 0.60, detailSpecificity below 0.50, and structureCorrespondence below 0.55.',
              'This is a Gallery-ready showcase filter, not a mesh-validity test. Limited palette, single dominant hue, or lack of micro-surface noise is not a defect. A black firearm can be fully effective when metal, polymer, controls, grooves, and silhouette remain readable through roughness, highlights, edges, or deliberate tonal separation. A cartoon asset can be fully effective through clean semantic color blocks. A gray stone creature can be fully effective when accent colors, cracks, joints, and surface structure remain distinct. Penalize only actual information loss: parts merging together, important controls or facial features disappearing, default-looking uniform coating, weak structure correspondence, or insufficient semantic separation. weak_monochrome or verified absence of texture resources must never PASS, but may remain REVIEW when structure, semantics, silhouette, and presentation are otherwise strong. Reject only when low material information makes key features unreadable or when visible texture damage, placeholders, missing regions, projection errors, or misalignment harm the showcase result. If styleIntent is below 0.55, semanticSeparation is below 0.4 or surfaceInformation is below 0.45, and textureContribution is below 0.2, add gallery_material_expression_reject.',
              'Classify showcaseProfile as relief_or_front_facing only when the evidence clearly supports a bas-relief, wall decoration, front-facing ornament, or intentionally simplified back surface; otherwise use standard_3d or uncertain. A relief profile may remain REVIEW when the back has lower detail but no breakage, missing body, or unreasonable detached parts. It must never excuse component_floating, component_disconnected, or an incorrect component_intersection.',
              'For character models, any clear face or eye blur, facial texture misalignment, eye placement mismatch, or facial feature unreadability is not PASS; use the relevant issue category/tag and explain the affected feature. For mecha or hard-surface models, key armor, faceplate, weapon, joint, chest core, or thruster texture blur/detail loss must not PASS when it makes the feature difficult to read.',
              'A verified GLB with no texture resources may not be PASS. A GLB that contains texture resources can still be weak_monochrome or visually ineffective; describe that through materialEvidence rather than setting hasTexture=false. A strong intentional sculpture or relief with clear semantic readability may be REVIEW, but not PASS.',
              'Return showcaseProfile as relief_or_front_facing, standard_3d, or uncertain. Use relief_or_front_facing only when the evidence clearly supports a bas-relief, wall decoration, front-facing ornament, or intentionally simplified back surface.',
              'Return materialEvidence.semanticSeparation, surfaceInformation, styleIntent, and textureContribution from 0 to 1. textureContribution asks how much meaningful appearance would be lost if Base Color were replaced by neutral gray.',
              'Use five diagnostic dimensions with fixed weights: contour 18%, shape 24%, surface 17%, material 25%, multiview 16%. They explain the result but do not mechanically determine retentionProbability.',
              'Human calibration cases are authoritative examples of the product team retention standard. Infer why the human retained or rejected them. Do not copy scores mechanically.',
              `Calibration cases:\n${calibrationCases.length ? calibrationCases.map((item, index) => `${index + 1}. modelId=${item.modelId ?? 'unknown'} | prompt=${item.prompt ?? 'unknown'} | visual=${item.visual ?? 'unknown'} | manualScore=${typeof item.manualScore === 'number' ? item.manualScore : 'n/a'} | issueTag=${item.issueTag ?? 'none'} | aiScore=${typeof item.aiScore === 'number' ? item.aiScore : 'n/a'} | appeal=${typeof item.aiAppealScore === 'number' ? item.aiAppealScore : 'n/a'} | gate=${item.aiGate ?? 'n/a'} | grade=${item.aiGrade ?? 'n/a'} | issues=${Array.isArray(item.aiIssueTags) && item.aiIssueTags.length ? item.aiIssueTags.join(',') : 'n/a'}${item.note ? ` | note=${item.note}` : ''}`).join('\n') : 'No calibration cases yet.'}`,
              'Animation compatibility is separate and never changes retentionProbability.',
              'Return judgeNotes as 3 to 6 concise Simplified Chinese observations explaining strongest positive evidence, strongest defect, retention probability, and uncertainty.',
              'Return metrics as normalized visual measurements inferred from the evidence views and keep them consistent with the observations.',
              'Return strict JSON only. Always return every textureEffectiveness field. Keep issueSummary, all rationale fields, judgeNotes, and animationNote concise Simplified Chinese.',
              `Model id: ${body.modelId ?? 'unknown'}`,
              `Prompt/name: ${body.prompt}`,
              `Visual type: ${body.visual ?? 'unknown'}`,
              `File name: ${body.fileName ?? 'unknown'}`,
              `Verified GLB texture image count: ${body.textureCount ?? 0}`,
              `Verified GLB material count: ${body.materialCount ?? 0}`,
              `Verified GLB UV mesh count: ${body.uvMeshCount ?? 0}/${body.meshCount ?? 0}`,
              `Verified GLB has texture resources: ${(body.textureCount ?? 0) > 0}`,
            ].join('\n'),
          }]
          for (const image of images) {
            if (!image.view || !image.imageDataUrl) continue
            content.push({ type: 'input_text', text: `Evidence view: ${image.view}` })
            content.push({ type: 'input_image', image_url: image.imageDataUrl })
          }
          const openAiResponse = await fetch(`${apiBaseUrl}/responses`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model,
              input: [{ role: 'user', content }],
              max_output_tokens: 2600,
              text: {
                format: {
                  type: 'json_schema',
                  name: 'gallery_evaluation',
                  strict: true,
                  schema: galleryEvaluationSchema,
                },
              },
            }),
          })
          const payload = await openAiResponse.json() as OpenAiResponsePayload
          if (!openAiResponse.ok) {
            sendJson(response, openAiResponse.status, { ok: false, error: payload.error?.message ?? 'OpenAI request failed' })
            return
          }
          const rawText = extractResponseText(payload)
          const evaluation = JSON.parse(rawText) as unknown
          if (!isGalleryEvaluation(evaluation)) {
            sendJson(response, 502, { ok: false, error: 'AI Judge returned an invalid evaluation schema' })
            return
          }
          const normalizedEvaluation = normalizeGalleryEvaluation(evaluation as Record<string, unknown>, (body.textureCount ?? 0) > 0)
          if (body.fileName) {
            await saveStoredEvaluation({
              modelId: body.modelId ?? 'unknown',
              prompt: body.prompt,
              visual: body.visual ?? 'unknown',
              modelUrl: '',
              fileName: body.fileName,
              judgeModel: model,
              evaluatedAt: new Date().toISOString(),
              evaluation: normalizedEvaluation,
            })
          }
          sendJson(response, 200, { ok: true, model, evaluation: normalizedEvaluation })
        } catch (error) {
          sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : 'AI Judge failed' })
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [localModelManifestPlugin(), evaluationStorePlugin(), tripoSyncPlugin(env), aiGalleryJudgePlugin(env), react()],
  }
})
