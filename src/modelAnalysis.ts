export type ModelIssueKey = 'geometry' | 'fidelity' | 'material' | 'usability' | 'rigging'

export interface ModelInspection {
  modelVersion: string
  fileFormat: string
  meshCount: number
  triangleCount: number
  textureSummary: string
  uvSummary: string
  boneCount: number
  animationCount: number
  geometrySummary: string
  issueSummary: string
  issues: ModelIssueKey[]
}

export interface ModelInspectionInput {
  fileName?: string
  version?: string
  meshes?: Array<{ triangleCount?: number; hasUv?: boolean; materialCount?: number }>
  textures?: number
  bones?: number
  animations?: number
}

export function analyzeModel(input: ModelInspectionInput): ModelInspection {
  const meshes = input.meshes ?? []
  const meshCount = meshes.length
  const triangleCount = meshes.reduce((sum, mesh) => sum + (mesh.triangleCount ?? 0), 0)
  const uvMeshes = meshes.filter((mesh) => mesh.hasUv).length
  const materialCount = meshes.reduce((sum, mesh) => sum + (mesh.materialCount ?? 0), 0)
  const issues: ModelIssueKey[] = []
  if (meshCount === 0 || triangleCount === 0) issues.push('geometry')
  if (meshCount > 0 && uvMeshes < meshCount) issues.push('material')
  if ((input.textures ?? 0) === 0) issues.push('material')
  if ((input.bones ?? 0) > 0 && (input.animations ?? 0) === 0) issues.push('rigging')
  if (meshCount > 60 || triangleCount > 250000) issues.push('usability')
  const uniqueIssues = [...new Set(issues)]
  return {
    modelVersion: input.version ?? 'Upload model version',
    fileFormat: input.fileName?.split('.').pop()?.toUpperCase() ?? 'GLB',
    meshCount,
    triangleCount,
    textureSummary: `${input.textures ?? 0}张 · ${materialCount}材质`,
    uvSummary: `${uvMeshes}/${meshCount || 0}`,
    boneCount: input.bones ?? 0,
    animationCount: input.animations ?? 0,
    geometrySummary: `${meshCount}件 · ${Math.round(triangleCount / 1000)}K面`,
    issueSummary: uniqueIssues.length ? uniqueIssues.map((issue) => ({ geometry: '几何', fidelity: '还原', material: '贴图', usability: '可用性', rigging: '绑定' })[issue]).join(' / ') : '无',
    issues: uniqueIssues,
  }
}

export const demoModelInspections: Record<string, ModelInspection> = {
  'R-001': analyzeModel({ fileName: 'futuristic weapon grip 3d model.glb', version: 'Local Mock', meshes: [{ triangleCount: 4534, hasUv: false, materialCount: 1 }], textures: 0, bones: 0, animations: 0 }),
  'R-002': analyzeModel({ fileName: 'pastel stethoscope 3d model.glb', version: 'Local Mock', meshes: [{ triangleCount: 934359, hasUv: true, materialCount: 1 }], textures: 3, bones: 0, animations: 0 }),
  'R-003': analyzeModel({ fileName: 'rugged+leather+backpack+3d+model.glb', version: 'Local Mock', meshes: [{ triangleCount: 1961777, hasUv: true, materialCount: 1 }], textures: 3, bones: 0, animations: 0 }),
  'R-004': analyzeModel({ fileName: 'stylized+hair+3d+model.glb', version: 'Local Mock', meshes: [{ triangleCount: 1941556, hasUv: true, materialCount: 1 }], textures: 3, bones: 0, animations: 0 }),
}

