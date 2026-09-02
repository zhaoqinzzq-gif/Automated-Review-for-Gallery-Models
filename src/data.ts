import type { AssetRecord, EvaluationRun, Scorecard } from './types'

export const scorecards: Scorecard[] = [
  { id: 'score-h-v1', productLine: 'H', name: 'H 高精视觉评分卡', version: 'H-QUALITY-v1.0', dimensions: [
    { key: 'contour', label: '轮廓', weight: 20, description: '外形完整、稳定、无碎片、无异常尖刺' },
    { key: 'shape', label: '形体', weight: 25, description: '变形、穿插、破洞、漂浮组件与比例异常' },
    { key: 'surface', label: '表面', weight: 20, description: '黑面、折痕、面片化、法线异常与高光断裂' },
    { key: 'material', label: '材质', weight: 15, description: '明暗、高光、纹理、颜色与透明表现' },
    { key: 'multiview', label: '完整度', weight: 20, description: '正侧背完整、稳定、细节均衡' },
  ] },
  { id: 'score-p-v1', productLine: 'P', name: 'P 实时生产评分卡', version: 'P-PRODUCTION-v1.0', dimensions: [
    { key: 'fidelity', label: '输入忠实度', weight: 20, description: '主体轮廓、关键结构与风格' },
    { key: 'topology', label: '可用拓扑', weight: 25, description: '边流、循环与局部密度' },
    { key: 'budget', label: '性能预算', weight: 20, description: '面数、体积、材质与耗时' },
    { key: 'integrity', label: '几何完整性', weight: 15, description: '非流形、破面与穿插' },
    { key: 'uv', label: 'UV / 贴图', weight: 10, description: '利用率、接缝与重点分辨率' },
    { key: 'workflow', label: '生产效率', weight: 10, description: '拆件、绑定、LOD 与导出' },
  ] },
  { id: 'score-g-v1', productLine: 'GENERAL', name: '通用视觉评分卡', version: 'VISUAL-v2.0', dimensions: [
    { key: 'contour', label: '轮廓', weight: 20, description: '外形完整、稳定、无碎片' },
    { key: 'shape', label: '形体', weight: 25, description: '穿插、漂浮、破洞和比例异常' },
    { key: 'surface', label: '表面', weight: 20, description: '黑面、折痕、面片化与法线异常' },
    { key: 'material', label: '材质', weight: 15, description: '明暗、高光、纹理与颜色' },
    { key: 'multiview', label: '完整度', weight: 20, description: '正侧背完整与细节均衡' },
  ] },
]

export const runs: EvaluationRun[] = [
  { id: 'H-RUN-01', name: 'H Lite 正式基准', productLine: 'H', model: 'Tripo H3.1', datasetVersion: 'LITE-120-v1.0', scorecardVersion: 'H-QUALITY-v1.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'H-JUDGE-v1.2', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'completed', progress: 100, totalAssets: 360, completedAssets: 360, score: 8.42, createdAt: '2026-08-09', dimensionScores: { contour: 8.6, shape: 8.8, surface: 9.1, material: 8.7, multiview: 7.8 } },
  { id: 'H-RUN-02', name: 'H Lite 候选版本', productLine: 'H', model: 'Tripo H3.2 RC1', datasetVersion: 'LITE-120-v1.0', scorecardVersion: 'H-QUALITY-v1.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'H-JUDGE-v1.2', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'running', progress: 76, totalAssets: 360, completedAssets: 274, score: 8.58, createdAt: '2026-08-13', dimensionScores: { contour: 8.8, shape: 9.0, surface: 9.2, material: 8.9, multiview: 8.0 } },
  { id: 'H-RUN-03', name: 'Legacy 迁移批次', productLine: 'H', model: 'Tripo H3.0', datasetVersion: 'LITE-120-v0.8', scorecardVersion: 'LEGACY-5D-v0', judgeModel: 'Qwen-VL-Plus', judgePromptVersion: 'LEGACY-PROMPT-v4', rendererVersion: 'BLENDER-4.3-R1', seedPolicy: 'random / 1 sample', status: 'blocked', progress: 100, totalAssets: 120, completedAssets: 118, score: 8.16, createdAt: '2026-06-25', dimensionScores: { contour: 8.2, shape: 8.1, surface: 8.4, material: 8.0, multiview: 7.6 } },
  { id: 'P-RUN-01', name: 'P Lite 正式基准', productLine: 'P', model: 'Tripo P1', datasetVersion: 'LITE-120-v1.0', scorecardVersion: 'P-PRODUCTION-v1.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'P-JUDGE-v1.1', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'completed', progress: 100, totalAssets: 360, completedAssets: 360, score: 7.86, createdAt: '2026-08-08', dimensionScores: { fidelity: 8.0, topology: 7.3, budget: 9.2, integrity: 7.8, uv: 7.1, workflow: 8.4 } },
  { id: 'P-RUN-02', name: 'P2 拓扑实验', productLine: 'P', model: 'Tripo P2 Alpha', datasetVersion: 'LITE-120-v1.0', scorecardVersion: 'P-PRODUCTION-v1.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'P-JUDGE-v1.1', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'completed', progress: 100, totalAssets: 360, completedAssets: 360, score: 8.12, createdAt: '2026-08-12', dimensionScores: { fidelity: 8.1, topology: 8.2, budget: 8.8, integrity: 8.0, uv: 7.4, workflow: 8.6 } },
  { id: 'P-RUN-03', name: 'P Legacy 随机采样', productLine: 'P', model: 'Tripo P1 Legacy', datasetVersion: 'PROMPT-60-v0', scorecardVersion: 'VISUAL-v1.0', judgeModel: 'Qwen-VL-Plus', judgePromptVersion: 'TEXT3D-v5', rendererVersion: 'BLENDER-5.1-R1', seedPolicy: 'random / 1 sample', status: 'blocked', progress: 100, totalAssets: 60, completedAssets: 60, score: 8.42, createdAt: '2026-06-11', dimensionScores: { fidelity: 9.0, appearance: 8.5, overall: 8.4 } },
  { id: 'G-RUN-01', name: '通用视觉基准', productLine: 'GENERAL', model: 'Tripo v3.1', datasetVersion: 'VISUAL-60-v2.0', scorecardVersion: 'VISUAL-v2.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'VISUAL-JUDGE-v2.0', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'completed', progress: 100, totalAssets: 180, completedAssets: 180, score: 8.31, createdAt: '2026-08-07', dimensionScores: { contour: 8.4, shape: 8.3, surface: 8.5, material: 8.3, multiview: 8.4 } },
  { id: 'G-RUN-02', name: '通用视觉候选', productLine: 'GENERAL', model: 'Tripo v3.2 RC', datasetVersion: 'VISUAL-60-v2.0', scorecardVersion: 'VISUAL-v2.0', judgeModel: 'Qwen-VL-Max-2026-07', judgePromptVersion: 'VISUAL-JUDGE-v2.0', rendererVersion: 'BLENDER-5.1-R2', seedPolicy: '3 fixed seeds', status: 'completed', progress: 100, totalAssets: 180, completedAssets: 180, score: 8.48, createdAt: '2026-08-12', dimensionScores: { contour: 8.6, shape: 8.5, surface: 8.7, material: 8.5, multiview: 8.5 } },
]

export const assets: AssetRecord[] = [
  { id: 'H-A-014', name: 'Ornate mechanical bust', productLine: 'H', model: 'Tripo H3.1', inputType: 'T2', industry: 'C3 影视', difficulty: 'D3', visual: 'hard-surface', score: 8.8, productionReadiness: 7.4, gate: 'PASS_WITH_WARNINGS', severity: 'medium', failureTags: ['backside_detail_drop', 'texture_misalignment'], actions: ['补跑背面细节专项', '检查遮挡区域纹理投射'], description: '正面硬表面细节锐利，但背面细节密度下降，肩甲遮挡区域存在贴图漂移。', manualFixMinutes: 24 },
  { id: 'H-A-021', name: 'Cinematic female portrait', productLine: 'H', model: 'Tripo H3.1', inputType: 'T1', industry: 'C3 影视', difficulty: 'D3', visual: 'character', score: 7.6, productionReadiness: 5.8, gate: 'FAIL_GEOMETRY', severity: 'high', failureTags: ['hand_deformation', 'face_asymmetry'], actions: ['阻断正式发布', '加入人脸与手部 Golden Set'], description: '面部材质质量较高，但手指结构严重粘连，侧视角面部轮廓不对称。', manualFixMinutes: 65 },
  { id: 'H-A-035', name: 'Layered crystal relic', productLine: 'H', model: 'Tripo H3.1', inputType: 'T3', industry: 'C1 游戏', difficulty: 'D2', visual: 'prop', score: 9.1, productionReadiness: 8.7, gate: 'PASS', severity: 'low', failureTags: [], actions: ['可作为 Gallery 精选候选', '加入材质正例库'], description: '半透明材质、边缘结构和多层纹理表现稳定，各视角结构一致。', manualFixMinutes: 5 },
  { id: 'H-A-047', name: 'Ancient root guardian', productLine: 'H', model: 'Tripo H3.1', inputType: 'T2', industry: 'C3 影视', difficulty: 'D3', visual: 'organic', score: 8.2, productionReadiness: 6.9, gate: 'PASS_WITH_WARNINGS', severity: 'medium', failureTags: ['occlusion_texture_damage'], actions: ['优化枝干遮挡区域贴图', '人工确认薄结构完整性'], description: '有机体整体造型良好，但枝干交叠位置出现少量纹理破损。', manualFixMinutes: 31 },
  { id: 'P-A-008', name: 'Low-poly scout drone', productLine: 'P', model: 'Tripo P2 Alpha', inputType: 'T4', industry: 'C1 游戏', difficulty: 'D2', visual: 'hard-surface', score: 8.3, productionReadiness: 9.0, gate: 'PASS', severity: 'low', failureTags: [], actions: ['可进入实时资产管线', '生成 LOD1/LOD2 验证'], description: '轮廓保持良好，面数和材质预算合理，关键机械环结构边流清晰。', manualFixMinutes: 7 },
  { id: 'P-A-019', name: 'Stylized forest rider', productLine: 'P', model: 'Tripo P2 Alpha', inputType: 'T3', industry: 'C1 游戏', difficulty: 'D3', visual: 'character', score: 7.9, productionReadiness: 6.2, gate: 'FAIL_USABILITY', severity: 'high', failureTags: ['topology_edgeflow', 'rigging_blocked'], actions: ['阻断绑定流程', '增加肩胯关节边流规则'], description: '视觉还原尚可，但肩部与胯部拓扑无法支持稳定变形，当前不可直接绑定。', manualFixMinutes: 52 },
  { id: 'P-A-026', name: 'Compact rover vehicle', productLine: 'P', model: 'Tripo P2 Alpha', inputType: 'T2', industry: 'C1 游戏', difficulty: 'D2', visual: 'vehicle', score: 8.0, productionReadiness: 7.5, gate: 'PASS_WITH_WARNINGS', severity: 'medium', failureTags: ['round_structure_failure'], actions: ['检查车轮圆度', '调整硬表面拓扑局部密度'], description: '主体和机械结构清楚，车轮圆度轻微偏差，局部面密度不均。', manualFixMinutes: 20 },
  { id: 'P-A-041', name: 'Modular potion kit', productLine: 'P', model: 'Tripo P2 Alpha', inputType: 'T2', industry: 'C1 游戏', difficulty: 'D1', visual: 'prop', score: 8.5, productionReadiness: 8.8, gate: 'PASS', severity: 'low', failureTags: [], actions: ['可进入拆件流程', '可作为 P 系列正例'], description: '拆件边界清楚、UV 利用率高、轮廓和风格保持稳定。', manualFixMinutes: 6 },
  { id: 'G-A-003', name: 'Battle mech city scene', productLine: 'GENERAL', model: 'Tripo v3.2 RC', inputType: 'Prompt', industry: '机械', difficulty: 'D3', visual: 'hard-surface', score: 8.4, productionReadiness: 6.8, gate: 'PASS_WITH_WARNINGS', severity: 'medium', failureTags: ['scene_structure_blur'], actions: ['单独评估主体与环境', '降低背景结构权重'], description: '主体识别明确，但环境与机甲底部发生局部融合。', manualFixMinutes: 28 },
  { id: 'G-A-011', name: 'Cartoon mushroom house', productLine: 'GENERAL', model: 'Tripo v3.2 RC', inputType: 'Prompt', industry: '卡通', difficulty: 'D1', visual: 'organic', score: 9.0, productionReadiness: 8.1, gate: 'PASS', severity: 'low', failureTags: [], actions: ['可作为通用视觉正例'], description: '造型、风格和多视角一致性均表现稳定。', manualFixMinutes: 4 },
]
