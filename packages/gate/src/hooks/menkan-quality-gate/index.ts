import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig, Evidence } from "../../menkan/core/types"
import { createStorageContext, saveWorkItem, getCurrentCommit, computeFileHash } from "../../menkan/core/storage"
import { addEvidence } from "../../menkan/core/state-machine"
import { v4 as uuidv4 } from "uuid"
import * as path from "path"

const SPEC_FILE_PATTERNS = [
  { pattern: /PRD\.md$/i, type: "prd" as const },
  { pattern: /DESIGN\.md$/i, type: "design" as const },
  { pattern: /TASKS\.md$/i, type: "tasks" as const },
]

interface SpecQualityCheck {
  type: "prd" | "design" | "tasks"
  filePath: string
  score: number
  issues: string[]
  suggestions: string[]
}

function detectSpecFile(filePath: string): { type: "prd" | "design" | "tasks"; matched: boolean } {
  for (const spec of SPEC_FILE_PATTERNS) {
    if (spec.pattern.test(filePath)) {
      return { type: spec.type, matched: true }
    }
  }
  return { type: "prd", matched: false }
}

function calculatePrdScore(content: string): SpecQualityCheck {
  const issues: string[] = []
  const suggestions: string[] = []
  let score = 1.0

  if (!content.includes("REQ-")) {
    issues.push("缺少需求编号 (REQ-xxx)")
    score -= 0.2
  }

  if (!/##\s*(功能需求|functional|requirements)/i.test(content)) {
    issues.push("缺少功能需求章节")
    score -= 0.15
  }

  if (!/##\s*(验收标准|acceptance|AC)/i.test(content) && !/\*\*AC\*\*:/i.test(content)) {
    issues.push("缺少验收标准 (AC)")
    suggestions.push("每个需求应包含可测试的验收标准")
    score -= 0.2
  }

  if (!/##\s*(非功能需求|non-functional|NFR)/i.test(content)) {
    suggestions.push("建议添加非功能需求章节")
    score -= 0.05
  }

  if (content.length < 200) {
    issues.push("PRD 内容过于简略")
    score -= 0.15
  }

  return {
    type: "prd",
    filePath: "",
    score: Math.max(0, score),
    issues,
    suggestions,
  }
}

function calculateDesignScore(content: string): SpecQualityCheck {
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

  if (!/```(typescript|ts|javascript|js|python|go|rust)/i.test(content)) {
    suggestions.push("建议包含代码示例")
    score -= 0.05
  }

  if (content.length < 300) {
    issues.push("DESIGN 内容过于简略")
    score -= 0.15
  }

  return {
    type: "design",
    filePath: "",
    score: Math.max(0, score),
    issues,
    suggestions,
  }
}

function calculateTasksScore(content: string): SpecQualityCheck {
  const issues: string[] = []
  const suggestions: string[] = []
  let score = 1.0

  const taskMatches = content.match(/- \[ \]/g) || []
  if (taskMatches.length === 0) {
    issues.push("缺少任务列表")
    score -= 0.3
  }

  if (!/refs:\s*\[REQ-/i.test(content)) {
    issues.push("任务缺少需求引用 (refs: [REQ-xxx])")
    suggestions.push("每个任务应关联到 PRD 中的需求")
    score -= 0.2
  }

  if (!/估时|estimate|hour|h$/im.test(content)) {
    suggestions.push("建议为每个任务添加时间估算")
    score -= 0.05
  }

  if (taskMatches.length > 20) {
    suggestions.push("任务数量较多，考虑进一步拆分为子任务组")
    score -= 0.05
  }

  return {
    type: "tasks",
    filePath: "",
    score: Math.max(0, score),
    issues,
    suggestions,
  }
}

function evaluateSpecQuality(type: "prd" | "design" | "tasks", content: string): SpecQualityCheck {
  switch (type) {
    case "prd":
      return calculatePrdScore(content)
    case "design":
      return calculateDesignScore(content)
    case "tasks":
      return calculateTasksScore(content)
  }
}

async function handlePostToolUse(ctx: HookContext): Promise<HookResult> {
  if (!ctx.toolName || !ctx.toolResult) {
    return createHookResult()
  }

  const result = ctx.toolResult as Record<string, unknown>
  const filePath = (result.path || result.file_path || "") as string
  
  if (!filePath) {
    return createHookResult()
  }

  const { type, matched } = detectSpecFile(filePath)
  if (!matched) {
    return createHookResult()
  }

  const content = (result.content || "") as string
  if (!content) {
    return createHookResult()
  }

  const qualityCheck = evaluateSpecQuality(type, content)
  qualityCheck.filePath = filePath

  if (qualityCheck.score < ctx.config.quality_threshold) {
    const issueList = qualityCheck.issues.map(i => `  ❌ ${i}`).join("\n")
    const suggestionList = qualityCheck.suggestions.map(s => `  💡 ${s}`).join("\n")
    
    const message = [
      `⚠️ ${type.toUpperCase()} 质量检查`,
      `文件: ${path.basename(filePath)}`,
      `得分: ${(qualityCheck.score * 100).toFixed(0)}% (阈值: ${ctx.config.quality_threshold * 100}%)`,
      "",
      "问题:",
      issueList || "  无",
      "",
      "建议:",
      suggestionList || "  无",
      "",
      "TODO: 修复以上问题后重新生成",
    ].join("\n")

    return createHookResult({
      async: true,
      message,
      data: {
        qualityCheck,
        action: "quality_below_threshold",
        todo: `修复 ${type.toUpperCase()} 质量问题`,
      },
    })
  }

  if (ctx.workItem && ctx.workItemId) {
    const storage = createStorageContext(ctx.config, ctx.projectPath)
    const commit = getCurrentCommit(ctx.projectPath)
    const hash = computeFileHash(filePath)

    const evidence: Evidence = {
      id: uuidv4(),
      type: "artifact",
      ref: filePath,
      produced_by: `menkan-quality-gate:${type}`,
      timestamp: new Date().toISOString(),
      commit: commit ?? undefined,
      hash: hash ?? undefined,
      metadata: {
        qualityScore: qualityCheck.score,
        issues: qualityCheck.issues,
        suggestions: qualityCheck.suggestions,
      },
    }

    const updated = addEvidence(ctx.workItem, evidence)
    saveWorkItem(storage.storagePath, updated)
  }

  return createHookResult({
    async: true,
    message: `✅ ${type.toUpperCase()} 质量检查通过 (${(qualityCheck.score * 100).toFixed(0)}%)`,
    data: { qualityCheck, action: "quality_passed" },
  })
}

export const menkanQualityGate: Hook = {
  name: "menkan-quality-gate",
  triggers: ["post-tool-use"],
  priority: 90,

  enabled: (config: MenkanConfig) => {
    return config.enabled && config.mode !== "loop-detect-only"
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    if (ctx.trigger === "post-tool-use") {
      return handlePostToolUse(ctx)
    }
    return createHookResult()
  },
}

export default menkanQualityGate
