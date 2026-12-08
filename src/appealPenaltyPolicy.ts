import type { GalleryIssueCategory } from './galleryEvaluation.ts'

export type PenaltySeverity = 'minor' | 'moderate' | 'major'
/** Fixed policy values, not estimates returned by AI. Existing applicable minimum amounts never decrease; missing cosmetic tiers cost 2-4 points. */
export const appealPenaltyTiers = {
  multiview_subject_duplication: { label:'多视图主体重复（设定图布局误生成）', values:[.40,.40,.40], codes:['multiview_subject_duplication_confirmed','multiview_subject_duplication_confirmed','multiview_subject_duplication_confirmed'], categories:['multiview_subject_duplication'] },
  key_texture_damage: { label:'重点区域贴图损伤', values:[0.08,0.12,0.5], codes:['key_region_texture_damage_minor','key_region_texture_damage_review','key_region_texture_damage_reject'], categories:['texture_projection_damage','texture_misalignment','texture_blur','texture_stretch','texture_missing','texture_placeholder','material_discontinuity'] },
  projection_damage: { label:'贴图投射损伤', values:[0.04,0.08,0.3], codes:['texture_projection_damage_minor','texture_projection_damage_review','texture_projection_damage_major'], categories:['texture_projection_damage'] },
  texture_misalignment: { label:'贴图错位', values:[.02,.04,0.3], codes:['texture_misalignment_minor','texture_misalignment_review','texture_misalignment_major'], categories:['texture_misalignment'] },
  texture_blur: { label:'贴图模糊', values:[0.04,0.08,0.25], codes:['texture_blur_minor','texture_blur_review','texture_blur_major'], categories:['texture_blur'] },
  texture_stretch: { label:'贴图拉伸', values:[0.04,0.08,0.25], codes:['texture_stretch_minor','texture_stretch_review','texture_stretch_major'], categories:['texture_stretch'] },
  texture_seam: { label:'纹理接缝', values:[0.03,0.06,0.2], codes:['texture_seam_minor','texture_seam_review','texture_seam_major'], categories:['texture_seam'] },
  surface_faceting: { label:'非设计性表面折面', values:[0.04,0.07,0.2], codes:['surface_faceting_minor','surface_faceting_review','surface_faceting_major'], categories:['surface_faceting'] },
  shape_intersection: { label:'不合理形体穿插', values:[0.04,0.08,0.4], codes:['shape_intersection_minor','shape_intersection_review','shape_intersection_major'], categories:['component_intersection'] },
  floating_component: { label:'非设计性悬浮部件', values:[0.04,0.08,0.4], codes:['floating_component_minor','floating_component_review','floating_component_major'], categories:['component_floating','component_disconnected'] },
  hole_or_open_boundary: { label:'可见破洞或开放边界损伤', values:[0.04,0.09,0.45], codes:['hole_or_open_boundary_minor','hole_or_open_boundary_review','hole_or_open_boundary_major'], categories:['surface_breakage'] },
  silhouette_fragment: { label:'轮廓碎片', values:[0.05,0.09,0.45], codes:['silhouette_fragment_minor','silhouette_fragment_review','silhouette_fragment_major'], categories:['component_missing','component_disconnected','surface_breakage'] },
  silhouette_break: { label:'轮廓断裂', values:[0.05,0.1,0.5], codes:['silhouette_break_minor','silhouette_break_review','silhouette_break_major'], categories:['component_missing','component_disconnected','surface_breakage'] },
  back_detail_drop: { label:'背面不完整或细节衰减', values:[0.03,0.06,0.3], codes:['back_detail_drop_minor','back_detail_drop_review','back_detail_drop_major'], categories:['backside_incomplete','detail_coverage_imbalance'] },
  component_missing: { label:'部件缺失', values:[.03,.08,0.5], codes:['component_missing_minor','component_missing_review','component_missing_major'], categories:['component_missing'] },
  component_disconnected: { label:'部件断连', values:[.03,.07,0.5], codes:['component_disconnected_minor','component_disconnected_review','component_disconnected_major'], categories:['component_disconnected'] },
  shape_deformation: { label:'局部形变或表面不平整', values:[.02,.05,0.4], codes:['shape_deformation_minor','shape_deformation_review','shape_deformation_major'], categories:['shape_deformation'] },
  proportion_failure: { label:'非设计性比例异常', values:[.02,.06,0.4], codes:['proportion_failure_minor','proportion_failure_review','proportion_failure_major'], categories:['proportion_failure'] },
  texture_missing: { label:'局部颜色贴图缺失', values:[.03,.06,0.35], codes:['texture_missing_minor','texture_missing_review','texture_missing_major'], categories:['texture_missing'] },
  texture_placeholder: { label:'占位或无效贴图表现', values:[.03,.08,0.4], codes:['texture_placeholder_minor','texture_placeholder_review','texture_placeholder_major'], categories:['texture_placeholder'] },
  material_discontinuity: { label:'非设计性材质断层', values:[.02,.04,0.3], codes:['material_discontinuity_minor','material_discontinuity_review','material_discontinuity_major'], categories:['material_discontinuity'] },
  normal_shading_error: { label:'法线或着色异常', values:[.02,.06,0.4], codes:['normal_shading_error_minor','normal_shading_error_review','normal_shading_error_reject'], categories:['normal_shading_failure'] },
  black_surface: { label:'异常黑面', values:[.02,.06,0.45], codes:['black_surface_minor','black_surface_review','black_surface_reject'], categories:['normal_shading_failure','material_discontinuity'] },
  face_blur: { label:'脸部模糊', values:[0.04,0.1,0.55], codes:['face_blur_minor','face_blur_review','face_blur_reject'], categories:['texture_blur','feature_unreadable'] },
  front_large_blur: { label:'正面大面积模糊', values:[0.04,0.1,0.5], codes:['front_large_blur_minor','front_large_blur_review','front_large_blur_reject'], categories:['texture_blur'] },
  missing_texture_regions: { label:'关键区域贴图缺失', values:[0.08,0.12,0.5], codes:['missing_texture_regions_minor','missing_texture_regions_review','missing_texture_regions_reject'], categories:['texture_missing'] },
  view_inconsistency: { label:'多视角不一致', values:[.03,.08,0.5], codes:['view_inconsistency_minor','view_inconsistency_review','view_inconsistency_major'], categories:['view_inconsistency'] },
  component_visibility_instability: { label:'部件跨视角异常消失或显现', values:[.03,.06,0.45], codes:['component_visibility_instability_minor','component_visibility_instability_review','component_visibility_instability_major'], categories:['component_visibility_instability'] },
  detail_coverage_imbalance: { label:'细节覆盖不均', values:[0.03,0.06,0.25], codes:['detail_coverage_imbalance_minor','detail_coverage_imbalance_review','detail_coverage_imbalance_major'], categories:['detail_coverage_imbalance'] },
  feature_unreadable: { label:'关键特征不清晰', values:[.02,.06,0.45], codes:['feature_unreadable_minor','feature_unreadable_review','feature_unreadable_major'], categories:['feature_unreadable'] },
  feature_malformed: { label:'关键特征变形', values:[.03,.08,0.5], codes:['feature_malformed_minor','feature_malformed_review','feature_malformed_major'], categories:['feature_malformed'] },
  identity_loss: { label:'主体识别特征损失', values:[.04,.10,0.55], codes:['identity_loss_minor','identity_loss_review','identity_loss_major'], categories:['identity_loss'] },
} as const
export type AppealPenaltyKind = keyof typeof appealPenaltyTiers
export const defaultPenaltyKinds: Record<Exclude<GalleryIssueCategory,'design_intent_uncertain'>, AppealPenaltyKind> = {
  multiview_subject_duplication:'multiview_subject_duplication',component_missing:'component_missing',component_disconnected:'component_disconnected',component_floating:'floating_component',component_intersection:'shape_intersection',shape_deformation:'shape_deformation',proportion_failure:'proportion_failure',surface_breakage:'hole_or_open_boundary',surface_faceting:'surface_faceting',normal_shading_failure:'normal_shading_error',texture_missing:'texture_missing',texture_projection_damage:'projection_damage',texture_misalignment:'texture_misalignment',texture_stretch:'texture_stretch',texture_blur:'texture_blur',texture_seam:'texture_seam',texture_placeholder:'texture_placeholder',material_discontinuity:'material_discontinuity',view_inconsistency:'view_inconsistency',backside_incomplete:'back_detail_drop',component_visibility_instability:'component_visibility_instability',detail_coverage_imbalance:'detail_coverage_imbalance',feature_unreadable:'feature_unreadable',feature_malformed:'feature_malformed',identity_loss:'identity_loss',
}
export function defaultPenaltyKind(category:GalleryIssueCategory):AppealPenaltyKind|undefined {return category==='design_intent_uncertain'?undefined:defaultPenaltyKinds[category]}
const severityNames=['轻微','一般','严重'] as const
export const appealPenaltyRules:Record<string,{label:string;points:number}> = Object.fromEntries(Object.values(appealPenaltyTiers).flatMap(rule=>rule.codes.map((code,i)=>[code,{label:severityNames[i]+rule.label,points:rule.values[i]}])))
appealPenaltyRules.multiview_subject_duplication_confirmed={label:'多视图主体重复（确认后固定扣分）',points:.40}
export const minimumHardRejectDeduction=.40
for(const [kind,rule]of Object.entries(appealPenaltyTiers))appealPenaltyRules[kind+'_hard_reject']={label:'硬拒绝：'+rule.label,points:Math.max(rule.values[2],minimumHardRejectDeduction)}
appealPenaltyRules.cumulative_damage_hard_reject={label:'累计损伤硬拒绝最低扣分（仅补已有扣分不足部分）',points:minimumHardRejectDeduction}
appealPenaltyRules.no_texture={label:'本地确认无有效颜色表达',points:.40}
appealPenaltyRules.broken_color_resource={label:'本地确认颜色贴图损坏或缺少对应UV',points:.40}
export type AppealPenaltyCode = string
export function tieredPenalty(kind:AppealPenaltyKind,severity:PenaltySeverity) {const rule=appealPenaltyTiers[kind],i=severity==='minor'?0:severity==='moderate'?1:2;return {code:rule.codes[i],...appealPenaltyRules[rule.codes[i]]}}

export function hardRejectPenalty(kind:AppealPenaltyKind){const code=kind+'_hard_reject';return{code,...appealPenaltyRules[code]}}
