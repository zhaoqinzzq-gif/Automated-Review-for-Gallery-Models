import { mergeOutlineObservations, outlineFindings } from './outlineObservation'
import { appealFormulaVersion, calculateEvidenceAppeal } from './appealFormula'
import { agentFetch } from './agentApi'
import type { AiGalleryJudgeInput, AiGalleryJudgeResult } from './aiGalleryJudge'
import { appendGeometryTargets, identifyFindings, completePolicyEvaluation, validateDecisionAssessment } from './assessmentPolicy'
import { createObservationBudget, claimObservationRequest, observationLimits, observationBudgetVersion, observationTransportTimeoutMs } from './observationBudget'
import { parseFocusedPlan } from './focusedReview'
import { inspectEfficientRegions } from './efficientReviewClient'
import { inspectionTargetToIssue, type LocalInspectionEvidence, type CameraAdjustment } from './localInspection'
import { createIssueEvidenceImages, createComputedInspectionImages, createAdjustedInspectionImages, relightInspectionImages } from './modelEvidenceRenderer'
import { toGalleryEvaluation, type InspectionFrame, type ObservationTrace } from './autonomousReview'
import { readObservationScores } from './autonomousScoring'
import type { ModelView } from './modelViews'
import type { IssueScreenshot } from './issueEvidence'

/** One budget across the actual production path. No standalone visibility stage/retries. */
export async function runBoundedReview(input: AiGalleryJudgeInput, images: Record<string,string>, screenshots: Partial<Record<ModelView, IssueScreenshot>>): Promise<AiGalleryJudgeResult> {
  const budget = createObservationBudget()
  const request = async (body: Record<string, unknown>) => {
    const stage = String(body.stage)
    const target = body.target as { id?: string; geometryCandidateId?: string } | undefined
    const pool = stage === 'focused_plan' ? 'planning' : stage === 'score' ? 'scoring' : target?.geometryCandidateId ? 'opening' : 'normal'
    const log = claimObservationRequest(budget, pool, stage, target?.id)
    try {
      const response = await agentFetch('/api/inspect-asset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(observationTransportTimeoutMs), body: JSON.stringify({ model: input.judgeModel, fileName: input.fileName, policyContext: input.policyContext, ...body, boundedReview: observationBudgetVersion }) })
      const payload = await response.json()
      if (!response.ok || !payload.ok) throw Error(payload.error || '本次观察请求失败')
      log.status = 'success'; return payload
    } catch (error) { log.status = 'error'; log.message = error instanceof Error ? error.message : '请求失败'; throw error }
  }
  const globalImages = Object.entries(images).map(([view,imageDataUrl])=>({view,imageDataUrl}))
  const globalFrames: InspectionFrame[] = Object.entries(screenshots).map(([view,screenshot])=>({id:'global-'+view,targetId:'whole-model',screenshot}))
  input.onProgress?.('观察模型整体')
  const planned = await request({stage:'focused_plan',images:globalImages,visual:input.visual})
  const plan = parseFocusedPlan(planned.result,globalFrames,input.visual)
  const targets = appendGeometryTargets(plan.targets.slice(0,observationLimits.normalTargets),input.policyContext)
  const ordinary = targets.filter(t=>!t.geometryCandidateId)
  const openings = targets.filter(t=>t.geometryCandidateId).slice(0,2)
  const move = async (target:LocalInspectionEvidence,adjustment:CameraAdjustment) => {
    const result = await createAdjustedInspectionImages(input.modelUrl,[{...target,finding:{id:target.id,result:'uncertain',issueIndex:-1,textureObservation:'',geometryObservation:'',correspondenceObservation:'',rationale:adjustment.reason,cameraAdjustment:adjustment}}],input.onProgress)
    if(result[0].alternateScreenshot?.status!=='ready')throw Error(result[0].adjustmentNote||'本地机位未产生有效图像')
    return result[0].alternateScreenshot
  }
  const capture = async (group: typeof targets) => {
    if(!group.length)return []
    const captured=await createIssueEvidenceImages(input.modelUrl,input.visual,group.map(inspectionTargetToIssue),images,'inspection')
    return createComputedInspectionImages(input.modelUrl,input.visual,group.map((target,i)=>({...target,screenshot:captured[i].screenshot})),input.onProgress)
  }
  // Critical part requests finish first. Openings can never consume their allowance.
  const inspected = await inspectEfficientRegions(await capture(ordinary),{outlineObservations:plan.outlineObservations,request,move,onProgress:input.onProgress,maxRoundsPerTarget:2,maxRequests:8,relight:async s=>(await relightInspectionImages(input.modelUrl,[s]))[0]})
  if (openings.length) input.onProgress?.('检查局部结构')
  const inspectedOpenings = await inspectEfficientRegions(await capture(openings),{outlineObservations:mergeOutlineObservations(plan.outlineObservations??[],inspected.outlineObservations??[]),request,move,onProgress:input.onProgress,maxRoundsPerTarget:2,maxRequests:2,relight:async s=>(await relightInspectionImages(input.modelUrl,[s]))[0]})
  const local=[...inspected.local,...inspectedOpenings.local]
  const frames=[...globalFrames,...inspected.frames,...inspectedOpenings.frames]
  const traces:ObservationTrace[]=[{targetId:'whole-model',region:'全局已见外观',status:'completed',steps:[{frameId:'global-hero',analysis:plan.summary}]},...inspected.traces,...inspectedOpenings.traces]
  const outlineObservations=mergeOutlineObservations(plan.outlineObservations??[],inspected.outlineObservations??[],inspectedOpenings.outlineObservations??[])
  const findings=identifyFindings([...plan.globalFindings,...inspected.findings,...inspectedOpenings.findings,...outlineFindings(outlineObservations,frames)])
  input.onProgress?.('汇总测评结果')
  const scored=await request({stage:'score',appealFormulaVersion,appealEvidenceFrames:frames.filter(f=>f.screenshot.status==='ready').map(f=>({id:f.id,targetId:f.targetId})),findings,traces,images:globalImages,coverageEvidence:local.map(t=>({id:t.id,kind:t.kind,region:t.region,visibilityReview:t.visibilityReview,computedView:t.computedView}))})
  let evaluation=toGalleryEvaluation({...scored.result,findings},frames,traces,local,(input.textureCount??0)>0)
  evaluation.outlineObservations=outlineObservations
  evaluation.headAssessments=plan.headAssessments
  evaluation.subjectComposition=plan.subjectComposition
  evaluation.materialResources=input.materialResources
  if(!input.policyContext)throw Error('缺少本地检查上下文，不能生成可追溯吸引力')
  const rawScores=readObservationScores(scored.result)
  const assessment=validateDecisionAssessment(scored.result,findings,traces,input.policyContext)
  const breakdown=calculateEvidenceAppeal({raw:scored.result,findings,assessment,context:input.policyContext,frames,targets:local,outlineObservations})
  for(const frame of breakdown.evidenceFrames)frame.screenshot.modelUrl=input.modelUrl
  evaluation={...evaluation,appealScoreBreakdown:breakdown}
  evaluation=completePolicyEvaluation(evaluation,scored.result,input.policyContext,findings,traces,{...rawScores,appealScore:breakdown.finalScore})
  evaluation={...evaluation,observationBudget:budget,autonomousReview:{...evaluation.autonomousReview!,strategy:'efficient',message:'已按限次规则完成本轮已见质量判断；未观察范围不作推断。'},referenceImage:scored.reference}
  for(const t of evaluation.localReview?.targets??[])if(t.screenshot)t.screenshot.modelUrl=input.modelUrl
  for(const entry of [...evaluation.issues,...(evaluation.autonomousReview?.concerns??[])])if(entry.screenshot)entry.screenshot.modelUrl=input.modelUrl
  return {evaluation,model:scored.model}
}
