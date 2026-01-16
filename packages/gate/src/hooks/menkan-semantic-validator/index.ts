import * as fs from "node:fs"
import * as path from "node:path"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig, State } from "../../menkan/core/types"

// ============================================================================
// Type Definitions
// ============================================================================

export type IssueSeverity = "error" | "warning" | "info"

export interface SemanticIssue {
  severity: IssueSeverity
  location?: string
  reason: string
}

export interface SemanticValidationResult {
  score: number  // 1-10
  passed: boolean  // score >= threshold
  issues: SemanticIssue[]
  rawResponse?: string
}

export interface SemanticValidationConfig {
  enabled: boolean
  threshold: number  // default 7
  timeoutMs: number  // default 30000
}

export type CheckpointType = 
  | "prd-to-design"      // PRD_READY → DESIGN_READY
  | "design-to-tasks"    // DESIGN_READY → TASKS_READY  
  | "code-to-review"     // CODE_READY → REVIEW_PASSED

export interface CheckpointContext {
  type: CheckpointType
  fromState: State
  toState: State
  projectPath: string
  artifacts: {
    prd?: string
    design?: string
    tasks?: string
    code?: string[]
  }
}

// ============================================================================
// LLM Provider Abstraction
// ============================================================================

export interface LLMProvider {
  name: string
  call(prompt: string, options?: { timeoutMs?: number }): Promise<string>
}

// Default implementation - can be replaced via dependency injection
let currentLLMProvider: LLMProvider | null = null

export function setLLMProvider(provider: LLMProvider): void {
  currentLLMProvider = provider
}

export function getLLMProvider(): LLMProvider | null {
  return currentLLMProvider
}

// ============================================================================
// Prompt Templates
// ============================================================================

const PROMPT_TEMPLATES = {
  "prd-to-design": `你是一个软件设计评审专家。请评估以下设计文档是否完整覆盖了 PRD 中的所有需求。

## PRD 内容
\`\`\`
{{prd}}
\`\`\`

## 设计文档
\`\`\`
{{design}}
\`\`\`

## 评估标准
1. 功能完整性：设计是否覆盖了 PRD 中列出的所有功能需求
2. 非功能需求：性能、安全、可扩展性等要求是否被考虑
3. 接口设计：API/接口设计是否清晰、合理
4. 数据模型：数据结构设计是否满足需求
5. 边界情况：是否考虑了异常和边界情况

## 输出格式
请严格按照以下 JSON 格式输出：
{
  "score": <1-10的整数>,
  "issues": [
    {"severity": "error|warning|info", "location": "可选的位置描述", "reason": "问题描述"}
  ],
  "summary": "简短的总结"
}

只输出 JSON，不要添加其他内容。`,

  "design-to-tasks": `你是一个项目管理专家。请评估以下任务分解是否合理地覆盖了设计文档中的所有实现点。

## 设计文档
\`\`\`
{{design}}
\`\`\`

## 任务分解
\`\`\`
{{tasks}}
\`\`\`

## 评估标准
1. 覆盖完整性：所有设计点是否都有对应的任务
2. 粒度合理性：任务粒度是否适中，不太大也不太小
3. 依赖关系：任务之间的依赖是否清晰
4. 可测试性：每个任务是否有明确的完成标准
5. 估算合理性：如果有估算，是否合理

## 输出格式
请严格按照以下 JSON 格式输出：
{
  "score": <1-10的整数>,
  "issues": [
    {"severity": "error|warning|info", "location": "可选的位置描述", "reason": "问题描述"}
  ],
  "summary": "简短的总结"
}

只输出 JSON，不要添加其他内容。`,

  "code-to-review": `你是一个代码评审专家。请评估以下代码的质量。

## 代码文件
{{code}}

## 评估标准
1. 代码正确性：逻辑是否正确，是否可能有 bug
2. 代码质量：可读性、可维护性
3. 最佳实践：是否遵循了语言/框架的最佳实践
4. 安全性：是否存在潜在的安全问题
5. 性能：是否有明显的性能问题

## 输出格式
请严格按照以下 JSON 格式输出：
{
  "score": <1-10的整数>,
  "issues": [
    {"severity": "error|warning|info", "location": "文件名:行号", "reason": "问题描述"}
  ],
  "summary": "简短的总结"
}

只输出 JSON，不要添加其他内容。`,
}

// ============================================================================
// Artifact Loading
// ============================================================================

const ARTIFACT_PATHS = {
  prd: ["PRD.md", "spec/PRD.md", ".menkan/PRD.md", "docs/PRD.md"],
  design: ["DESIGN.md", "spec/DESIGN.md", ".menkan/DESIGN.md", "docs/DESIGN.md"],
  tasks: ["TASKS.md", "spec/TASKS.md", ".menkan/TASKS.md", "docs/TASKS.md"],
}

function findArtifact(projectPath: string, type: keyof typeof ARTIFACT_PATHS): string | null {
  for (const relPath of ARTIFACT_PATHS[type]) {
    const fullPath = path.join(projectPath, relPath)
    if (fs.existsSync(fullPath)) {
      try {
        return fs.readFileSync(fullPath, "utf-8")
      } catch {
        continue
      }
    }
  }
  return null
}

function findRecentlyModifiedCode(_projectPath: string, _maxFiles: number = 5): string[] {
  // For now, return empty - in production this would:
  // 1. Check git diff to find recently modified files
  // 2. Or check file modification times
  // 3. Filter to only code files
  return []
}

function loadArtifacts(
  projectPath: string,
  checkpoint: CheckpointType
): CheckpointContext["artifacts"] {
  const artifacts: CheckpointContext["artifacts"] = {}

  switch (checkpoint) {
    case "prd-to-design":
      artifacts.prd = findArtifact(projectPath, "prd") ?? undefined
      artifacts.design = findArtifact(projectPath, "design") ?? undefined
      break
    case "design-to-tasks":
      artifacts.design = findArtifact(projectPath, "design") ?? undefined
      artifacts.tasks = findArtifact(projectPath, "tasks") ?? undefined
      break
    case "code-to-review":
      artifacts.code = findRecentlyModifiedCode(projectPath)
      break
  }

  return artifacts
}

// ============================================================================
// Prompt Building
// ============================================================================

function buildPrompt(checkpoint: CheckpointType, artifacts: CheckpointContext["artifacts"]): string {
  const template = PROMPT_TEMPLATES[checkpoint]
  
  switch (checkpoint) {
    case "prd-to-design":
      return template
        .replace("{{prd}}", artifacts.prd || "(PRD 文档未找到)")
        .replace("{{design}}", artifacts.design || "(设计文档未找到)")
    
    case "design-to-tasks":
      return template
        .replace("{{design}}", artifacts.design || "(设计文档未找到)")
        .replace("{{tasks}}", artifacts.tasks || "(任务文档未找到)")
    
    case "code-to-review":
      const codeContent = artifacts.code?.length 
        ? artifacts.code.map((f, i) => `### 文件 ${i + 1}\n\`\`\`\n${f}\n\`\`\``).join("\n\n")
        : "(没有找到需要评审的代码文件)"
      return template.replace("{{code}}", codeContent)
  }
}

// ============================================================================
// Response Parsing
// ============================================================================

function parseValidationResponse(response: string): SemanticValidationResult | null {
  try {
    // Try to extract JSON from response (in case there's extra text)
    const jsonMatch = response.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      return null
    }

    const parsed = JSON.parse(jsonMatch[0])
    
    // Validate score
    const score = typeof parsed.score === "number" 
      ? Math.max(1, Math.min(10, Math.round(parsed.score)))
      : 5

    // Parse issues
    const issues: SemanticIssue[] = []
    if (Array.isArray(parsed.issues)) {
      for (const issue of parsed.issues) {
        if (issue && typeof issue.reason === "string") {
          issues.push({
            severity: ["error", "warning", "info"].includes(issue.severity) 
              ? issue.severity 
              : "warning",
            location: typeof issue.location === "string" ? issue.location : undefined,
            reason: issue.reason,
          })
        }
      }
    }

    return {
      score,
      passed: false, // Will be set by caller based on threshold
      issues,
      rawResponse: response,
    }
  } catch {
    return null
  }
}

// ============================================================================
// Core Validation Logic
// ============================================================================

export async function runSemanticValidation(
  ctx: CheckpointContext,
  config: SemanticValidationConfig
): Promise<SemanticValidationResult> {
  const provider = getLLMProvider()
  
  // No LLM provider configured - pass with warning
  if (!provider) {
    return {
      score: 10,
      passed: true,
      issues: [{
        severity: "warning",
        reason: "语义验证跳过：未配置 LLM Provider",
      }],
    }
  }

  const prompt = buildPrompt(ctx.type, ctx.artifacts)

  try {
    const response = await Promise.race([
      provider.call(prompt, { timeoutMs: config.timeoutMs }),
      new Promise<never>((_, reject) => 
        setTimeout(() => reject(new Error("LLM 调用超时")), config.timeoutMs)
      ),
    ])

    const result = parseValidationResponse(response)
    
    if (!result) {
      // Parsing failed - pass with warning
      return {
        score: config.threshold,
        passed: true,
        issues: [{
          severity: "warning",
          reason: "语义验证响应解析失败，默认通过",
        }],
        rawResponse: response,
      }
    }

    result.passed = result.score >= config.threshold
    return result

  } catch (error) {
    // LLM call failed - pass with warning (as per spec)
    return {
      score: config.threshold,
      passed: true,
      issues: [{
        severity: "warning",
        reason: `语义验证调用失败: ${error instanceof Error ? error.message : "未知错误"}，默认通过`,
      }],
    }
  }
}

// ============================================================================
// Checkpoint Detection
// ============================================================================

function detectTransition(
  ctx: HookContext
): { from: State; to: State; checkpoint: CheckpointType } | null {
  // This hook triggers on state transitions
  // We detect transition from workItem state changes or from tool calls
  // that indicate state advancement
  
  const workItem = ctx.workItem
  if (!workItem) {
    return null
  }

  // Check for recent transition in history
  if (workItem.history.length > 0) {
    const lastTransition = workItem.history[workItem.history.length - 1]
    const checkpoint = getCheckpoint(lastTransition.from, lastTransition.to)
    if (checkpoint) {
      return {
        from: lastTransition.from,
        to: lastTransition.to,
        checkpoint,
      }
    }
  }

  return null
}

function getCheckpoint(from: State, to: State): CheckpointType | null {
  if (from === "PRD_READY" && to === "DESIGN_READY") {
    return "prd-to-design"
  }
  if (from === "DESIGN_READY" && to === "TASKS_READY") {
    return "design-to-tasks"
  }
  if (from === "CODE_READY" && to === "REVIEW_PASSED") {
    return "code-to-review"
  }
  return null
}

// ============================================================================
// Session State
// ============================================================================

interface SemanticValidatorState {
  lastValidation?: {
    checkpoint: CheckpointType
    result: SemanticValidationResult
    timestamp: number
  }
  validationHistory: Array<{
    checkpoint: CheckpointType
    score: number
    passed: boolean
    timestamp: number
  }>
}

const sessionStates = new Map<string, SemanticValidatorState>()

function getOrCreateState(projectPath: string): SemanticValidatorState {
  let state = sessionStates.get(projectPath)
  if (!state) {
    state = { validationHistory: [] }
    sessionStates.set(projectPath, state)
  }
  return state
}

export function resetSemanticValidatorState(projectPath: string): void {
  sessionStates.delete(projectPath)
}

export function getSemanticValidatorState(projectPath: string): SemanticValidatorState | undefined {
  return sessionStates.get(projectPath)
}

// ============================================================================
// Hook Handlers
// ============================================================================

function getSemanticConfig(config: MenkanConfig): SemanticValidationConfig {
  const semanticConfig = (config as MenkanConfig & { 
    semantic_validation?: Partial<SemanticValidationConfig> 
  }).semantic_validation
  
  return {
    enabled: semanticConfig?.enabled ?? false,
    threshold: semanticConfig?.threshold ?? 7,
    timeoutMs: semanticConfig?.timeoutMs ?? 30000,
  }
}

/**
 * Handle state transition - run semantic validation
 */
async function handleStateTransition(ctx: HookContext): Promise<HookResult> {
  const semanticConfig = getSemanticConfig(ctx.config)
  
  // Not enabled - skip silently
  if (!semanticConfig.enabled) {
    return createHookResult()
  }

  const transition = detectTransition(ctx)
  if (!transition) {
    return createHookResult()
  }

  const state = getOrCreateState(ctx.projectPath)
  
  // Load artifacts for this checkpoint
  const artifacts = loadArtifacts(ctx.projectPath, transition.checkpoint)
  
  const checkpointCtx: CheckpointContext = {
    type: transition.checkpoint,
    fromState: transition.from,
    toState: transition.to,
    projectPath: ctx.projectPath,
    artifacts,
  }

  const result = await runSemanticValidation(checkpointCtx, semanticConfig)
  
  // Record validation
  state.lastValidation = {
    checkpoint: transition.checkpoint,
    result,
    timestamp: Date.now(),
  }
  state.validationHistory.push({
    checkpoint: transition.checkpoint,
    score: result.score,
    passed: result.passed,
    timestamp: Date.now(),
  })

  // Format message
  const message = formatValidationMessage(transition.checkpoint, result, semanticConfig.threshold)

  return createHookResult({
    blocked: !result.passed,
    message,
    data: {
      semantic_validation: {
        checkpoint: transition.checkpoint,
        score: result.score,
        passed: result.passed,
        threshold: semanticConfig.threshold,
        issues: result.issues,
      },
    },
  })
}

// ============================================================================
// Utilities
// ============================================================================

const CHECKPOINT_LABELS: Record<CheckpointType, string> = {
  "prd-to-design": "PRD → 设计",
  "design-to-tasks": "设计 → 任务",
  "code-to-review": "代码 → 评审",
}

function formatValidationMessage(
  checkpoint: CheckpointType,
  result: SemanticValidationResult,
  threshold: number
): string {
  const lines: string[] = []
  
  const statusIcon = result.passed ? "✅" : "⛔"
  lines.push(`${statusIcon} 语义验证 [${CHECKPOINT_LABELS[checkpoint]}]`)
  lines.push(`   评分: ${result.score}/10 (阈值: ${threshold})`)
  
  if (result.issues.length > 0) {
    lines.push("")
    const errors = result.issues.filter(i => i.severity === "error")
    const warnings = result.issues.filter(i => i.severity === "warning")
    const infos = result.issues.filter(i => i.severity === "info")
    
    if (errors.length > 0) {
      lines.push("❌ 错误:")
      for (const issue of errors) {
        const loc = issue.location ? ` [${issue.location}]` : ""
        lines.push(`   ${loc}${issue.reason}`)
      }
    }
    
    if (warnings.length > 0) {
      lines.push("⚠️ 警告:")
      for (const issue of warnings) {
        const loc = issue.location ? ` [${issue.location}]` : ""
        lines.push(`   ${loc}${issue.reason}`)
      }
    }
    
    if (infos.length > 0 && !result.passed) {
      lines.push("ℹ️ 信息:")
      for (const issue of infos) {
        const loc = issue.location ? ` [${issue.location}]` : ""
        lines.push(`   ${loc}${issue.reason}`)
      }
    }
  }
  
  if (!result.passed) {
    lines.push("")
    lines.push("💡 建议: 请修复上述问题后重新提交转换请求")
  }
  
  return lines.join("\n")
}

// ============================================================================
// Hook Export
// ============================================================================

export const menkanSemanticValidator: Hook = {
  name: "menkan-semantic-validator",
  triggers: ["post-tool-use"],  // Check after state transition tools
  priority: 150,  // After state enforcer (200), before others

  enabled: (config: MenkanConfig) => {
    // Only enabled if menkan is enabled AND semantic_validation is opt-in
    const semanticConfig = getSemanticConfig(config)
    return config.enabled && semanticConfig.enabled
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    if (ctx.trigger === "post-tool-use") {
      // Check if this was a state transition tool
      const transitionTools = ["menkan_advance_state", "menkan_transition", "gate_advance"]
      if (ctx.toolName && transitionTools.includes(ctx.toolName)) {
        return handleStateTransition(ctx)
      }
    }
    
    return createHookResult()
  },
}

export default menkanSemanticValidator
