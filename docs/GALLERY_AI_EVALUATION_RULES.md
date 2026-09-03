# Gen3D 展示库 AI 测评规则完整说明

**文档版本：** 2026-09-02  
**适用项目：** Gen3D Eval Control  
**适用范围：** 当前已导入模型以及未来导入并执行 AI 测评的模型  
**规则目标：** 判断模型是否适合进入 Gallery 展示库，而不是仅判断模型文件能否打开、网格是否技术有效。

---

## 1. 总体原则

系统采用四层判断结构：

1. **文件事实层**：程序直接扫描本地模型文件，获得文件格式、文件大小以及 GLB 内的网格、三角面、材质、图片贴图和 UV 信息。
2. **视觉证据层**：浏览器用统一 Three.js 渲染环境生成七张标准截图。
3. **AI 视觉测评层**：视觉模型读取截图、模型类型、名称和文件元数据，输出结构化问题证据、分数、完整性门槛和原始资格结论。
4. **二次机筛层**：本地确定性规则不修改 AI 原始字段，只根据原始证据重新归类为“通过 / 人工审核 / 拒绝”。页面栏目以二次机筛结论为准。

重要原则：

- 这是 **Gallery 展示资格筛选**，不是单纯的网格合法性测试。
- 严重结构损坏、明确断件、错误漂浮、关键贴图损坏等属于不可补偿问题，不能被高轮廓分、高吸引力或漂亮配色抵消。
- AI 负责观察和输出证据；程序负责文件事实与固定阈值。
- AI 原始结果保留，二次机筛不会回写或篡改 AI 的评分、问题证据和备注。
- 当前二次机筛规则自动适用于未来新模型，不是仅针对现有数据的一次性处理。

---

## 2. 模型导入与本地资产清单

### 2.1 模型存放位置

页面实际读取的模型目录为：

```text
public/models
```

页面模型数量由该目录实时扫描生成，不由历史测评记录数量决定。删除其他目录中的模型不会改变页面资产数量；只有修改当前项目的 `public/models` 才会改变清单。

### 2.2 支持进入资产清单的扩展名

当前清单扫描接受：

- `.glb`
- `.gltf`
- `.fbx`
- `.obj`

文件按英文文件名排序，并依次生成 `LOCAL-001`、`LOCAL-002` 等临时页面编号。由于编号依赖当前文件排序，增删文件后 `LOCAL-xxx` 可能变化；持久化测评记录实际以文件名为键。

### 2.3 Tripo Project ID 导入

导入流程：

1. 页面向本地接口提交 Project ID。
2. 服务端调用 Tripo CLI 查询项目和可下载的 operator 结果。
3. CLI 将结果下载到 `public/models/.tripo-download-<projectId>.tmp` 临时文件。
4. 程序读取文件头识别真实格式：GLB、glTF、FBX 或 OBJ。
5. 临时文件只进行重命名并保留识别出的原格式扩展名，不进行网格转换、重拓扑、贴图重打包或 GLB 重导出。
6. 下载成功后写入正式文件；下载失败时删除对应临时文件。

`.tmp` 是下载尚未完成时的临时落盘文件。正常完成后会被重命名；异常中断、程序退出或 CLI 失败可能留下临时文件。

### 2.4 文件名与模型类型识别

模型名称由文件名去除扩展名，并把 `+`、`_`、`-` 转为空格得到。

模型类型目前主要通过文件名关键词识别，优先级为：

1. **载具 `vehicle`**：motorcycle、car、truck、tank、aircraft、ship、train 等。
2. **角色 `character`**：character、girl、man、warrior、knight、samurai、bust、face 等。
3. **硬表面 `hard-surface`**：mecha、gundam、robot、weapon、sword、industrial、armor 等。
4. **有机体 `organic`**：creature、animal、cat、dog、fish、statue、sculpture 等。
5. 未匹配时归为 **道具 `prop`**。

当前类型识别不是一个额外 AI 分类请求。它会影响 `detail` 和 `focus` 视角的关注位置，也会影响 AI 对关键贴图区域的检查说明。

---

## 3. GLB 文件事实扫描

### 3.1 扫描方式

对于 `.glb`，服务端直接读取 GLB 二进制头和 JSON Chunk，提取：

- `meshCount`：`meshes` 数组数量；
- `triangleCount`：按 primitive 的索引 accessor 或 POSITION accessor 数量除以 3 估算；
- `textureCount`：GLB JSON 中 `images` 数组数量；
- `materialCount`：`materials` 数组数量；
- `uvMeshCount`：存在 `TEXCOORD_0` 的 primitive 数量。

这些属于程序读取的文件事实，不是 AI 从截图猜测的结果。

### 3.2 “是否有贴图”的最终定义

对 GLB：

```text
textureCount > 0  => hasTexture = true
textureCount = 0  => hasTexture = false
```

服务端在 AI 返回后会再次用 `textureCount > 0` 强制覆盖 `hasTexture`。因此：

- AI 不允许把有图片资源的 GLB 判成“GLB 无贴图数据”；
- AI 也不允许仅因为截图看起来有颜色，就把没有 `images` 的 GLB 判为有贴图；
- `textureEffectiveness.applicable` 同样被强制设为真实的 `hasTexture`。

### 3.3 有贴图不等于贴图有效

`textureCount > 0` 只证明 GLB 内存在图片资源，不证明：

- 图片一定被正确引用；
- UV 正确；
- 贴图没有错位、拉伸或模糊；
- 贴图内容具有有效细节；
- 材质适合 Gallery 展示。

上述视觉质量由 AI 的 `materialEvidence`、`textureEffectiveness` 和问题证据判断。

### 3.4 非 GLB 的当前边界

非 GLB 文件可以进入模型清单并被渲染，但当前服务端的直接元数据扫描只实现了 GLB。对 `.gltf`、`.fbx`、`.obj`，清单不会通过同一段代码获得完整的图片、材质、UV、网格与三角面统计。因此本规则中“GLB 真实贴图资源强制判定”专指 GLB 文件。

---

## 4. 标准化截图证据

### 4.1 截图数量和分辨率

每次真实 AI 测评生成七张 JPEG：

| 视角 | 用途 |
|---|---|
| `hero` | 第一印象、整体轮廓、构图和展示吸引力 |
| `front` | 正面结构、脸部或主展示面、贴图位置 |
| `left` | 左侧轮廓和附属结构连接连续性 |
| `right` | 右侧轮廓和附属结构连接连续性 |
| `back` | 背面完成度、隐藏崩坏、贴图延续性 |
| `detail` | 贴图清晰度、纹理与网格对齐的近距离检查 |
| `focus` | 脸部、关键表面或模型特定优先区域的特写 |

每张图固定为：

```text
720 × 460 像素
JPEG 质量 0.90
设备像素比 1
```

页面卡片默认只展示 `hero`、`front`、`back`，但 AI 实际收到全部七张图。

### 4.2 统一渲染环境

所有模型使用同一标准化环境：

- Three.js WebGLRenderer；
- 抗锯齿开启；
- sRGB 输出；
- ACES Filmic 色调映射；
- 曝光值 `1.08`；
- 环境光、半球光、主聚光灯、顶部光、冷色轮廓光、暖色补光；
- 接触阴影平面；
- 深灰径向渐变背景；
- 材质克隆后设为双面，减少因单面剔除导致的观察缺失。

模型加载后按包围盒中心移动到世界原点，再按包围球半径自动计算相机距离。不同尺寸模型因此会被自动缩放到相近的画面占比，而不是使用固定世界距离。

### 4.3 基础相机设置

- 普通视角视场角：`32°`；
- `focus` 视角视场角：`22°`；
- near：`0.001`；
- far：`max(包围球半径 × 100, 100)`；
- 相机默认看向模型中心略上方，减少底部留白并保留主体头部。

### 4.4 各视角位置

相机位置按照自动计算的 `baseDistance` 和包围球半径设置：

- `hero`：右前方略俯视，形成三分之四展示视角；
- `front`：正前方；
- `left`：模型左侧；
- `right`：模型右侧；
- `back`：正后方；
- `detail`：右前近距离斜视；
- `focus`：更窄视场角的正前偏右特写。

### 4.5 `detail` 和 `focus` 的类型差异

`detail` 与 `focus` 会根据模型类型调整目标点：

- **角色 / 有机体**：目标点上移，优先覆盖头部、脸部、眼睛和上半身关键特征；
- **载具**：目标点接近几何中心或略偏前，重点观察车头、灯、窗、轮组和主体贴图；
- **硬表面 / 道具**：目标点位于中心偏上区域，重点观察主展示面、面甲、胸部、武器或功能结构。

这不是 AI 自动检测模型局部后动态裁切，而是按照模型类型和包围球比例进行确定性取景。因此 AI 仍需结合七个视角综合判断，不能仅依赖一张特写。

### 4.6 截图有效性检查

发送 AI 前，浏览器会检查每张图：

- 必须为 JPEG Data URL；
- 数据长度不能过短；
- 解码后宽度至少 640、高度至少 400；
- 缩小到 64×40 后检查平均亮度和亮度标准差；
- 平均亮度低于 4 或标准差低于 2，视为黑屏、空白图或 WebGL 上下文失败。

首次失败会等待 300ms 后完整重试一次；两次均失败则本次 AI 测评报错，不接受无效截图结果。

---

## 5. AI 测评输入

一次 AI 请求包含：

- 模型 ID；
- 模型名称 / prompt；
- 文件名；
- 模型类型；
- 七张标准截图及视角名称；
- GLB 实际贴图图片数量；
- GLB 材质数量；
- 带 UV 的 primitive 数量和总 mesh 数量；
- 最多 8 条人工校准案例；
- 严格 JSON Schema。

当前请求通过 Responses API 发送到页面选择或环境变量指定的视觉模型。AI 必须返回符合 Schema 的 JSON，不符合结构时整次测评失败，不会将自由文本当成有效结果。

---

## 6. AI 观察证据结构

### 6.1 问题类别

AI 每个具体问题必须归入固定跨模型类别，不能为某个物体临时创造类别。

#### 结构和几何

- `component_missing`：应存在的有意义部件缺失；
- `component_disconnected`：存在但本应连接的部件分离；
- `component_floating`：可见独立、悬空的几何；
- `component_intersection`：不合理重叠或穿插；
- `shape_deformation`：形体变形；
- `proportion_failure`：比例错误；
- `surface_breakage`：表面破裂；
- `surface_faceting`：明显面片化；
- `normal_shading_failure`：法线或着色连续性失败。

#### 贴图和材质

- `texture_missing`：贴图区域缺失；
- `texture_projection_damage`：投射或烘焙造成的视觉破坏；
- `texture_misalignment`：贴图特征位置不匹配；
- `texture_stretch`：明显拉伸；
- `texture_blur`：纹理模糊；
- `texture_seam`：接缝明显；
- `texture_placeholder`：占位贴图或无意义贴图；
- `material_discontinuity`：材质连续性异常。

#### 多视角与完成度

- `view_inconsistency`：不同视角结构不一致；
- `backside_incomplete`：背面未完成；
- `component_visibility_instability`：部件在不同视角异常出现或消失；
- `detail_coverage_imbalance`：正背面或不同区域细节覆盖失衡。

#### 语义可读性

- `feature_unreadable`：关键特征不可读；
- `feature_malformed`：关键特征形态错误；
- `identity_loss`：身份或主体识别特征丢失；
- `design_intent_uncertain`：无法确认异常是否为设计意图。

### 6.2 每个问题必须给出的数值

所有数值范围为 0–1：

- `severity`：问题本身的严重程度；
- `affectedArea`：问题占相关可见区域的比例，不一定是整个模型面积；
- `readabilityLoss`：问题造成的视觉可读性损失；
- `multiviewPersistence`：问题在多个截图中持续出现的程度；
- `semanticDamage`：是否破坏主体、身份或关键功能特征；
- `designIntentAmbiguity`：该异常可能属于设计意图的程度；
- `evidenceViews`：支持结论的具体截图；
- `region`：实际问题区域；
- `rationale`：简体中文观察说明。

问题综合负担的内部计算为：

```text
issueImpact = severity × (
  affectedArea × 0.45
  + multiviewPersistence × 0.35
  + readabilityLoss × 0.20
)
```

### 6.3 语义损伤的边界

`semanticDamage=true` 仅用于问题已经改变、破坏、断开或使预期物体/特征意义不可读的情况。

轻微锯齿、小污渍、绘画风格笔触或局部纹理漂移，在特征仍清楚可读时不应被标为语义损伤。

---

## 7. 悬浮、分离和设计意图规则

### 7.1 AI 必须明确回答两个问题

对每个问题都输出：

- `floatingIntent`：`intentional_design` / `detached_defect` / `uncertain`；
- `expectedConnection`：`should_float` / `should_connect` / `unknown`。

非悬浮问题使用 `uncertain + unknown`。

### 7.2 明确断件或错误漂浮

以下情况属于结构缺陷：

- 头发碎片、盔甲片、眼睛、轮子、身体、衣物、普通附件等本应与主体连接，却发生分离或悬浮；
- 已确认是断开的部件，不再按“轻微或严重”决定是否接受；
- 明确不合理的穿插。

二次机筛会将明确的 `component_disconnected`、`component_intersection` 或漂浮缺陷直接拒绝。

### 7.3 允许的设计型悬浮

具有完整独立语义、符合主题且构图明确表达悬浮设计的元素不视为断件，例如：

- 魔法卡牌；
- 法术球；
- 光环；
- 符文；
- 浮游炮；
- 无人机；
- 环绕武器。

不要求一定存在绳子、支架或物理连接器。只要语义完整且构图明确，AI 应使用 `intentional_design + should_float`。

### 7.4 二次机筛对旧悬浮结果的修正

对于旧结果，若问题文本命中上述设计语义，且：

- 没有语义损伤；
- `affectedArea ≤ 0.12`；
- `readabilityLoss ≤ 0.20`；

则可以派生为设计型悬浮。若只有较弱的旧证据，则最多归为“意图不确定”，进入人工审核，不直接通过。

设计型悬浮只能解除“断件拒绝”，不能抵消其他材质、贴图、形体或分数门槛。

---

## 8. 五项诊断评分

五项分数范围都是 0–1，固定权重如下：

| 评分项 | 权重 | 职责 |
|---|---:|---|
| 轮廓 `contour` | 18% | 外形完整度、轮廓稳定性、碎片、尖刺、构图入镜 |
| 形体 `shape` | 24% | 变形、穿插、破洞、错误漂浮、比例和关键结构 |
| 表面 `surface` | 17% | 几何表面连续性、法线、面片化、黑面、明暗和高光断裂 |
| 材质 `material` | 25% | 颜色、明暗、高光、透明、材质区分和整体外观贡献 |
| 完整度 `multiview` | 16% | 正侧背一致性、背面完成度、细节与材质覆盖均衡 |

加权视觉解释分为：

```text
weightedScore =
  contour × 0.18
  + shape × 0.24
  + surface × 0.17
  + material × 0.25
  + multiview × 0.16
```

但它们是诊断解释项，**不会直接代替保留概率，也不是最终栏目唯一依据**。

### 8.1 职责隔离

- 贴图很花哨不能提高 `surface`；`surface` 只负责几何表面、法线和着色稳定性。
- 贴图错位不能通过降低 `shape` 或 `contour` 表达；应记录在贴图问题和贴图有效性证据中。
- `material` 负责材质区分、颜色和整体外观贡献；
- `textureEffectiveness` 负责贴图是否对齐、清晰、具体并跟随结构。

---

## 9. 总体评分字段

### 9.1 `retentionProbability`

表示专业 Gallery 审核人员按当前标准保留该模型进入下一阶段的概率，范围 0–1。它是 AI 原始资格判断的主要连续分数，不等于五项分数平均值。

### 9.2 `visualScore`

表示截图中可见的技术视觉质量，主要反映结构、表面、贴图和多视角完成度。

### 9.3 `appealScore`

表示艺术方向、第一印象、风格一致性、独特性和展示价值。模型题材是否流行、是胸像还是全身、属于什么主题，不应直接改变该分数。

### 9.4 `decisionConfidence`

表示截图证据是否充分、结论是否明确。问题仅出现在一个模糊视角、被遮挡或难以区别于风格设计时，应降低置信度。

### 9.5 等级和兼容 Gate

服务端归一化后：

- `REJECT` 或 `INVALID` → `Fail`；
- 分数 `≥ 0.87` 且真实有贴图 → `S`；
- `≥ 0.80` → `A`；
- `≥ 0.70` → `B`；
- `≥ 0.50` → `C`；
- 否则 `Fail`。

兼容 Gate：

- `PASS` 且保留概率 `≥ 0.87` → `GALLERY_FEATURED`；
- 其他 `PASS` → `GALLERY_CANDIDATE`；
- `REVIEW` → `GALLERY_REVIEW`；
- `REJECT / INVALID` → `GALLERY_REJECT`。

页面最终栏目仍以二次机筛 `PASS / REVIEW / REJECT` 为准。

---

## 10. 材质信息等级

AI 输出 `materialEvidence`：

### 10.1 等级

- `rich_effective`：材质充分支持结构、语义区分和展示可读性；可以是黑、白、灰、金属、陶瓷、石质或其他有限配色，不要求颜色数量多；
- `stylized_effective`：材质有意简化或采用图形化色块，但对齐清晰、结构对应明确、语义分区有效，可正常参与通过判断；
- `stylized_limited`：艺术意图成立，但重要结构或语义可读性确实没有得到足够材质支持；
- `weak_monochrome`：低信息量统一覆盖，部件区分、表面信息和外观贡献均偏弱；问题在于“弱”，而不是使用单一主色；
- `missing_or_damaged`：贴图缺失、占位、关键区域缺失或明显损坏。

### 10.2 四项证据

- `semanticSeparation`：不同语义部件是否通过材质有效区分；
- `surfaceInformation`：材质是否提供真实可读的表面信息；
- `styleIntent`：简化或单色是否体现明确艺术意图；
- `textureContribution`：若把 Base Color 换成中性灰，模型会损失多少有意义的外观信息。

### 10.3 有限配色和无贴图政策

- 无贴图模型不能直接进入通过；
- 黑色枪械、白色雕塑、灰色岩石生物、卡通色块等有限配色本身不是缺陷；
- 有限配色只要能够通过高光、粗糙度、边缘、色块、裂缝、关节或表面结构支持语义和部件可读性，就可以直接参与通过判断；
- 低信息量统一覆盖不能直接进入通过；
- 如果语义、结构、轮廓和展示质量优良，可进入人工审核；
- 如果低材质信息已经使关键特征不可读，或存在明显贴图损坏，则拒绝。

历史 `stylized_limited` 结果若同时满足以下有效性条件，会按 `stylized_effective` 兼容处理，不再仅因有限配色进入人工审核：

```text
styleIntent >= 0.65
semanticSeparation >= 0.65
并且 surfaceInformation >= 0.55
  或 textureContribution >= 0.45
```

真正的风格化材质表达不足若同时满足：

```text
styleIntent < 0.55
并且 (semanticSeparation < 0.40 或 surfaceInformation < 0.45)
并且 textureContribution < 0.20
```

服务端将其降为 `weak_monochrome`，并加入 `gallery_material_expression_reject`。

---

## 11. 贴图有效性门槛

### 11.1 目的

该门槛专门解决“有贴图、有颜色、看起来复杂，但细节实际含糊或错位”的问题。

以下内容不能自动算作有效细节：

- 随机斑驳；
- 噪点；
- 云状污渍；
- 无法解释的线条；
- 重复但没有具体含义的纹样；
- 与部件结构无关、跨区域漂移的颜色变化。

简洁风格不会因为细节少而自动受罚。清晰、对齐、位置明确、能帮助识别部件的色块或图形仍可获得高分。

### 11.2 字段

- `applicable`：是否适用，由 GLB 真实图片资源强制决定；
- `alignmentAccuracy`：贴图特征与几何、UV 岛、部件边界的对齐准确度；
- `keyRegionClarity`：关键区域是否清晰可读；
- `detailSpecificity`：细节是否具体、可解释，而不是模糊伪细节；
- `ambiguousDetailCoverage`：含糊、涂抹、云状、重复或不可解释细节覆盖相关表面的比例；
- `structureCorrespondence`：纹理变化是否跟随物体结构；
- `semanticDamage`：是否损坏身份或关键特征识别；
- `keyRegions`：实际检查的关键区域，最多 8 项；
- `rationale`：中文说明。

### 11.3 不同类型的关键区域

- **角色**：脸、眼睛、嘴、发际线及身份特征；
- **机甲 / 硬表面**：头部、面甲、胸口核心、肩甲、关节、武器、推进器；
- **载具**：车头、灯、窗、轮胎、标识；
- **道具**：主展示面、功能结构、标识；
- **有机体**：头部、眼睛、口部、皮肤或甲壳关键结构。

### 11.4 进入人工审核的阈值

有真实贴图资源时，任一条件成立即至少为 `REVIEW`：

```text
keyRegionClarity < 0.70
detailSpecificity < 0.65
alignmentAccuracy < 0.75
structureCorrespondence < 0.70
ambiguousDetailCoverage > 0.30
```

### 11.5 直接拒绝的阈值

任一条件成立即为 `REJECT`：

```text
semanticDamage = true
keyRegionClarity < 0.45
alignmentAccuracy < 0.50
ambiguousDetailCoverage > 0.60
```

或者以下四个严重弱项中至少两项成立：

```text
keyRegionClarity < 0.55
alignmentAccuracy < 0.60
detailSpecificity < 0.50
structureCorrespondence < 0.55
```

高形体、高轮廓或高吸引力不能补偿该拒绝门槛。

### 11.6 角色和机甲的额外明确要求

- 角色脸部或眼睛清楚模糊、脸部贴图错位、眼睛位置对不上、五官不可读：不能直接通过；达到严重证据时拒绝。
- 机甲或硬表面模型的面甲、头部、胸甲、关节、武器、推进器等关键部位出现大面积模糊或含糊伪细节：不能直接通过；损害关键特征时拒绝。

---

## 12. 展示类型例外：浮雕和正面展示模型

AI 输出：

- `standard_3d`：标准全角度展示模型；
- `relief_or_front_facing`：浮雕、墙面装饰、正面展示装饰物或有意简化背面；
- `uncertain`：证据不足。

浮雕例外只允许：

- 背面细节低于正面；
- 模型仍保持完整，没有断裂、主体缺失或不合理分离；
- 最终最多进入人工审核，不因正面优秀直接通过。

浮雕身份不能豁免：

- 明确漂浮断件；
- 部件分离；
- 错误穿插；
- 严重关键贴图问题。

二次机筛还有一个窄范围背面例外：多视角完整度分不低于 `0.55` 且低于 `0.65`，形体分、表面分和材质分均不低于 `0.65`，且没有明确 `backside_incomplete` 时，原本由多视角完整度低分触发的拒绝可降为人工审核。该例外用于避免浮雕的正面展示属性造成误拒绝，不豁免真实背面破损或其他硬性缺陷。

---

## 13. AI 原始完整性门槛

AI 证据经服务端归一化后形成四个不可补偿门槛：

### 13.1 网格结构门槛 `mesh`

检查结构、连接、缺失、变形、穿插、几何表面和法线问题。

- 明确结构问题中，单项 `severity ≥ 0.75`，且 `affectedArea ≥ 0.20` 或 `multiviewPersistence ≥ 0.55` → 失败；
- 至少两个明确结构问题，且结构负担总和 `≥ 0.48` → 失败；
- 设计意图歧义 `≥ 0.50` → 人工审核；
- 其他结构问题 `severity ≥ 0.50` → 人工审核。

设计型悬浮不进入结构缺陷集合。

服务端还对部件分离进行补充归一化：

- 明确非设计型分离/漂浮，`severity ≥ 0.78`；或 `severity ≥ 0.65` 且影响面积/多视角持续性达到条件；或存在两个以上中度明确问题 → 结构失败；
- 证据较弱但持续可见 → 结构审核。

### 13.2 贴图材质门槛 `texture`

以下情况可失败：

- 有贴图资源但材质等级为 `missing_or_damaged`；
- 触发 `gallery_material_expression_reject`；
- 关键贴图区域缺失；
- 单项贴图问题 `severity ≥ 0.72`，且 `affectedArea ≥ 0.20` 或 `multiviewPersistence ≥ 0.60`；
- 至少两个贴图问题，综合负担 `≥ 0.38`，且平均多视角持续性 `≥ 0.60`；
- 触发贴图有效性拒绝阈值。

无真实贴图或低信息量统一材质通常设为审核，而不是仅因“无贴图”自动拒绝。有限配色和有效风格化材质不构成固定审核条件。

### 13.3 语义门槛 `semantic`

明确语义问题在以下条件下失败：

```text
designIntentAmbiguity < 0.50
severity ≥ 0.68
并且 readabilityLoss ≥ 0.45
  或 affectedArea ≥ 0.25
  或 multiviewPersistence ≥ 0.55
```

设计意图不确定的语义异常进入人工审核。

### 13.4 多视角门槛 `multiview`

- 命中 `multiview_inconsistency_reject`；或
- `view_inconsistency` 的 `severity ≥ 0.72` 且 `multiviewPersistence ≥ 0.55`；

则失败。其他跨视角问题 `severity ≥ 0.50` 时进入人工审核。

---

## 14. AI 原始资格结论

服务端不直接信任 AI 返回的 `gate` 和 `grade`，而是重新计算原始资格：

```text
无可渲染 Mesh                         => INVALID
任一完整性门槛 fail                   => REJECT
任一完整性门槛 review                => REVIEW
decisionConfidence < 0.65             => REVIEW
retentionProbability < 0.55           => REJECT
0.55 ≤ retentionProbability < 0.70    => REVIEW
retentionProbability ≥ 0.70           => PASS
```

为了保持分数与资格一致，服务端还会收口保留概率：

- 原始判定为 `REJECT`：保留概率最高压到 `0.29`；
- 原始判定为 `REVIEW`：保留概率最高压到 `0.69`；
- `INVALID`：设为 `0`。

---

## 15. 二次机筛最终规则

二次机筛输入为 AI 原始结果和真实 GLB 贴图事实。它不改变 AI JSON，只返回最终栏目。

### 15.1 执行优先级

按当前代码顺序：

1. `INVALID` → `REJECT`；
2. 贴图有效性达到拒绝阈值 → `REJECT`；
3. AI 原始 `REJECT`，且不存在允许修正的旧贴图冲突、设计型悬浮或可审核材质限制 → `REJECT`；
4. 明确部件分离、错误穿插、错误漂浮 → `REJECT`；
5. 关键外观/语义失败或硬拒绝标签 → `REJECT`；
6. 四项关键诊断分数执行拒绝阈值；
7. 对 AI 原始 `PASS` 执行更严格的审核阈值；
8. 贴图有效性达到审核阈值 → `REVIEW`；
9. 悬浮意图不确定 → `REVIEW`；
10. 设计型悬浮修正、真实材质表达不足、旧贴图冲突或无贴图 → `REVIEW`；
11. 否则保留 AI 原始 `PASS / REVIEW / REJECT`；浮雕/正面展示类型本身不再强制降为 `REVIEW`。

### 15.2 关键诊断分数

二次机筛使用：

- `shape`；
- `surface`；
- `material`；
- `multiview`。

`contour` 不参与当前二次机筛硬阈值。

#### 拒绝

```text
任意一项 < 0.65
或者至少两项 < 0.72
```

浮雕窄范围背面例外可把这类拒绝降为人工审核。

#### 将 AI PASS 收紧为 REVIEW

```text
任意一项 < 0.80
或者至少两项 < 0.85
```

这一步只收紧原始 `PASS`，不会把 `REVIEW` 提升为 `PASS`。

### 15.3 关键外观直接拒绝

下列问题类别在设计意图明确，且满足语义损伤、可读性损失或严重度条件时直接拒绝：

- `identity_loss`；
- `feature_malformed`；
- `feature_unreadable`；
- `texture_projection_damage`；
- `texture_misalignment`。

条件：

```text
designIntentAmbiguity < 0.50
并且 semanticDamage = true
  或 readabilityLoss ≥ 0.45
  或 severity ≥ 0.68
```

以下标签也直接触发关键外观拒绝：

- `face_blur_reject`；
- `front_large_blur_reject`；
- `key_region_texture_damage_reject`；
- `missing_texture_regions_reject`；
- `normal_shading_error_reject`。

### 15.4 旧贴图有无误判兼容

旧记录可能存在 `evaluation.hasTexture=false`，但当前 GLB 扫描发现 `textureCount>0`。二次机筛会识别该冲突：

- 不因旧 AI 的“无贴图”结论处罚；
- 调整分数判断时避免该错误导致材质项过低；
- 最终至少进入人工审核，建议重新测评以生成新的贴图有效性证据。

### 15.5 旧结果没有贴图有效性字段

`textureEffectiveness` 在前端类型中保持可选，用于兼容历史 JSON。

- 没有该字段时，新贴图有效性阈值返回 `not_applicable`；
- 不对旧结果进行追溯处罚；
- 重新测评后，新请求必须返回完整字段，随后适用新门槛。

---

## 16. 页面栏目和按钮逻辑

### 16.1 栏目

- **未测评**：当前内存和持久化记录中没有 AI evaluation；
- **拒绝**：已有 AI 结果，二次机筛为 `REJECT`；
- **人工审核**：已有 AI 结果，二次机筛为 `REVIEW`；
- **通过**：已有 AI 结果，二次机筛为 `PASS`。

### 16.2 单模型测评

- 未测评模型：发起新 AI 请求；
- 已测评模型：自动设置 `forceRefresh=true`，请求重新测评；
- 重新测评过程中保留旧结果显示；
- 新请求失败时恢复旧结果，不把模型变回未测评。

### 16.3 一键测评

只处理开始时属于未测评、且当前没有正在测评的模型。

队列逐项执行前会再次读取实时状态：如果某个模型已被手动测评完成，或正在手动测评，批量流程会跳过，不重复发起请求。

### 16.4 重新测评已测模型

只对开始时已经位于“通过 / 人工审核 / 拒绝”的模型生效。

批量开始时记录各模型的旧 evaluation 引用；轮到某个模型时，如果用户已手动更新了该模型结果，则批量队列跳过，避免重复重新测评。

### 16.5 清空测评记录

清空操作：

1. `DELETE /api/evaluations`；
2. 将 `data/ai-evaluations.json` 写为空对象；
3. 将 `data/ai-evaluations.recovery.json` 写为空对象；
4. 清空页面 AI 状态；
5. 清空当前浏览器中的人工校准案例、人工分数和标签；
6. 切换到“未测评”栏目。

模型文件不会被删除。清空后所有仍存在于 `public/models` 的模型重新归入未测评。

---

## 17. 测评结果持久化与缓存

### 17.1 存储位置

AI 测评记录保存到：

```text
data/ai-evaluations.json
```

恢复快照：

```text
data/ai-evaluations.recovery.json
```

写入时先生成唯一 `.tmp` 文件，再原子重命名为正式 JSON，降低写到一半导致文件损坏的风险。每次成功写入后复制到 recovery 文件。

### 17.2 记录键

记录以 `fileName` 为键。页面刷新后先扫描 manifest，再按文件名恢复对应测评。

### 17.3 AI 接口缓存

- 未设置 `forceRefresh` 且服务端已有相同文件名记录时，可直接返回缓存；
- 已测模型的手动重新测评和批量重新测评会设置 `forceRefresh=true`；
- 新结果成功后覆盖同文件名旧记录。

---

## 18. 人工校准案例

人工给模型填写分数或问题标签后，系统将其保存为校准案例。

- 保存于浏览器 `localStorage`；
- 最多保存 80 条；
- 每次 AI 测评最多选择 6 条，服务端最终最多接受 8 条；
- 优先选择同模型类型、同问题标签、同文件名或名称相似的案例；
- 当前待测模型自身不会作为自己的校准案例；
- 人工案例用于帮助 AI 理解产品团队的保留标准，但 AI 被要求理解案例原因，而不是机械复制历史分数。

清空测评记录按钮同时清空当前页面中的校准案例。

---

## 19. 动画兼容性和估算指标

### 19.1 动画兼容性

AI 输出：

- `pass`；
- `warning`；
- `fail`；
- `not_applicable`。

动画兼容性目前是独立信息，不改变 `retentionProbability` 和最终 Gallery 栏目。

### 19.2 视觉估算指标

AI 还输出以下 0–1 指标：

- 轮廓碎片比例；
- 轮廓断裂比例；
- 屏幕占比；
- 自穿插比例；
- 漂浮组件比例；
- 开放边界比例；
- 黑色像素比例；
- 法线翻转比例；
- 面片化比例；
- 纹理清晰度；
- 纹理拉伸比例；
- 背面/正面细节比；
- 视角组件变化度。

这些是 AI 根据截图做出的视觉估算，不是程序直接读取的精确几何或像素统计。当前固定门槛主要使用结构化问题、五项分数、材质证据和贴图有效性证据。

---

## 20. 典型判定示例

### 20.1 有贴图，但头部模糊且眼睛错位

- GLB 扫描：`textureCount > 0`，所以 `hasTexture=true`；
- AI：较低 `alignmentAccuracy`、`keyRegionClarity`，可能 `semanticDamage=true`；
- 结果：不能因为“有贴图”通过；严重时直接拒绝。

### 20.2 贴图颜色丰富，但都是随机斑驳

- GLB 扫描：确认存在图片；
- AI：材质可能有颜色贡献，但 `detailSpecificity` 低、`ambiguousDetailCoverage` 高、`structureCorrespondence` 低；
- 结果：人工审核或拒绝，而不是按丰富贴图直接通过。

### 20.3 清晰的简洁卡通色块

- 颜色和细节数量可能不多；
- 只要色块清晰、对齐、结构对应、设计意图明确，贴图有效性可以通过；
- 若属于低信息量统一覆盖或无贴图，仍最多进入人工审核；仅采用少量清晰色块不会受罚。

### 20.4 魔法卡牌围绕角色悬浮

- 若卡牌完整可读、主题和构图明确、没有语义损伤：设计型悬浮，不作为断件；
- 若其他分数和门槛全部满足，可以继续按其他规则判断；
- 若意图无法确认，进入人工审核。

### 20.5 头发碎片或盔甲片脱离主体

- 预期连接关系为 `should_connect`；
- 不因碎片小或问题“轻微”而接受；
- 明确断件时直接拒绝。

### 20.6 浮雕背面简化

- 若明确是浮雕/墙面装饰，背面简化可接受；
- 最多人工审核；
- 若背面是破损、主体缺失或错误分离，则仍拒绝。

---

## 21. 当前规则的明确边界

1. 模型类型来自文件名关键词，不是基于几何和图片的独立分类模型。
2. `detail` 和 `focus` 是按类型和包围球比例取景，不是 AI 检测到具体脸部坐标后裁切。
3. GLB 贴图资源检测统计 `images` 数组，证明图片资源存在，但不单独证明图片被所有材质正确使用。
4. 非 GLB 暂无同等级文件元数据强制扫描。
5. AI 的 `metrics` 是截图估算值，不是精确像素或拓扑检测。
6. 无参考图时，AI 不能可靠判断所有非对称设计是否符合原始设计意图，因此使用 `designIntentAmbiguity` 和人工审核。
7. 最终通过不等于模型完全无瑕疵，而是所有不可补偿门槛通过，并达到当前 Gallery 的二次质量阈值。

---

## 22. 最终判定流程摘要

```text
模型进入 public/models
        ↓
生成 manifest，识别类型并扫描 GLB 元数据
        ↓
模型进入“未测评”
        ↓
生成 hero/front/left/right/back/detail/focus 七张 720×460 截图
        ↓
检查截图是否有效；失败则重试一次
        ↓
向视觉 AI 发送截图、类型、名称、GLB 文件事实和校准案例
        ↓
AI 输出严格结构化证据、分数、材质和贴图有效性判断
        ↓
服务端强制覆盖 hasTexture 和 textureEffectiveness.applicable
        ↓
服务端归一化问题、分数和四项完整性门槛
        ↓
计算 AI 原始 PASS / REVIEW / REJECT / INVALID
        ↓
二次机筛执行结构、关键外观、贴图有效性和关键分数阈值
        ↓
最终进入：通过 / 人工审核 / 拒绝
        ↓
结果按文件名保存到 data/ai-evaluations.json
```

---

## 23. 规则维护原则

未来修改规则时建议继续遵循：

- **文件事实归程序**：格式、真实贴图数量、材质数量、UV 等不交给 AI 猜测；
- **视觉证据归 AI**：模糊、错位、伪细节、语义损伤和设计意图由多视角截图判断；
- **固定政策归二次机筛**：Gallery 的硬阈值和栏目收紧规则使用确定性代码；
- **不混淆评分职责**：轮廓、形体、表面、材质、完整度和贴图有效性各自负责独立问题；
- **不追溯处罚旧数据**：新增证据字段对旧记录保持兼容，重新测评后再适用新规则；
- **所有拒绝必须可解释**：页面优先展示具体结构问题、具体贴图有效性低项或具体分数门槛，而不是只显示笼统结论。
