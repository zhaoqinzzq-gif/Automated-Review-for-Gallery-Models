# 当前公开源码规则入口（2026-12-08）

本次是源码同步，当前规则标识不是新发明的版本号：

| 内容 | 当前实现 |
| --- | --- |
| 展示吸引力 | `2026-11-06-evidence-appeal-v6` |
| 蒙皮健康 | `2026-10-29-skin-health-100-v1` |
| 组件兼容版本 | `1.6.0` |

## 证据驱动的量化扣分

- `src/appealFormula.ts`：五维加权基础分、证据校验、扣分归并、最终分数和明细。
- `src/appealPenaltyPolicy.ts`：问题类别、轻微/一般/严重档固定扣分及硬拒绝对应规则。
- `src/assessmentPolicy.ts`、`src/asIsClassification.ts`、`src/postScreening.ts`：分类、准入与后处理。
- `src/AppealScoreDetails.tsx`：展示每项扣分及其证据引用。

基础分权重为轮廓 0.20、形体 0.24、表面 0.20、材质 0.18、多视角完整度 0.18。
最终展示吸引力按实现将基础分减去固定扣分后限制在 0～1。硬拒绝和准入判断不能被高分覆盖。
AI 保留视觉观察职责；固定扣分金额由程序决定。此机制不意味着视觉判断完全客观化。

## 独立蒙皮健康评分

- `src/skinHealthScore.ts`：未绑定顶点、权重未归一化、影响骨骼超限、孤立骨骼四项健康指标。
- `src/skinWeightPolicy.ts`：启用百分制和 95 分合格门槛，分类按规则最多降一级。
- `src/skinWeightAudit.ts`、`src/gltfSkinAudit.ts`、`src/fbxSkinAudit.ts`：源模型数据审计。

## 历史文档与结果

带 v2/v4 或早期日期的说明保留为演进记录，不应替代 v6 源码。
旧测评不会因源码同步自动重算。本仓库不包含真实模型、报告、截图或计时记录。
