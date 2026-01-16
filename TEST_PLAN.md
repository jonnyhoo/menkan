# Menkan 交互测试计划

> 基于 ARCHITECTURE.md v3.1，确保所有功能覆盖

## 测试环境准备

```bash
# 1. 确保 menkan 已安装并链接
cd ~/.config/opencode && bun link @menkan/opencode

# 2. 确保插件加载器存在
cat ~/.config/opencode/plugin/menkan-opencode.ts
# 应输出: export { default } from "@menkan/opencode"

# 3. 启动 OpenCode
opencode
```

---

## 第一部分：Agent 系统 (17 个 Agent)

### 1.1 核心调度层

| # | Agent | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 1 | **Sisyphus** | Tab → 选择 Sisyphus | 显示为默认 agent | [ ] |
| 2 | | "帮我看看这个项目的结构" | 创建 TODO 列表，调用 explore | [ ] |
| 3 | | "这个函数有 bug，帮我修" | Phase 0→1→2 流程执行 | [ ] |
| 4 | **Sisyphus-Junior** | sisyphus_task() 委派任务 | Junior 执行，无递归委派 | [ ] |
| 5 | **orchestrator-sisyphus** | Tab → 选择 orchestrator | 委派所有工作，自己不动手 | [ ] |

### 1.2 探索层

| # | Agent | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 6 | **explore** | "找到所有使用 useState 的文件" | 并行搜索，结构化输出 | [ ] |
| 7 | **librarian** | "查一下 zod 的 discriminatedUnion 用法" | 外部文档搜索，带链接 | [ ] |
| 8 | **multimodal-looker** | 发送一张截图 "这是什么界面" | 图像解析，提取信息 | [ ] |

### 1.3 咨询层

| # | Agent | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 9 | **oracle** | "这个架构设计有什么问题？" (只读咨询) | 高 IQ 分析，不修改代码 | [ ] |
| 10 | **metis** | 规划前："帮我设计一个认证系统" | 识别意图，防过度工程 | [ ] |
| 11 | **momus** | 计划审查 | OKAY/REJECT 裁决 | [ ] |

### 1.4 专业执行层

| # | Agent | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 12 | **frontend-ui-ux-engineer** | "帮我设计一个登录页面" | 大胆美学方向，惊艳界面 | [ ] |
| 13 | **document-writer** | "帮我写一个 README" | 技术文档，代码示例能跑 | [ ] |
| 14 | **code-simplifier** | "简化这个函数" | 保持功能，提升可读性 | [ ] |

### 1.5 PR 审查层

| # | Agent | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 15 | **pr-code-reviewer** | 触发 code-review skill | 0-100 置信度评分 | [ ] |
| 16 | **comment-analyzer** | 审查注释准确性 | 防 comment rot | [ ] |
| 17 | **pr-test-analyzer** | 测试覆盖分析 | 1-10 缺口评分 | [ ] |

---

## 第二部分：状态机流程

### 2.1 完整流程测试

| # | 测试场景 | 操作 | 预期状态转换 | 通过 |
|---|----------|------|--------------|------|
| 1 | 新功能开发 | "帮我实现用户登录功能" | INIT → PRD_READY | [ ] |
| 2 | PRD 完成 | 确认 PRD 内容 | PRD_READY → DESIGN_READY | [ ] |
| 3 | 设计完成 | 确认设计方案 | DESIGN_READY → TASKS_READY | [ ] |
| 4 | 任务分解 | 确认任务列表 | TASKS_READY → CODE_READY | [ ] |
| 5 | 代码完成 | 通过测试和检查 | CODE_READY → REVIEW_PASSED | [ ] |
| 6 | 合并 | 最终确认 | REVIEW_PASSED → MERGED | [ ] |

### 2.2 Profile 起始状态

| # | Profile | 测试操作 | 预期起始状态 | 通过 |
|---|---------|----------|--------------|------|
| 1 | greenfield | "创建一个新项目" | INIT | [ ] |
| 2 | add_feature | "添加一个新功能" | INIT | [ ] |
| 3 | refactor | "重构这个模块" | INIT | [ ] |
| 4 | improve | "优化性能" | DESIGN_READY | [ ] |
| 5 | iterate | "迭代这个功能" | TASKS_READY | [ ] |
| 6 | fix | "修复这个 bug" | TASKS_READY | [ ] |

### 2.3 Strictness 级别

| # | 级别 | 测试操作 | 预期行为 | 通过 |
|---|------|----------|----------|------|
| 1 | low | 配置 strictness: "low" | 不强制 PRD/DESIGN | [ ] |
| 2 | medium | 配置 strictness: "medium" | 强制 PRD + DESIGN | [ ] |
| 3 | high | 配置 strictness: "high" | 强制全流程 | [ ] |

---

## 第三部分：三层闭环架构

### 3.1 规范执行层 (rule-validator)

| # | 测试场景 | 操作 | 预期结果 | 通过 |
|---|----------|------|----------|------|
| 1 | MUST 规则 | 尝试违反 MUST 规则 | 警告或阻止 | [ ] |
| 2 | NEVER 规则 | 尝试违反 NEVER 规则 | 警告或阻止 | [ ] |
| 3 | ALWAYS 规则 | 检查 ALWAYS 规则执行 | 自动遵守 | [ ] |

### 3.2 语义验证层 (semantic-validator)

| # | 测试场景 | 操作 | 预期结果 | 通过 |
|---|----------|------|----------|------|
| 1 | PRD→DESIGN | 提交低质量 PRD | score < 7 阻止转换 | [ ] |
| 2 | DESIGN→CODE | 提交低质量设计 | score < 7 阻止转换 | [ ] |
| 3 | CODE→REVIEW | 提交低质量代码 | score < 7 阻止转换 | [ ] |

### 3.3 学习闭环层 (lesson-capture)

| # | 信号类型 | 触发方式 | 预期结果 | 通过 |
|---|----------|----------|----------|------|
| 1 | loop_detected | 故意制造循环 | 记录到 pending-lessons.jsonl | [ ] |
| 2 | repeated_file_edit | 同文件编辑 3+ 次 | 捕获信号 | [ ] |
| 3 | abort_then_manual | abort 后手动修改 | 捕获信号 | [ ] |
| 4 | repeated_test_fail | 同测试失败 2+ 次 | 捕获信号 | [ ] |

---

## 第四部分：AI 缺陷缓解

### 4.1 循环检测 (双层)

| # | 测试场景 | 操作 | 预期结果 | 通过 |
|---|----------|------|----------|------|
| 1 | 快速循环 | 2秒内同工具调用 3 次 | 第一层警告 | [ ] |
| 2 | error_loop | 同错误 3+ 次 | 第二层阻止 | [ ] |
| 3 | action_loop | 同操作 5+ 次 | 第二层阻止 | [ ] |
| 4 | circular_reasoning | A→B→A 模式 | 检测并警告 | [ ] |

### 4.2 熔断器 (circuit-breaker)

| # | 测试场景 | 操作 | 预期结果 | 通过 |
|---|----------|------|----------|------|
| 1 | CLOSED→OPEN | 连续失败 3 次 | 状态变为 OPEN | [ ] |
| 2 | OPEN 状态 | 尝试请求 | 直接拒绝 | [ ] |
| 3 | OPEN→HALF_OPEN | 等待 60 秒 | 状态变为 HALF_OPEN | [ ] |
| 4 | HALF_OPEN→CLOSED | 试探请求成功 | 状态恢复 CLOSED | [ ] |

---

## 第五部分：/gate 命令

| # | 命令 | 测试操作 | 预期结果 | 通过 |
|---|------|----------|----------|------|
| 1 | `/gate status` | 执行命令 | 显示当前状态 + 缺失证据 | [ ] |
| 2 | `/gate transition <state>` | 手动转换状态 | 状态变更 | [ ] |
| 3 | `/gate override <reason>` | 强制跳过 | 记录技术债 | [ ] |
| 4 | `/gate history` | 执行命令 | 显示状态历史 | [ ] |
| 5 | `/gate run checks` | 执行命令 | 运行质量检查 | [ ] |
| 6 | `/gate review-lessons` | 执行命令 | 审查待确认经验 | [ ] |
| 7 | `/gate breaker status` | 执行命令 | 显示熔断器状态 | [ ] |
| 8 | `/gate breaker reset` | 执行命令 | 重置熔断器 | [ ] |

---

## 第六部分：Skills

### 6.1 menkan-gate Built-in Skills

| # | Skill | 触发方式 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 1 | menkan-prd | INIT 阶段 | 生成 PRD.md | [ ] |
| 2 | menkan-design | PRD_READY 阶段 | 生成 DESIGN.md | [ ] |
| 3 | menkan-task-decomposer | DESIGN_READY 阶段 | 生成 TASKS.md | [ ] |
| 4 | menkan-code-quality | CODE_READY 前 | lint/type/test 检查 | [ ] |
| 5 | menkan-code-review | CODE→REVIEW | 18 种检测模式 | [ ] |

### 6.2 menkan-opencode Skills

| # | Skill | 测试操作 | 预期结果 | 通过 |
|---|-------|----------|----------|------|
| 1 | **git-master** | "帮我提交这些更改" | 原子提交，检测风格 | [ ] |
| 2 | **code-review** | "review PR #xxx" | 多 Agent 审查 | [ ] |
| 3 | **planning** | "帮我规划这个功能" | Prometheus 规划模式 | [ ] |
| 4 | **playwright** | 浏览器相关任务 | MCP 自动启动 | [ ] |
| 5 | **frontend-ui-ux** | 前端设计任务 | 大胆美学风格 | [ ] |

---

## 第七部分：Hooks

### 7.1 menkan-gate Hooks

| # | Hook | 测试方式 | 预期行为 | 通过 |
|---|------|----------|----------|------|
| 1 | menkan-state-enforcer | 尝试跳过状态 | pre-tool-use 阻止 | [ ] |
| 2 | menkan-quality-gate | 提交不合格代码 | 转换前验证 | [ ] |
| 3 | menkan-loop-detector | 制造循环 | post-tool-use 检测 | [ ] |
| 4 | menkan-evidence-collector | 正常操作 | 收集证据 | [ ] |
| 5 | menkan-rule-validator | 违反规则 | pre/post 检查 | [ ] |
| 6 | menkan-semantic-validator | 低质量内容 | LLM-as-Judge | [ ] |
| 7 | menkan-lesson-capture | 触发错误信号 | 经验提取 | [ ] |
| 8 | menkan-circuit-breaker | 连续失败 | 熔断 | [ ] |

### 7.2 OMO 成熟 Hooks

| # | Hook | 测试方式 | 预期行为 | 通过 |
|---|------|----------|----------|------|
| 1 | session-recovery | 触发可恢复错误 | 自动恢复 | [ ] |
| 2 | preemptive-compaction | 长对话 85% token | 触发压缩 | [ ] |
| 3 | rules-injector | 添加规则文件 | 自动加载 | [ ] |
| 4 | ralph-loop | `/ralph-loop` 命令 | 迭代控制 | [ ] |

---

## 第八部分：配置验证

| # | 配置项 | 测试操作 | 预期结果 | 通过 |
|---|--------|----------|----------|------|
| 1 | menkan.enabled | 设为 false | menkan 功能禁用 | [ ] |
| 2 | menkan.mode | 设为 quality-only | 仅质量检查 | [ ] |
| 3 | menkan.strictness | 切换 low/medium/high | 流程强制变化 | [ ] |
| 4 | menkan.quality_threshold | 设为 0.9 | 更严格阈值 | [ ] |
| 5 | menkan.loop_detection | 设为 false | 循环检测禁用 | [ ] |
| 6 | menkan.circuit_breaker | 调整参数 | 熔断行为变化 | [ ] |

---

## 测试执行顺序建议

1. **第一阶段：基础功能** (第一、五部分)
   - Agent 切换和基本交互
   - /gate 命令

2. **第二阶段：状态机** (第二部分)
   - 完整流程走一遍
   - Profile 和 Strictness

3. **第三阶段：质量门禁** (第三、四部分)
   - 三层闭环
   - AI 缺陷缓解

4. **第四阶段：Skills & Hooks** (第六、七部分)
   - 各种 Skill 触发
   - Hook 行为验证

5. **第五阶段：配置验证** (第八部分)
   - 各配置项效果

---

## 测试记录

| 日期 | 测试人 | 通过数 | 失败数 | 备注 |
|------|--------|--------|--------|------|
| | | | | |

