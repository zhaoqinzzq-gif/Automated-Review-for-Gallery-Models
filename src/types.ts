export type ProductLine = 'H' | 'P' | 'GENERAL'
export type RunStatus = 'completed' | 'running' | 'blocked' | 'draft'
export type ViewKey = 'overview' | 'runs' | 'leaderboard' | 'compare' | 'rating' | 'assets'
export type GateResult = 'PASS' | 'PASS_WITH_WARNINGS' | 'FAIL_GEOMETRY' | 'FAIL_USABILITY' | 'FAIL_MATERIAL' | 'FAIL_ROBUSTNESS'

export interface ScoreDimension {
  key: string
  label: string
  weight: number
  description: string
}

export interface Scorecard {
  id: string
  productLine: ProductLine
  name: string
  version: string
  dimensions: ScoreDimension[]
}

export interface EvaluationRun {
  id: string
  name: string
  productLine: ProductLine
  model: string
  datasetVersion: string
  scorecardVersion: string
  judgeModel: string
  judgePromptVersion: string
  rendererVersion: string
  seedPolicy: string
  status: RunStatus
  progress: number
  totalAssets: number
  completedAssets: number
  score?: number
  createdAt: string
  dimensionScores: Record<string, number>
}

export interface AssetRecord {
  id: string
  name: string
  productLine: ProductLine
  model: string
  inputType: string
  industry: string
  difficulty: string
  visual: 'hard-surface' | 'character' | 'organic' | 'vehicle' | 'prop'
  score: number
  productionReadiness: number
  gate: GateResult
  severity: 'low' | 'medium' | 'high'
  failureTags: string[]
  actions: string[]
  description: string
  manualFixMinutes: number
}
