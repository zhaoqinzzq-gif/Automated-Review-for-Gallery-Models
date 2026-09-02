import { assets, runs, scorecards } from './data'
import type { ProductLine } from './types'

export function getDashboardMetrics(productLine: ProductLine) {
  const activeRun = runs.find((run) => run.productLine === productLine && run.status === 'completed')!
  const lineAssets = assets.filter((asset) => asset.productLine === productLine)
  const passed = lineAssets.filter((asset) => asset.gate === 'PASS' || asset.gate === 'PASS_WITH_WARNINGS')
  return {
    qualityScore: activeRun.score ?? 0,
    gatePassRate: lineAssets.length ? passed.length / lineAssets.length * 100 : 0,
    failedAssets: lineAssets.length - passed.length,
    productionReadiness: lineAssets.reduce((sum, asset) => sum + asset.productionReadiness, 0) / Math.max(1, lineAssets.length),
    p90Duration: productLine === 'H' ? 184 : productLine === 'P' ? 68 : 122,
    durationDelta: productLine === 'H' ? -18 : productLine === 'P' ? -31 : -9,
    regressions: productLine === 'H' ? 3 : productLine === 'P' ? 2 : 1,
    dimensionScores: activeRun.dimensionScores,
  }
}

export function compareRuns(leftId: string, rightId: string) {
  const left = runs.find((run) => run.id === leftId)
  const right = runs.find((run) => run.id === rightId)
  if (!left || !right) return { compatible: false as const, reasons: ['未找到评测批次'] }
  const checks: Array<[keyof typeof left, string]> = [
    ['productLine', '产品线不同'], ['datasetVersion', '评测集版本不同'], ['scorecardVersion', 'Scorecard 版本不同'],
    ['judgeModel', 'Judge 模型不同'], ['judgePromptVersion', 'Judge Prompt 版本不同'], ['rendererVersion', '渲染版本不同'], ['seedPolicy', '采样与 Seed 策略不同'],
  ]
  const reasons = checks.filter(([key]) => left[key] !== right[key]).map(([, label]) => label)
  if (reasons.length) return { compatible: false as const, reasons }
  const scorecard = scorecards.find((item) => item.productLine === left.productLine)!
  const dimensionDeltas = scorecard.dimensions.map((dimension) => ({ label: dimension.label, delta: (right.dimensionScores[dimension.key] ?? 0) - (left.dimensionScores[dimension.key] ?? 0) }))
  const delta = (right.score ?? 0) - (left.score ?? 0)
  const pairs = Math.min(left.completedAssets, right.completedAssets)
  return { compatible: true as const, leftWins: Math.max(0, Math.round(pairs * (0.43 - delta * 0.08))), rightWins: Math.max(0, Math.round(pairs * (0.48 + delta * 0.08))), ties: Math.round(pairs * 0.09), pairs, dimensionDeltas }
}

export function getLeaderboard(productLine: ProductLine) {
  const models: Record<ProductLine, string[]> = { H: ['Tripo H3.2 RC1', 'Tripo H3.1', 'Hitem3D 2.0', 'Hunyuan 3.0'], P: ['Tripo P2 Alpha', 'Tripo P1', 'Meshy 6', 'Hunyuan Rapid'], GENERAL: ['Tripo v3.2 RC', 'Tripo v3.1', 'Hunyuan 3.0', 'Rodin 2.5'] }
  const bases: Record<ProductLine, number[]> = { H: [1.18, 1.04, 0.91, 0.83], P: [1.16, 1.02, 0.89, 0.81], GENERAL: [1.14, 1.03, 0.94, 0.82] }
  return models[productLine].map((model, index) => ({ model, tier: index < 2 ? 'Tier A' : index === 2 ? 'Tier B' : 'Tier C', matches: 720 - index * 84, btScore: bases[productLine][index], ciLow: bases[productLine][index] - (0.05 + index * 0.01), ciHigh: bases[productLine][index] + (0.05 + index * 0.01), gatePass: 96.1 - index * 3.7, production: productLine === 'H' ? 8.2 - index * 0.35 : 8.8 - index * 0.42, p90: productLine === 'H' ? 168 + index * 22 : 61 + index * 17 }))
}
