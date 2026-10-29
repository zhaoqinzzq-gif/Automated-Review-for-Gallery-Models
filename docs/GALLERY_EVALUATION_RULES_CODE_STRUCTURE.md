# Gen3D 展示库评判规则：真实代码结构版

## 1. 判定管线与模块

2026-10-12 新增主输入图辅助设计判断。当前规则概述见 [输入图辅助评分规则](REFERENCE_AWARE_SCORING_RULES.md)；下文旧版数值推导还需结合新规则的设计意图证据分支理解。新代码入口为 `galleryReference.ts` 与 `src/referencePolicy.ts`。材质标签不再自动压低完整度分，材质低信息量指标不能单独生成硬拒绝标签。

```text
名称/文件名 → 主输入图（设计意图）与七视角截图（实际结果）
→ 文件内贴图/材质/UV事实 → 人工校准案例
→ 先区分已保留设计、确认缺陷、未决意图
→ 五维诊断评分（权重不变） → 服务端事实收口
→ AI原始完整性门槛与结论 → 二次机筛 → PASS/REVIEW/REJECT
```

| 模块 | 影响最终判定的职责 |
|---|---|
| `vite.config.ts` | 名称清洗、类型推断、文件事实、AI 提示词、JSON Schema、结果规范化 |
| `src/modelViews.ts` | 定义七个证据视角 |
| `src/modelEvidenceRenderer.ts` | 构图、视角、类型化特写、截图输出 |
| `src/aiGalleryJudge.ts` | 截图校验、重试、组织 AI 请求 |
| `src/galleryEvaluation.ts` | 数据结构、问题分类、五项评分、完整性门槛、AI 原始结论 |
| `src/postScreening.ts` | 最终二次机筛、硬拒绝、PASS 收紧、例外和兼容修正 |
| `src/calibrationCases.ts` | 人工校准案例筛选与输入 |

## 2. 模型语义与类型

`toPrompt(fileName)` 去掉扩展名，将 `+`、`_`、`-` 替换为空格并合并空格，得到模型名称。AI 同时收到名称、原文件名、视觉类型和七张截图，因此具体主体与部件语义由文字线索和实际外观共同形成。

`inferVisual(fileName)` 按以下顺序匹配，先命中者生效：

1. `vehicle`
2. `character`
3. `hard-surface`
4. `organic`
5. 未命中为 `prop`

类型用于调整观察重点，不直接决定分数。没有参考图时，AI 用 `designIntentAmbiguity` 表示异常可能属于原设计的程度。明确破损不得用高歧义豁免；证据无法确认时进入 REVIEW。

## 3. 截图证据

### 3.1 七个固定视角

```ts
['hero', 'front', 'left', 'right', 'back', 'detail', 'focus']
```

| 视角 | 规则用途 |
|---|---|
| `hero` | Gallery 第一印象、整体轮廓、构图和吸引力 |
| `front` | 正面结构、脸或主要特征、贴图位置 |
| `left/right` | 侧面轮廓、附件连接连续性 |
| `back` | 背面完成度、隐藏崩坏、贴图延续 |
| `detail` | 贴图清晰度、纹理与网格/部件边界对齐 |
| `focus` | 脸部、关键表面或类型优先区域特写 |

AI 使用全部七张截图作为评分证据。

### 3.2 图像规格和校验

- 输出 `720 × 460` JPEG，质量参数 `0.9`；
- 每张必须是 JPEG Data URL；
- 最小宽 `640`、高 `400`；
- 检查平均亮度与亮度标准差，黑屏、空白或上下文丢失视为失败；
- 失败后约 `300 ms` 重试一次，第二次失败则本次测评失败。

### 3.3 构图和类型化特写

模型按包围盒居中、按包围球自动计算相机距离。`front/back/left/right` 为标准环绕方位，`hero` 为前上方展示角度，`detail/focus` 为近景，`focus` 使用更窄视野。

| 类型 | `detail/focus` 重点 |
|---|---|
| `character` | 头脸、眼睛、五官和上半身 |
| `organic` | 头部或主要识别器官 |
| `vehicle` | 主体中心、车头或驾驶舱 |
| `hard-surface` | 面甲、面板、武器、关节、核心和推进器 |
| `prop` | 主要展示面、符号、结构边界和功能部件 |

截图证据必须在统一、中性、可重复的条件下生成。

## 4. AI 实际输入与客观事实

AI 接收：七张截图、名称、类型、原文件名、贴图图像数量、材质数量、含 UV 的网格数量、相关人工校准案例，以及固定问题分类和业务规则。

贴图资源事实来自文件内部记录：

```ts
textureCount = json.images?.length ?? 0
hasTextureResources = textureCount > 0
```

服务端规范化强制执行：

```ts
evaluation.hasTexture = hasTextureResources
evaluation.textureEffectiveness.applicable = hasTextureResources
```

因此“是否含贴图资源”不由截图猜测。有贴图不等于贴图有效；模糊、错位、损坏、占位或无意义纹理仍由视觉规则处罚。无贴图资源通常进入 REVIEW；若主输入图明确支持简化材质且模型正确保留清晰色块和语义分区，可不因“资源缺失”这一事实单独降级，但不豁免其他质量门槛。

## 5. 问题证据 Schema

### 5.1 固定分类

结构与几何：

```text
component_missing, component_disconnected, component_floating,
component_intersection, shape_deformation, proportion_failure,
surface_breakage, surface_faceting, normal_shading_failure
```

贴图与材质：

```text
texture_missing, texture_projection_damage, texture_misalignment,
texture_stretch, texture_blur, texture_seam, texture_placeholder,
material_discontinuity
```

多视角：

```text
view_inconsistency, backside_incomplete,
component_visibility_instability, detail_coverage_imbalance
```

语义：

```text
feature_unreadable, feature_malformed, identity_loss,
design_intent_uncertain
```

### 5.2 每个问题字段

```ts
interface GalleryIssueEvidence {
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
```

数值范围均为 `0..1`。`affectedArea` 相对于相关可见区域；`readabilityLoss` 表示关键特征可读性损失；`multiviewPersistence` 表示跨视角持续性；`semanticDamage` 只在主体或关键特征语义被改变、破坏或无法识别时为真。

问题影响函数：

```text
issueImpact = severity × (
  affectedArea × 0.45
  + multiviewPersistence × 0.35
  + readabilityLoss × 0.20
)
```

## 6. 悬浮、分离与穿插

核心不按轻重，而按连接语义：

```text
应该连接但已分离/漂浮 → REJECT
应该独立悬浮且语义完整 → 不作为断件
无法确认设计意图 → REVIEW，禁止 PASS
明确错误穿插 → REJECT
```

`component_floating` 必须输出：

```text
intentional_design + should_float
detached_defect + should_connect
uncertain + unknown
```

魔法卡牌、法术球、光环、符文、无人机、浮游炮、环绕武器等，若自身语义完整、与主题构图一致且无语义损伤，即使没有可见连接器，也可按设计悬浮。该结论只免除断件处罚，不豁免其他问题。

旧结果兼容分类优先级：明确 `detached_defect/should_connect` 为缺陷；明确 `intentional_design/should_float` 为设计；新字段缺失时仅在描述命中设计悬浮语义、无语义损伤、面积不超过 `0.12`、可读性损失不超过 `0.20` 时识别为设计；无法确认则 REVIEW；其他默认视为缺陷。

## 7. 五项诊断评分

| key | 中文 | 权重 | 职责 |
|---|---:|---:|---|
| `contour` | 轮廓 | 18% | 外形完整、无异常碎片或尖刺、完整入镜 |
| `shape` | 形体 | 24% | 变形、穿插、破洞、错误漂浮、比例和关键结构 |
| `surface` | 表面 | 17% | 几何连续性、面片化、法线和着色稳定性 |
| `material` | 材质 | 25% | 材质/颜色区分、明暗、高光和外观贡献 |
| `multiview` | 完整度 | 16% | 正侧背完成度、稳定性、细节和材质覆盖均衡 |

职责隔离：纯贴图错位、模糊和无意义细节主要进入 `textureEffectiveness`；纹理繁忙不能抬高 `surface`；不能降低 `shape/contour` 代替纯贴图问题。五项分用于解释和二筛，不是保留概率的机械平均。

## 8. 材质信息等级

材质等级为 `rich_effective`、`stylized_effective`、`stylized_limited`、`weak_monochrome`、`missing_or_damaged`。

| 等级 | 代码含义 |
|---|---|
| `rich_effective` | 材质充分支持结构、语义区分和可读展示；有限配色也可属于此类 |
| `stylized_effective` | 简洁或图形化，但清晰、对齐、结构对应、语义有效，可正常参与 PASS |
| `stylized_limited` | 风格意图成立，但重要结构或语义支持确实不足 |
| `weak_monochrome` | 低信息量统一覆盖，部件融合或关键结构不可读；问题是信息弱，不是颜色少 |
| `missing_or_damaged` | 贴图缺失、占位、损坏或关键区域缺图 |

材质证据字段为 `semanticSeparation`、`surfaceInformation`、`styleIntent`、`textureContribution`，均为 `0..1`。

旧 `stylized_limited` 满足以下条件时按有效风格化材质处理：

```text
styleIntent >= 0.65
AND semanticSeparation >= 0.65
AND (surfaceInformation >= 0.55 OR textureContribution >= 0.45)
```

有限配色政策：黑色枪械、白色雕塑、灰色岩石生物、卡通色块不因颜色数量少受罚。单一主色、缺少微观噪点、非写实风格不能单独触发 REVIEW。只处罚真实信息损失：部件融合、关键结构消失、默认统一覆盖、结构对应弱或语义区分不足。

`weak_monochrome` 仍代表低信息量且影响可读性的统一覆盖。无贴图资源不再单独等同于材质损坏：有主输入图支持简化材质并确认实现一致时，按实际表现判断；没有这样的证据时进入 REVIEW。材质表达硬标签的规则意图为：

```text
styleIntent < 0.55
AND (semanticSeparation < 0.40 OR surfaceInformation < 0.45)
AND textureContribution < 0.20
→ gallery_material_expression_reject
```

服务端规范化还会把上述“材质表达不足”从 `stylized_limited` 改写为 `weak_monochrome`，并将 `material` 分封顶为 `0.35`。有贴图且 `missing_or_damaged` 时也执行同一材质分封顶。

## 9. 贴图有效性

字段为：`applicable`、`alignmentAccuracy`、`keyRegionClarity`、`detailSpecificity`、`ambiguousDetailCoverage`、`structureCorrespondence`、`semanticDamage`、`keyRegions`、`rationale`。

REVIEW：任一成立。

```text
keyRegionClarity < 0.70
detailSpecificity < 0.65
alignmentAccuracy < 0.75
structureCorrespondence < 0.70
ambiguousDetailCoverage > 0.30
```

REJECT：`semanticDamage=true`，或 `keyRegionClarity < 0.45`，或 `alignmentAccuracy < 0.50`，或 `ambiguousDetailCoverage > 0.60`；也包括以下四项中至少两项成立：

```text
keyRegionClarity < 0.55
alignmentAccuracy < 0.60
detailSpecificity < 0.50
structureCorrespondence < 0.55
```

关键区域随类型变化。角色看脸、眼睛、五官和服装标识；机甲/硬表面看面甲、装甲、武器、关节、核心、推进器和标识；载具看车头、驾驶舱、灯具、轮组和面板；有机体看头部、眼睛、口器、关节和表面分区；道具看主展示面、文字、符号和功能部件。

角色明确的脸部/眼睛模糊、五官贴图错位、眼睛落在错误表面不得 PASS。机甲关键识别部位因模糊或含糊细节而不可读时不得 PASS。

## 10. AI 原始完整性门槛

`evaluateIntegrityGates()` 生成 `mesh`、`texture`、`semantic`、`multiview`，每项状态为 `pass/review/fail`。

### 10.1 Mesh

FAIL 包括无 Mesh/渲染失败、明确分离、错误漂浮、错误穿插，以及结构问题满足：单项 `severity >= 0.75` 且 `affectedArea >= 0.20` 或 `multiviewPersistence >= 0.55`；或至少两个明确结构问题且累计 `issueImpact >= 0.48`。疑似设计或任一结构问题 `severity >= 0.50` 时 REVIEW。

服务端还为分离/非设计悬浮生成兼容硬标签：低设计歧义的问题若 `severity >= 0.78`，或 `severity >= 0.65` 且面积 `>=0.12` 或持续性 `>=0.70`，或至少两个问题 `severity >=0.45`，标记为严重；单项 `severity >=0.28` 且持续性 `>=0.45` 或面积 `>=0.03` 标记为需审核。最终二筛仍按“明确应连接却分离即拒绝”的业务硬规则定案。

### 10.2 Texture

FAIL 包括：`missing_or_damaged`；材质表达或关键区域缺图硬标签；严重贴图问题 `severity >= 0.72` 且 `affectedArea >= 0.20` 或 `multiviewPersistence >= 0.60`；至少两个贴图问题累计 `issueImpact >= 0.38` 且平均多视角持续性 `>= 0.60`。

REVIEW 包括：无贴图资源且没有输入图支持的简化材质证据；`weak_monochrome`；非有效的 `stylized_limited`；任一局部贴图问题 `severity >= 0.45`；以及无法区分设计意图和生成缺陷的具体异常。

### 10.3 Semantic

FAIL：存在设计歧义低于 `0.50` 的严重语义问题，并满足代码的严重度、可读性损失、影响面积或多视角持续性条件。REVIEW：语义问题 `designIntentAmbiguity >= 0.50`。

### 10.4 Multiview

FAIL：硬标签，或 `view_inconsistency` 同时满足 `severity >= 0.72` 和 `multiviewPersistence >= 0.55`。REVIEW：任一多视角问题 `severity >= 0.50`。

## 11. AI 原始资格结论

```ts
if (!meshOk) INVALID
else if (任一 integrityGate == fail) REJECT
else if (任一 integrityGate == review || decisionConfidence < 0.65) REVIEW
else if (retentionProbability < 0.55) REJECT
else if (retentionProbability < 0.70) REVIEW
else PASS
```

`retentionProbability` 是专业策展人员按本规则保留模型进入人工二阶段的概率，不是五项分平均值。`visualScore` 是可见技术质量，`appealScore` 是风格一致性、第一印象、独特性和展示价值，`decisionConfidence` 是证据充分与明确程度。

服务端收口：REJECT 概率最高 `0.29`，REVIEW 最高 `0.69`，INVALID 为 `0`。Gate 和 Grade 是兼容字段，不参与最终二筛。

## 12. 二次机筛最终规则

关键分只读取 `shape`、`surface`、`material`、`multiview`。`contour` 不参与固定阈值，但仍参与 AI 诊断。

### 12.1 真实执行优先级

1. AI 原始 `INVALID` → REJECT；
2. 贴图有效性达到 REJECT → REJECT；
3. AI 原始 REJECT 通常保留；只有旧贴图事实冲突、仅设计悬浮导致拒绝、仅可审核材质限制可继续修正；
4. 明确分离、错误穿插、错误漂浮 → REJECT；
5. 关键外观失败或关键硬标签 → REJECT；
6. 四项关键分达到拒绝门槛 → REJECT，浮雕窄例外可降为 REVIEW；
7. AI 原始 PASS 达到收紧门槛 → REVIEW；
8. 贴图有效性达到 REVIEW → REVIEW；
9. 悬浮意图不确定 → REVIEW；
10. 仅设计悬浮导致的旧 REJECT → REVIEW；
11. 仅可审核材质限制 → REVIEW；
12. 旧结果贴图事实冲突 → REVIEW；
13. 无贴图资源且没有设计意图证据、`weak_monochrome`、非有效 `stylized_limited` → REVIEW；有证据支持简化材质时不因资源事实单独降级；
14. 否则保留 AI 原始结论，包括未触发其他条件的浮雕/正面展示模型。

### 12.2 分数门槛

拒绝：任意一项 `< 0.65`，或至少两项 `< 0.72`。仅对 AI 原始 PASS 的收紧：任意一项 `< 0.80`，或至少两项 `< 0.85`，则降为 REVIEW。

### 12.3 关键外观直接拒绝

类别为 `identity_loss`、`feature_malformed`、`feature_unreadable`、`texture_projection_damage`、`texture_misalignment`，并满足：

```text
designIntentAmbiguity < 0.50
AND (semanticDamage OR readabilityLoss >= 0.45 OR severity >= 0.68)
```

硬标签为 `face_blur_reject`、`front_large_blur_reject`、`key_region_texture_damage_reject`、`missing_texture_regions_reject`、`normal_shading_error_reject`。

### 12.4 浮雕窄例外

浮雕/正面展示类型本身不触发 REVIEW。仅当 `showcaseProfile=relief_or_front_facing`、`0.55 <= multiview < 0.65`、`shape >= 0.65`、`surface >= 0.65`、`material >= 0.65`，且没有 `backside_incomplete` 时，原本由多视角完整度低分触发的分数拒绝可降为 REVIEW。该例外用于避免正面展示属性造成的误拒绝，不豁免断件、错误漂浮、错误穿插或关键贴图损坏。

### 12.5 旧结果兼容

- 文件事实有贴图但旧 AI `hasTexture=false`：材质关键分临时抬到至少 `0.80`，排除无贴图误判，并最终进入 REVIEW；
- 旧结果缺少 `textureEffectiveness`：视为不适用，不追溯新增阈值；
- 旧悬浮结果缺新语义字段：仅做窄范围语义兼容；
- 旧 `stylized_limited` 满足有效风格化公式时不再按弱材质处罚。

## 13. 人工校准案例

只有包含人工评分或人工问题标签的记录可用。相关性：同问题标签 `+6`，同视觉类型 `+4`，同文件名 `+2`，名称包含关系 `+1`；同分时优先较新案例。当前模型自身案例被排除。客户端通常最多 6 条，服务端最多 8 条。案例不能覆盖文件客观事实和二筛硬规则。

## 14. 不参与最终保留判断的字段

动画兼容性不改变保留概率；Gate 和 Grade 是兼容展示字段；`metrics` 是解释性视觉估算；页面显示哪些截图不改变 AI 实际使用的七视角证据。

## 15. 规则适用原则

所有完成 AI 测评的模型均进入同一套二次机筛。客观文件事实优先；问题机制跨类型统一；结构、材质、贴图有效性职责分离；硬失败不可被其他高分补偿；不确定问题进入 REVIEW；颜色数量本身不构成质量缺陷。
