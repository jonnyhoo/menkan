import * as fs from "fs"
import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, SpecQualityInput } from "../types"

interface QualityCheckResult {
  score: number
  issues: string[]
  suggestions: string[]
  passed: boolean
}

function checkPrdQuality(content: string): QualityCheckResult {
  const issues: string[] = []
  const suggestions: string[] = []
  let score = 1.0

  if (!content.includes("REQ-")) {
    issues.push("缺少需求编号 (REQ-xxx)")
    score -= 0.2
  }

  const reqCount = (content.match(/REQ-\d+/g) || []).length
  if (reqCount < 2) {
    suggestions.push("建议至少包含 2 个以上的需求")
    score -= 0.05
  }

  if (!/##\s*(功能需求|functional|requirements)/i.test(content)) {
    issues.push("缺少功能需求章节")
    score -= 0.15
  }

  if (!/\*\*AC\*\*:|##\s*(验收标准|acceptance)/i.test(content)) {
    issues.push("缺少验收标准 (AC)")
    score -= 0.2
  }

  if (!/##\s*(非功能需求|non-functional|NFR)/i.test(content)) {
    suggestions.push("建议添加非功能需求章节")
    score -= 0.05
  }

  if (!/##\s*(约束|constraints)/i.test(content)) {
    suggestions.push("建议添加约束条件章节")
    score -= 0.03
  }

  if (content.length < 500) {
    issues.push("PRD 内容过于简略")
    score -= 0.1
  }

  const acMatches = content.match(/\d+\.\s+.+/g) || []
  if (acMatches.length < 3) {
    suggestions.push("验收标准数量较少，建议更详细的 AC")
    score -= 0.05
  }

  return {
    score: Math.max(0, score),
    issues,
    suggestions,
    passed: score >= 0.7,
  }
}

function checkDesignQuality(content: string): QualityCheckResult {
  const issues: string[] = []
  const suggestions: string[] = []
  let score = 1.0

  if (!/##\s*(架构|architecture)/i.test(content)) {
    issues.push("缺少架构设计章节")
    score -= 0.2
  }

  if (!/##\s*(接口|interface|api)/i.test(content)) {
    issues.push("缺少接口定义章节")
    score -= 0.15
  }

  if (!/##\s*(数据模型|data model|schema)/i.test(content)) {
    suggestions.push("建议添加数据模型章节")
    score -= 0.05
  }

  if (!/##\s*(安全|security)/i.test(content)) {
    suggestions.push("建议添加安全考虑章节")
    score -= 0.05
  }

  if (!/##\s*(错误处理|error)/i.test(content)) {
    suggestions.push("建议添加错误处理章节")
    score -= 0.03
  }

  if (!/##\s*(测试|test)/i.test(content)) {
    suggestions.push("建议添加测试策略章节")
    score -= 0.05
  }

  if (!/```(typescript|ts|javascript|js|python|go|rust)/i.test(content)) {
    suggestions.push("建议包含代码示例")
    score -= 0.05
  }

  if (!/REQ-\d+/i.test(content)) {
    issues.push("缺少需求追溯 (应引用 PRD 中的 REQ-xxx)")
    score -= 0.1
  }

  if (content.length < 800) {
    issues.push("DESIGN 内容过于简略")
    score -= 0.1
  }

  return {
    score: Math.max(0, score),
    issues,
    suggestions,
    passed: score >= 0.7,
  }
}

function checkTasksQuality(content: string): QualityCheckResult {
  const issues: string[] = []
  const suggestions: string[] = []
  let score = 1.0

  const taskMatches = content.match(/- \[ \]/g) || []
  if (taskMatches.length === 0) {
    issues.push("缺少任务列表 (应使用 - [ ] 格式)")
    score -= 0.3
  } else if (taskMatches.length < 3) {
    suggestions.push("任务数量较少，考虑是否需要更细粒度的任务拆分")
    score -= 0.05
  }

  if (!/refs:\s*\[REQ-/i.test(content)) {
    issues.push("任务缺少需求引用 (refs: [REQ-xxx])")
    score -= 0.2
  }

  const refsCount = (content.match(/refs:\s*\[REQ-/g) || []).length
  if (refsCount > 0 && refsCount < taskMatches.length * 0.5) {
    suggestions.push("部分任务缺少需求引用，建议补充")
    score -= 0.05
  }

  if (!/估时|estimate|hour|h\b/im.test(content)) {
    suggestions.push("建议为任务添加时间估算")
    score -= 0.05
  }

  if (taskMatches.length > 30) {
    suggestions.push("任务数量过多，考虑分组或拆分为子任务")
    score -= 0.05
  }

  if (content.length < 200) {
    issues.push("TASKS 内容过于简略")
    score -= 0.1
  }

  return {
    score: Math.max(0, score),
    issues,
    suggestions,
    passed: score >= 0.7,
  }
}

async function execute(_ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const qualityInput = input as SpecQualityInput

  if (!qualityInput.filePath) {
    return createErrorOutput("缺少 filePath 参数")
  }

  if (!fs.existsSync(qualityInput.filePath)) {
    return createErrorOutput(`文件不存在: ${qualityInput.filePath}`)
  }

  const content = fs.readFileSync(qualityInput.filePath, "utf-8")
  
  let result: QualityCheckResult
  const specType = qualityInput.specType || detectSpecType(qualityInput.filePath)

  switch (specType) {
    case "prd":
      result = checkPrdQuality(content)
      break
    case "design":
      result = checkDesignQuality(content)
      break
    case "tasks":
      result = checkTasksQuality(content)
      break
    default:
      return createErrorOutput(`未知的规格类型: ${specType}`)
  }

  const statusIcon = result.passed ? "✅" : "⚠️"
  const issueList = result.issues.length > 0
    ? "\n问题:\n" + result.issues.map(i => `  ❌ ${i}`).join("\n")
    : ""
  const suggestionList = result.suggestions.length > 0
    ? "\n建议:\n" + result.suggestions.map(s => `  💡 ${s}`).join("\n")
    : ""

  return createSkillOutput({
    message: `${statusIcon} ${specType.toUpperCase()} 质量评估: ${(result.score * 100).toFixed(0)}%${issueList}${suggestionList}`,
    data: result as unknown as Record<string, unknown>,
  })
}

function detectSpecType(filePath: string): "prd" | "design" | "tasks" {
  const lower = filePath.toLowerCase()
  if (lower.includes("prd")) return "prd"
  if (lower.includes("design")) return "design"
  if (lower.includes("task")) return "tasks"
  return "prd"
}

export const menkanSpecQuality: Skill = {
  name: "menkan-spec-quality",
  description: "评估 PRD/DESIGN/TASKS 文档质量",
  execute,
}

export default menkanSpecQuality
