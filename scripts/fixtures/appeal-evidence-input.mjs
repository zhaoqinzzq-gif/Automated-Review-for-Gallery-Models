import {appealWeights} from '../../src/appealFormula.ts'
const keys=Object.keys(appealWeights)
export function fixture({value=1,issues=[]}={}) {
  const frames=[{id:'global-front',targetId:'whole-model',screenshot:{status:'ready',detail:'data:image/jpeg;base64,AAAA',baseColor:'color',geometry:'geometry',normalOnly:'normal',note:'visible'}}]
  const findings=issues.map((o,i)=>({findingId:'f'+i,status:'confirmed',targetId:'target'+i,frameId:'frame'+i,region:'visible '+i,summary:'visible defect '+i,evidence:'visible edge disruption',category:'texture_blur',dimension:'material',impact:'moderate',comparison:'baseColor',...o}))
  const assessment={materialAssessment:{designSupported:true,reason:'reference supports style'},findingAssessments:findings.map(f=>({findingId:f.findingId,groupId:f.groupId??f.findingId,disposition:'defect',importance:'secondary',impact:'repair',display:'key_detail',confidence:.9,reason:'actual visible defect',...f.assessment})),coverageAssessments:[],candidateAssessments:[],cumulativeDamage:{unacceptable:false,findingIds:[],reason:''}}
  const targets=findings.map(f=>({id:f.targetId,kind:f.targetKind??'other',screenshot:{status:'ready',detail:'actual'},applicability:'visible'}))
  findings.forEach(f=>frames.push({id:f.frameId,targetId:f.targetId,screenshot:{status:'ready',detail:'actual',baseColor:'color',geometry:'geometry',normalOnly:'normal',note:'proof'}}))
  const raw={dimensions:Object.fromEntries(keys.map(k=>[k,value])),appealPenaltyFacts:findings.map(f=>({findingId:f.findingId,kind:f.kind??'texture_blur',frameId:f.frameId,reason:'observed subtype'}))}
  const context={version:'2026-10-22-material-appeal-policy-v4.2',asset:{triangleCount:100000,meshCount:1,textureCount:1,profile:'standard'},geometry:{candidates:[]},materialResources:{status:'ready',surfaceCount:1,colorTextureCount:1,texturedSurfaces:1,explicitColorSurfaces:0,vertexColorSurfaces:0,uncoloredSurfaces:0,undefinedColorSurfaces:0,brokenColorSurfaces:0,missingUvSurfaces:0,unresolvedReferences:0}}
  return {raw,context,findings,assessment,frames,targets}
}
