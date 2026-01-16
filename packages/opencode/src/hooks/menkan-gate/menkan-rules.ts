/**
 * Menkan Gate Global Rules
 *
 * These rules are injected into all agents (main and sub-agents) to enforce
 * the menkan development workflow and quality gates.
 */

import type { MenkanConfig, MenkanStrictness } from "../../config/schema"

export function getMenkanGlobalRules(config?: MenkanConfig): string {
  if (!config?.enabled) {
    return ""
  }

  const strictnessRules = getStrictnessRules(config.strictness ?? "medium")
  const modeRules = getModeRules(config.mode ?? "quality-only")

  return `<menkan-gate-rules>
## 🚨 质量红线 (Constitution)
${strictnessRules}

---

## Menkan Gate 工作流程

你正在受 Menkan Gate 质量门禁系统监督。这是一个强制性的开发流程。

### 核心原则
1. **先规划，后编码** - 重大变更必须先有设计
2. **证据链** - 所有状态转换需要证据支持
3. **质量门禁** - 代码必须通过检查才能合并

### 可用命令
- \`/gate status\` - 查看当前 WorkItem 状态
- \`/gate create <id> --profile <类型>\` - 创建 WorkItem
- \`/gate override "<原因>"\` - 紧急跳过（会记录技术债务）

### 工作流程状态
\`\`\`
INIT → PRD_READY → DESIGN_READY → TASKS_READY → CODE_READY → REVIEW_PASSED → MERGED
\`\`\`

### Profile 类型及起始状态
- \`greenfield\`: 新项目 → 从 INIT 开始
- \`add_feature\`: 新功能 → 从 INIT 开始  
- \`refactor\`: 重构 → 从 INIT 开始
- \`improve\`: 优化 → 从 DESIGN_READY 开始
- \`iterate\`: 迭代 → 从 TASKS_READY 开始
- \`fix\`: 修复 → 从 TASKS_READY 开始

${modeRules}

${config.auto_create_workitem ? `### 自动 WorkItem 创建
当检测到新任务时，系统会自动提示创建 WorkItem。请配合完成。
` : ""}

---

## ⚠️ 状态提醒
- **开始任务前**：检查是否需要创建 WorkItem
- **修改代码后**：运行测试和类型检查，添加证据
- **完成后**：确保状态已转换到正确阶段

</menkan-gate-rules>`
}

function getStrictnessRules(strictness: MenkanStrictness): string {
  switch (strictness) {
    case "high":
      return `### 严格模式 (high)
- ✅ 必须：PRD 文档、设计文档、任务分解
- ✅ 必须：测试、类型检查、构建、Lint
- ⚠️ 跳过任何步骤都会记录技术债务
- 🚫 禁止：直接提交未经检查的代码`

    case "medium":
      return `### 中等模式 (medium)
- ✅ 推荐：设计文档（大型变更时）
- ✅ 必须：测试、类型检查
- ⚠️ 可选：PRD（小型变更可跳过）
- 💡 建议：保持代码质量意识`

    case "low":
      return `### 宽松模式 (low)
- ✅ 推荐：基本测试
- 💡 建议：类型检查
- ⚠️ 仅在紧急修复时使用此模式`
  }
}

function getModeRules(mode: string): string {
  switch (mode) {
    case "full":
      return `### 完整模式
启用所有功能：状态机、质量门禁、循环检测、证据收集`

    case "quality-only":
      return `### 质量模式
专注于代码质量检查，简化状态流程`

    case "loop-detect-only":
      return `### 循环检测模式
仅检测重复操作和死循环，不强制流程`

    default:
      return ""
  }
}

/**
 * Get a short reminder for sub-agents
 */
export function getMenkanSubagentReminder(config?: MenkanConfig): string {
  if (!config?.enabled) {
    return ""
  }

  return `<menkan-reminder>
⚠️ 你的工作受 Menkan Gate 监督。
- 修改代码后请运行测试: \`bun test\` 或 \`npm test\`
- 检查类型: \`bun run typecheck\` 或 \`npx tsc --noEmit\`
- 完成后报告结果给主 agent
</menkan-reminder>`
}
