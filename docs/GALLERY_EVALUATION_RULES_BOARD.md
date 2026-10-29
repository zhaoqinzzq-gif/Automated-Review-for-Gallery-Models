# Gen3D 展示库评判规则全景画板

> **现行补充规则**：先用一张主输入图解释设计意图，再用模型证据视角判断生成缺陷；不新增还原度分。颜色少、平面化或非写实只有在模型丢失输入图要求的语义信息时才构成问题。当前完整规则见 `docs/REFERENCE_AWARE_SCORING_RULES.md`，本文旧版流程图中的“无贴图自动审核”需按该规则的设计意图例外执行。

## 1. 总体判定主流程

```mermaid
flowchart LR
    A[模型名称与原文件名] --> B[视觉类型识别]
    B --> C[生成七视角截图]
    C --> D[读取贴图、材质、UV客观事实]
    D --> E[AI结构化视觉评价]
    E --> F[四个完整性门槛]
    F --> G[AI原始结论]
    G --> H[二次机器筛选]
    H --> P[PASS]
    H --> V[HUMAN REVIEW]
    H --> R[REJECT]

    style P fill:#dff3e8,stroke:#2e7d5b
    style V fill:#fff0cf,stroke:#a86c14
    style R fill:#f9dddd,stroke:#a54141
```

## 2. 评分证据树

```mermaid
mindmap
  root((评分证据))
    模型语义
      清洗后的模型名称
      原文件名
      视觉类型
      七视角实际外观
      设计意图歧义
    七视角截图
      主展示图
        第一印象
        轮廓
        构图
      正面图
        脸部
        主要特征
        贴图位置
      左侧图
        侧面轮廓
        附件连续性
      右侧图
        侧面轮廓
        附件连续性
      背面图
        背面完成度
        隐藏崩坏
        贴图延续
      细节图
        贴图清晰度
        纹理与结构对齐
      重点图
        脸部或关键区域特写
    文件客观事实
      贴图图像数量
      材质数量
      含UV网格数量
      是否包含贴图资源
    人工校准案例
      同问题标签优先
      同模型类型优先
      排除当前模型自身案例
```

## 3. AI 问题证据结构

```mermaid
flowchart TB
    I[每一个可见问题] --> C{问题类别}
    C --> C1[结构与几何]
    C --> C2[贴图与材质]
    C --> C3[多视角完成度]
    C --> C4[语义可读性]

    I --> M[数值证据]
    M --> M1[严重程度 severity]
    M --> M2[影响面积 affectedArea]
    M --> M3[可读性损失 readabilityLoss]
    M --> M4[多视角持续性 multiviewPersistence]

    I --> S[语义证据]
    S --> S1[是否造成语义损伤]
    S --> S2[设计意图歧义]
    S --> S3[发生区域和证据视角]

    I --> F[悬浮专用证据]
    F --> F1[应该连接 should_connect]
    F --> F2[应该悬浮 should_float]
    F --> F3[无法确认 unknown]
```

问题综合影响：

```text
severity ×（affectedArea × 45%
          + multiviewPersistence × 35%
          + readabilityLoss × 20%）
```

## 4. 三个核心专项规则分支

```mermaid
flowchart LR
    ROOT((核心专项规则))

    ROOT --> A[结构与悬浮]
    A --> A1{部件应该连接吗}
    A1 -->|应该连接但已分离或漂浮| AR[直接拒绝]
    A1 -->|明确应该独立悬浮| AA[不作为断件]
    A1 -->|无法确认| AV[人工审核]
    A --> A2[明确错误穿插]
    A2 --> AR

    ROOT --> B[材质与有限配色]
    B --> B1{材质是否提供有效信息}
    B1 -->|清晰区分结构与语义| BA[有效材质]
    B1 -->|颜色少但风格成立| BA
    B1 -->|部件融合或默认覆盖感| BV[不得直接通过]
    B1 -->|缺失或损坏| BR[拒绝或审核]

    ROOT --> C[贴图有效性]
    C --> C1[对齐准确度]
    C --> C2[关键区域清晰度]
    C --> C3[有效细节明确度]
    C --> C4[含糊细节覆盖率]
    C --> C5[结构对应性]
    C --> C6[语义损伤]

    style AR fill:#f9dddd,stroke:#a54141
    style AV fill:#fff0cf,stroke:#a86c14
    style AA fill:#dff3e8,stroke:#2e7d5b
    style BA fill:#dff3e8,stroke:#2e7d5b
    style BV fill:#fff0cf,stroke:#a86c14
    style BR fill:#f9dddd,stroke:#a54141
```

### 结构与悬浮的判断底线

```text
应该连接但已分离或漂浮：REJECT
完整独立语义的设计悬浮：不作为断件
设计意图无法确认：REVIEW，不能 PASS
明确不合理穿插：REJECT
```

### 有限配色的判断底线

```text
颜色数量少不是缺陷。
黑色枪械、白色雕塑、灰色生物、卡通色块均可成立。
只处罚真实信息损失：部件融合、结构消失、统一默认覆盖、结构对应弱。
```

## 5. 五项诊断评分

```mermaid
flowchart LR
    S((五项评分))
    S --> A[轮廓 18%]
    S --> B[形体 24%]
    S --> C[表面 17%]
    S --> D[材质 25%]
    S --> E[完整度 16%]

    A --> A1[完整入镜]
    A --> A2[碎片与异常尖刺]
    B --> B1[变形、穿插、破洞]
    B --> B2[部件连接与比例]
    C --> C1[几何连续性]
    C --> C2[面片、法线与明暗]
    D --> D1[材质与颜色区分]
    D --> D2[外观信息贡献]
    E --> E1[正侧背稳定性]
    E --> E2[细节覆盖均衡]
```

```text
五项评分用于诊断和二次机筛，
不是 retentionProbability 的机械加权平均。
纯贴图问题不得用形体或轮廓分代替。
```

## 6. 贴图有效性阈值矩阵

| 结果 | 触发条件 |
|---|---|
| REVIEW | 关键区域清晰度 `< 0.70` |
| REVIEW | 有效细节明确度 `< 0.65` |
| REVIEW | 对齐准确度 `< 0.75` |
| REVIEW | 结构对应性 `< 0.70` |
| REVIEW | 含糊细节覆盖率 `> 0.30` |
| REJECT | 已造成语义损伤 |
| REJECT | 关键区域清晰度 `< 0.45` |
| REJECT | 对齐准确度 `< 0.50` |
| REJECT | 含糊细节覆盖率 `> 0.60` |
| REJECT | 严重弱项至少两项成立 |

严重弱项组合：

```text
关键区域清晰度 < 0.55
对齐准确度 < 0.60
有效细节明确度 < 0.50
结构对应性 < 0.55
```

## 7. AI 原始资格判定树

```mermaid
flowchart TD
    A[开始原始资格判定] --> B{存在可渲染 Mesh}
    B -->|否| I[INVALID]
    B -->|是| C{任一完整性门槛失败}
    C -->|是| R[REJECT]
    C -->|否| D{任一门槛需审核<br/>或置信度低于 0.65}
    D -->|是| V[REVIEW]
    D -->|否| E{保留概率低于 0.55}
    E -->|是| R
    E -->|否| F{保留概率低于 0.70}
    F -->|是| V
    F -->|否| P[PASS]

    style I fill:#f9dddd,stroke:#a54141
    style R fill:#f9dddd,stroke:#a54141
    style V fill:#fff0cf,stroke:#a86c14
    style P fill:#dff3e8,stroke:#2e7d5b
```

四个完整性门槛：

```mermaid
flowchart LR
    G((完整性门槛)) --> M[Mesh<br/>结构、连接、穿插、几何表面]
    G --> T[Texture<br/>缺失、损坏、错位、材质表达]
    G --> S[Semantic<br/>主体身份和关键特征可读性]
    G --> V[Multiview<br/>跨视角稳定性和背面完成度]
```

## 8. 二次机器筛选优先级

```mermaid
flowchart TD
    A[AI 原始结果] --> B{INVALID}
    B -->|是| R[REJECT]
    B -->|否| C{贴图有效性达到拒绝阈值}
    C -->|是| R
    C -->|否| D{AI 原始明确 REJECT<br/>且不存在允许修正的单一原因}
    D -->|是| R
    D -->|否| E{明确分离、错误漂浮或穿插}
    E -->|是| R
    E -->|否| F{关键外观失败或硬标签}
    F -->|是| R
    F -->|否| G{关键分达到拒绝门槛}
    G -->|是| R
    G -->|否| H{AI PASS 达到收紧门槛}
    H -->|是| V[REVIEW]
    H -->|否| J{贴图边界、悬浮不确定、<br/>弱材质或无贴图}
    J -->|是| V
    J -->|否| K[保留 AI 原始结论]

    style R fill:#f9dddd,stroke:#a54141
    style V fill:#fff0cf,stroke:#a86c14
```

## 9. 最终栏目阈值卡片

| 最终栏目 | 固定规则 |
|---|---|
| REJECT | 明确断件、错误漂浮、不合理穿插或关键外观硬失败 |
| REJECT | `shape / surface / material / multiview` 任意一项 `< 0.65` |
| REJECT | 四项关键分中至少两项 `< 0.72` |
| REVIEW | AI 原始 PASS，但任意关键分 `< 0.80` |
| REVIEW | AI 原始 PASS，但至少两项关键分 `< 0.85` |
| REVIEW | 悬浮意图不确定、无贴图资源、弱材质或贴图边界 |
| PASS | 浮雕/正面展示类型未触发其他规则时，可尊重 AI 的 PASS 判断 |
| PASS | 无硬缺陷、无专项审核条件，且未触发任何收紧门槛 |

## 10. 最终规则底线

```mermaid
flowchart LR
    A[客观文件事实优先] --- B[结构与贴图硬伤不可补偿]
    B --- C[设计意图不确定则进入审核]
    C --- D[颜色数量本身不是缺陷]
    D --- E[所有完成 AI 测评的模型适用同一二筛]
```
