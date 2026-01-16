# Menkan 架构说明

> oh-my-opencode × 门禁 融合计划 v3.1
>
> 更新日期：2026-01-14

## Vision: Spec as Source — 意图即程序

```
传统模式:    Code as Source    代码是真相，需求是参考
Menkan 模式: Spec as Source    规格是真相，代码是编译产物
```

**目标用户**：不懂代码的人。用户只需：
1. 定义红线（Constitution）
2. 表达意图（PRD）
3. 验收最终效果

LLM 负责全部实现，Menkan 负责质量保证。

---

## 项目架构

```
┌─────────────────────────────────────────────────────────────────┐
│  OpenCode (Go)                                                  │
│  - TUI 界面、消息路由、LSP 集成                                   │
│  - 内置 Tools: edit, read, bash, diagnostics, todo, skill       │
│  - 内置 Agents: Build, Plan                                     │
└───────────────────────────┬─────────────────────────────────────┘
                            │ TypeScript Plugins
                            ↓
┌─────────────────────────────────────────────────────────────────┐
│  menkan-opencode (独立项目，不再同步上游 OMO)                      │
│  - 17 个专门化 Agents (五层架构: 调度/探索/咨询/执行/PR审查)
│  - 成熟 Hooks: session-recovery, preemptive-compaction,         │
│    rules-injector, ralph-loop, compaction-context-injector      │
│  - menkan-gate 适配层                                            │
│  - 新增 Skills: code-simplifier, code-review, pr-review-toolkit │
└───────────────────────────┬─────────────────────────────────────┘
                            │ npm dependency
                            ↓
┌─────────────────────────────────────────────────────────────────┐
│  menkan-gate (独立 npm 包)                                       │
│  - 状态机 + 质量门禁核心逻辑                                      │
│  - 三层闭环架构 (rule-validator, semantic-validator, lesson)     │
│  - AI 缺陷缓解装置 (loop-detector, circuit-breaker...)           │
└─────────────────────────────────────────────────────────────────┘
```

> **致谢**：本项目脱胎于 [oh-my-opencode](https://github.com/code-yeongyu/oh-my-opencode)，感谢原作者的开源贡献。
> 由于功能分化较大，已独立发展，不再同步上游。

---

## 三层闭环架构

menkan-gate 核心能力分三层，形成「规范 → 验证 → 学习」闭环：

```
┌─────────────────────────────────────────────────────────────┐
│  第一层：规范执行 (rule-validator)                            │
│  - 解析 CONSTITUTION.md 中 MUST/NEVER/ALWAYS 规则            │
│  - pre-tool-use / post-response 时检查                       │
│  - 违反 → warn（默认）或 blocked（可配置）                    │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│  第二层：语义验证 (semantic-validator)                        │
│  - LLM-as-Judge 在状态转换前评估内容质量                      │
│  - 三个检查点：PRD→DESIGN / DESIGN→CODE / CODE→REVIEW        │
│  - score < 7 阻止转换                                        │
│  - 默认关闭，opt-in 启用（有 LLM 成本）                       │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│  第三层：学习闭环 (lesson-capture)                            │
│  - 自动检测 LLM 软性错误信号：                                │
│    · loop_detected (循环检测触发)                            │
│    · repeated_file_edit (同文件编辑 3+ 次)                   │
│    · abort_then_manual (abort 后手动修改)                    │
│    · repeated_test_fail (同测试失败 2+ 次)                   │
│  - 存储到 .menkan/pending-lessons.jsonl                      │
│  - /gate review-lessons 人工确认                              │
│  - 确认后提炼到 lessons-learned.md → rules-injector 自动加载  │
└─────────────────────────────────────────────────────────────┘
```

---

## Hooks 架构

### menkan-gate Hooks (`menkan-gate/src/hooks/`)

| Hook | 触发时机 | 功能 |
|------|----------|------|
| **menkan-state-enforcer** | pre-tool-use | 强制状态转换规则 |
| **menkan-quality-gate** | 状态转换前 | 测试/类型检查/构建验证 |
| **menkan-loop-detector** | post-tool-use | 5 种循环模式检测（见下文）|
| **menkan-evidence-collector** | post-tool-use | 收集状态转换证据 |
| **menkan-rule-validator** | pre-tool-use, post-response | CONSTITUTION.md 规则强制校验 |
| **menkan-semantic-validator** | 状态转换前 | LLM-as-Judge 内容质量评估 |
| **menkan-lesson-capture** | post-tool-use, stop | 错误信号检测 + 经验提取 |
| **menkan-circuit-breaker** | pre-tool-use | 连续失败熔断（3 状态机）|

### OMO 成熟 Hooks（不修改）

| Hook | 功能 |
|------|------|
| **session-recovery** | 3 种错误自动恢复（tool_result_missing, thinking_block_order, thinking_disabled_violation）|
| **preemptive-compaction** | 85% token 阈值触发压缩 |
| **compaction-context-injector** | 5 部分结构化摘要（Requests/Goal/Completed/Remaining/MUST NOT）|
| **rules-injector** | frontmatter 解析 + hash 去重 + 距离排序 |
| **ralph-loop** | `<promise>` 标签检测 + 双通道迭代控制 |

### 双层循环检测（互补设计）

当 `loop_detection: true` 时，两层检测同时工作：

```
工具调用
    │
    ▼
┌─────────────────────────────────┐
│ 第一层：OMO adapter (pre-tool)  │
│ - 2秒内同工具调用 3 次 → 警告    │
│ - 快速拦截明显重复               │
└──────────────┬──────────────────┘
               │
               ▼
          工具执行
               │
               ▼
┌─────────────────────────────────┐
│ 第二层：menkan-gate (post-tool) │
│ - 5分钟窗口深度分析              │
│ - 5 种模式检测：                 │
│   · error_loop (同错误 3+ 次)    │
│   · action_loop (同操作 5+ 次)   │
│   · circular_reasoning (A→B→A)  │
│   · premature_conclusion        │
│   · instruction_drift           │
│ - 触发 → blocked                │
└─────────────────────────────────┘
```

---

## 熔断器 (Circuit Breaker)

独立于 loop-detector，用于连续失败/异常场景：

```
┌─────────┐    失败 ≥ 3 次    ┌──────┐    60秒超时    ┌───────────┐
│ CLOSED  │ ───────────────▶ │ OPEN │ ─────────────▶ │ HALF_OPEN │
└────┬────┘                  └──────┘                └─────┬─────┘
     │                           │                        │
     │ 成功                      │ 请求直接拒绝            │ 试探请求
     ▼                           │                        │
  正常工作                        │                  成功 → CLOSED
                                 │                  失败 → OPEN
```

配置：`failure_threshold=3, timeout_seconds=60, half_open_max_calls=1`

---

## Skills 架构

### menkan-gate Built-in Skills

| Skill | 功能 | 触发时机 |
|-------|------|----------|
| `menkan-prd` | 从用户意图生成 PRD.md | INIT → PRD_READY |
| `menkan-design` | 生成 DESIGN.md 技术设计 | PRD_READY → DESIGN_READY |
| `menkan-task-decomposer` | 分解任务到 TASKS.md | DESIGN_READY → TASKS_READY |
| `menkan-code-quality` | 代码质量检查 (lint/type/test) | CODE_READY 前 |
| `menkan-code-review` | 自动代码审查 + 18 种检测模式 | CODE_READY → REVIEW_PASSED |
| `menkan-spec-quality` | Spec 质量验证 | 各阶段 |
| `menkan-debate` | 多视角辩论决策 | 复杂决策点 |

### menkan-opencode 新增 Skills（从 claude-plugins-official 移植）

| Skill | 功能 | 位置 |
|-------|------|------|
| **code-simplifier** | 代码简化（保持功能不变）| `src/agents/code-simplifier.ts` |
| **code-review** | 多 Agent 代码审查 + 置信度评分（<80 过滤假阳性）| `builtin-skills/code-review/` |
| **pr-review-toolkit** | 6 个专门 Agent 的 PR 审查工具包 | `builtin-skills/pr-review-toolkit/` |

#### pr-review-toolkit 包含的 Agents

| Agent | 专注领域 | 评分维度 |
|-------|----------|----------|
| comment-analyzer | 注释准确性 + comment rot | 准确性 |
| pr-test-analyzer | 行为覆盖（非行覆盖）| 1-10 缺口评分 |
| silent-failure-hunter | 静默失败 + catch 块审计 | 严重性 |
| type-design-analyzer | 类型封装/不变量/强制执行 | 4 维 1-10 评分 |
| code-reviewer | CLAUDE.md 合规 + bug 检测 | 0-100 置信度 |
| code-simplifier | 复杂度降低 + 可维护性 | - |

---

## Agents 架构

menkan-opencode 包含 17 个专门化 Agent，分为五层：

### 核心调度层

| Agent | 职责 | 模型 | 必要性 |
|-------|------|------|--------|
| **Sisyphus** | 主力 AI 编排器，多阶段工作流（Phase 0→1→2A→2B→2C→3），智能路由到专家 Agent，TODO 驱动 | claude-sonnet | ⭐⭐⭐ 核心 |
| **Sisyphus-Junior** | 聚焦任务执行单元，无委派能力，被 orchestrator 调度，同样严格的 TODO 纪律 | claude-sonnet | ⭐⭐⭐ 核心 |
| **orchestrator-sisyphus** | 超强调度器，通过 `sisyphus_task()` 委派所有工作，并行任务执行，累积上下文传递 | claude-sonnet | ⭐⭐⭐ 核心 |

### 探索层

| Agent | 职责 | 模型 | 必要性 |
|-------|------|------|--------|
| **explore** | 代码库搜索专家，回答「X 在哪里」「哪个文件有 Y」，并行多工具搜索，结构化输出 | grok-code | ⭐⭐⭐ 核心 |
| **librarian** | 外部文档/OSS 专家，GitHub 克隆 + 官方文档 + Context7 + Web Search，带 permalink 证据 | glm-4.7-free | ⭐⭐ 重要 |
| **multimodal-looker** | 多模态解析（PDF、图片、图表、UI 截图），提取而非读取原始内容，节省 token | gemini-3-flash | ⭐ 可选 |

### 咨询层

| Agent | 职责 | 模型 | 必要性 |
|-------|------|------|--------|
| **oracle** | 高 IQ 调试 + 架构咨询（只读），2+ 次修复失败后调用，多系统权衡，Quick/Short/Medium/Large 估算 | claude-opus | ⭐⭐ 重要 |
| **metis** | 计划前咨询，识别用户意图、歧义、AI 失败点，6 种意图分类（Refactor/Build/Mid-sized/Collaborative/Architecture/Research），防过度工程 | claude-opus | ⭐⭐ 重要 |
| **momus** | 计划审查，验证清晰性/可验证性/完整性，4 项标准检查 + 主动实现模拟，OKAY/REJECT 裁决 | claude-opus | ⭐⭐ 重要 |

### 专业执行层

| Agent | 职责 | 模型 | 必要性 |
|-------|------|------|--------|
| **frontend-ui-ux-engineer** | 前端 UI/UX 专家（设计师转开发视角），无 mockup 也能创造惊艳界面，大胆美学方向 | gemini-3-pro | ⭐ 可选 |
| **document-writer** | 技术文档专家（README、API 文档、架构文档、用户指南），验证驱动，代码示例必须能跑 | gemini-3-flash | ⭐ 可选 |
| **code-simplifier** | 代码简化专家，保持功能不变，清晰优于简短，禁止嵌套三元，结构化输出（Location/Before/After/Rationale） | inherit | ⭐⭐ 重要 |

### PR 审查层

| Agent | 职责 | 模型 | 必要性 |
|-------|------|------|--------|
| **pr-code-reviewer** | CLAUDE.md 合规 + bug 检测，0-100 置信度评分，只报告 ≥80 的问题，假阳性过滤决策树 | opus | ⭐⭐⭐ 核心 |
| **comment-analyzer** | 注释准确性分析，防 comment rot，交叉验证注释 vs 实际代码，长期维护价值评估 | - | ⭐ 可选 |
| **pr-test-analyzer** | 测试覆盖质量（行为覆盖 > 行覆盖），1-10 缺口评分，Critical/Important/Nice-to-have 分级 | - | ⭐⭐ 重要 |
| **silent-failure-hunter** | 静默失败检测，empty catch 零容忍，catch 块审计，fallback 必须显式说明 | - | ⭐⭐ 重要 |
| **type-design-analyzer** | 类型设计分析（封装/不变量表达/有用性/强制执行），4 维 1-10 评分，防贫血领域模型 | - | ⭐ 可选 |

### Agent 调用关系

```
┌─────────────────────────────────────────────────────────────────────┐
│                    orchestrator-sisyphus                            │
│                (sisyphus_task() 委派所有工作)                        │
└────────────────────────────┬────────────────────────────────────────┘
                             │
          ┌──────────────────┼──────────────────┐
          │                  │                  │
          ▼                  ▼                  ▼
    ┌───────────┐      ┌───────────┐      ┌───────────┐
    │ Sisyphus  │      │ Sisyphus  │      │  其他专家  │
    │  Junior   │      │  Junior   │      │  Agents   │
    │ (cat=A)   │      │ (cat=B)   │      │           │
    └─────┬─────┘      └─────┬─────┘      └─────┬─────┘
          │                  │                  │
          ▼                  ▼                  ▼
    ┌─────────────────────────────────────────────────┐
    │              探索层 (并行调用)                    │
    │   explore / librarian / multimodal-looker       │
    └─────────────────────────────────────────────────┘
                             │
                             ▼
    ┌─────────────────────────────────────────────────┐
    │              咨询层 (按需调用)                    │
    │        oracle (难题) / metis (前咨询)            │
    │        momus (计划审查)                          │
    └─────────────────────────────────────────────────┘
```

### 必要性图例

| 级别 | 含义 | 数量 |
|------|------|------|
| ⭐⭐⭐ 核心 | 系统运行必需 | 5 |
| ⭐⭐ 重要 | 显著提升质量 | 7 |
| ⭐ 可选 | 场景依赖 | 5 |

---

## 状态机流程

```
INIT → PRD_READY → DESIGN_READY → TASKS_READY → CODE_READY → REVIEW_PASSED → MERGED
         ↑                                         │
         └──────────── 质量不达标返工 ─────────────┘
```

### Profile 起始状态

| Profile | 起始状态 | 适用场景 |
|---------|---------|---------|
| greenfield | INIT | 新项目 |
| add_feature | INIT | 新功能 |
| refactor | INIT | 重构 |
| improve | DESIGN_READY | 优化 |
| iterate | TASKS_READY | 迭代 |
| fix | TASKS_READY | 修复 |

### Strictness 级别

| 级别 | 流程强制 | 必须通过的 Checks |
|------|----------|------------------|
| low | 不强制 PRD/DESIGN/TASKS | tests + typecheck |
| medium | 强制 PRD + DESIGN | tests + typecheck + build |
| high | 强制全流程 | tests + typecheck + build + lint + LSP |

---

## Constitution 红线系统

`spec/CONSTITUTION.md` 是不可妥协规则的唯一来源：

```markdown
# CONSTITUTION

## 安全红线
- [C-SEC-001] 禁止硬编码秘钥/凭证
- [C-SEC-002] 禁止日志输出敏感信息
- [C-SEC-003] SQL 必须参数化，禁止拼接

## 质量红线
- [C-QUAL-001] 所有新功能必须有测试（覆盖率 ≥70%）
- [C-QUAL-002] 禁止使用 any 类型（TypeScript）
- [C-QUAL-003] 公共 API 必须有 JSDoc 注释

## 流程红线
- [C-FLOW-001] 不得跳过 DESIGN 直接写代码（high strictness）
- [C-FLOW-002] 偏离 spec 必须先写 DELTA.md
```

### 机器可读规则格式（rule-validator 用）

```yaml
rules:
  - id: max-function-lines
    type: MUST
    check: function_lines <= 50
    message: "函数不应超过 50 行"
  - id: no-any-type
    type: NEVER
    pattern: ": any"
    message: "禁止使用 any 类型"
```

---

## AI 缺陷缓解装置

| 缺陷 | 缓解机制 | 效果 |
|------|----------|------|
| **循环** | 双层 loop-detector + circuit-breaker | 🟢 高效 |
| **幻觉** | 证据验证 + 多源共识 | 🟡 显著降低 |
| **漂移** | drift-detector + lesson-capture | 🟡 可检测 |
| **协议违背** | 状态机 + rule-validator | 🟢 高效 |
| **上下文衰减** | 检查点 + preemptive-compaction | 🟢 高效 |
| **工具滥用** | tool-limiter + circuit-breaker | 🟢 高效 |
| **指令遗忘** | U-Curve 优化（红线放开头/结尾）| 🟡 显著降低 |

图例: 🟢 高效防护 | 🟡 显著降低 | 🔴 仅监控

---

## 修改指南

| 需求 | 修改位置 |
|-----|---------|
| 改全局规则文本 | `menkan-opencode/src/hooks/menkan-gate/menkan-rules.ts` |
| 改状态机流程 | `menkan-gate/src/menkan/core/state-machine.ts` |
| 改质量检查逻辑 | `menkan-gate/src/hooks/menkan-quality-gate/` |
| 加新 hook | `menkan-gate/src/hooks/` + 适配器注册 |
| 加新 skill | `menkan-gate/src/features/builtin-skills/` |
| 改 AI 缺陷缓解 | `menkan-gate/src/hooks/menkan-*` |
| 加新 Agent | `menkan-opencode/src/agents/` |
| 加新 PR 审查 Agent | `menkan-opencode/src/features/builtin-skills/pr-review-toolkit/agents/` |

---

## /gate 命令

| 命令 | 功能 |
|------|------|
| `/gate status` | 查看当前状态 + 缺失证据 |
| `/gate transition <state>` | 手动转换状态 |
| `/gate override <reason>` | 强制跳过（记录技术债）|
| `/gate history` | 查看状态历史 |
| `/gate run checks` | 运行质量检查 |
| `/gate review-lessons` | 审查待确认的经验教训 |
| `/gate breaker status` | 查看熔断器状态 |
| `/gate breaker reset` | 重置熔断器 |

---

## 配置示例

```json
{
  "menkan": {
    "enabled": true,
    "mode": "full",
    "strictness": "medium",
    "quality_threshold": 0.7,
    "loop_detection": true,
    "rule_validator": {
      "enabled": true,
      "mode": "warn"
    },
    "semantic_validator": {
      "enabled": false
    },
    "lesson_capture": {
      "enabled": true,
      "signals": ["loop_detected", "repeated_file_edit", "abort_then_manual", "repeated_test_fail"]
    },
    "circuit_breaker": {
      "enabled": true,
      "failure_threshold": 3,
      "timeout_seconds": 60
    }
  }
}
```

---

## 核心原则

1. **单中枢原则** — 编排只有一个中枢，Menkan 只做 gating 与记录
2. **轻量 Hook** — 事件监听 + 证据采集 + 触发 skill（异步）
3. **渐进式集成** — 门禁功能作为可选插件，不破坏原有体验
4. **Constitution 为红线** — 不可妥协规则的唯一来源
5. **可追溯性** — PRD 需求有 REQ-xxx 编号，TASKS 必须回指
6. **Living Spec** — 偏离 spec 必须先写 DELTA.md
7. **阶段内自由** — Ralph Loop 可在阶段内自主迭代，阶段间必须过 Gate
8. **闭环学习** — 错误信号自动捕获 → 人工确认 → 规则注入

---

*基于 10 窗口并行实施完成，测试覆盖：222 pass (menkan-gate) + all pass (menkan-opencode)*
