import * as fs from "node:fs"
import * as path from "node:path"
import { z } from "zod"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig } from "../../menkan/core/types"

// ============================================================================
// Type Definitions
// ============================================================================

export const RuleSeveritySchema = z.enum(["error", "warning", "info"])
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>

export const CheckTypeSchema = z.enum([
  "file-pattern",
  "content-pattern",
  "tool-restriction",
  "output-format",
  "naming-convention",
  "dependency-rule",
  "architecture-boundary",
  "custom-command",
])
export type CheckType = z.infer<typeof CheckTypeSchema>

export const RuleActionSchema = z.enum(["require", "forbid", "warn", "block"])
export type RuleAction = z.infer<typeof RuleActionSchema>

export const RuleScopeSchema = z.enum(["file", "tool", "output", "all"])
export type RuleScope = z.infer<typeof RuleScopeSchema>

export const ConstitutionModeSchema = z.enum(["warn-only", "enforce"])
export type ConstitutionMode = z.infer<typeof ConstitutionModeSchema>

export interface ConstitutionRule {
  id: string
  title: string
  severity: RuleSeverity
  check: CheckType
  scope?: RuleScope
  pattern?: string
  action?: RuleAction
  message?: string
  tools?: string[]
  fileFilter?: string
  conditions?: Array<{ pattern: string; action: RuleAction }>
  description?: string
}

export interface Constitution {
  version: string
  mode: ConstitutionMode
  rules: ConstitutionRule[]
}

export interface RuleViolation {
  ruleId: string
  severity: RuleSeverity
  message: string
  context?: {
    toolName?: string
    filePath?: string
    matchedPattern?: string
  }
}

export interface RuleValidationResult {
  passed: boolean
  violations: RuleViolation[]
  warnings: RuleViolation[]
}

// ============================================================================
// Constitution Parser
// ============================================================================

const CONSTITUTION_FILENAMES = ["CONSTITUTION.md", ".menkan/CONSTITUTION.md"]

/**
 * Find and load CONSTITUTION.md from project
 */
export function findConstitutionPath(projectPath: string): string | null {
  for (const filename of CONSTITUTION_FILENAMES) {
    const fullPath = path.join(projectPath, filename)
    if (fs.existsSync(fullPath)) {
      return fullPath
    }
  }
  return null
}

/**
 * Parse CONSTITUTION.md content into structured rules
 */
export function parseConstitution(content: string): Constitution {
  const result: Constitution = {
    version: "1.0",
    mode: "warn-only",
    rules: [],
  }

  const lines = content.split("\n")
  let currentRule: Partial<ConstitutionRule> | null = null
  let inMeta = false

  for (const line of lines) {
    const trimmed = line.trim()

    // Parse Meta section
    if (trimmed === "## Meta") {
      inMeta = true
      continue
    }
    if (inMeta && trimmed.startsWith("##")) {
      inMeta = false
    }
    if (inMeta) {
      const versionMatch = trimmed.match(/^version:\s*(.+)$/i)
      if (versionMatch) {
        result.version = versionMatch[1].trim()
      }
      const modeMatch = trimmed.match(/^mode:\s*(.+)$/i)
      if (modeMatch) {
        const mode = modeMatch[1].trim().toLowerCase()
        if (mode === "enforce" || mode === "warn-only") {
          result.mode = mode
        }
      }
      continue
    }

    // Parse rule header: ### [rule-id] Title
    const ruleMatch = trimmed.match(/^###\s+\[([^\]]+)\]\s+(.+)$/)
    if (ruleMatch) {
      // Save previous rule
      if (currentRule && currentRule.id) {
        result.rules.push(currentRule as ConstitutionRule)
      }
      currentRule = {
        id: ruleMatch[1],
        title: ruleMatch[2],
        severity: "warning",
        check: "content-pattern",
      }
      continue
    }

    // Parse rule attributes: - **key**: value
    if (currentRule) {
      const attrMatch = trimmed.match(/^-\s+\*\*([^*]+)\*\*:\s*(.+)$/)
      if (attrMatch) {
        const key = attrMatch[1].toLowerCase().replace(/_/g, "")
        const value = attrMatch[2].trim().replace(/^`|`$/g, "")

        switch (key) {
          case "severity":
            if (["error", "warning", "info"].includes(value)) {
              currentRule.severity = value as RuleSeverity
            }
            break
          case "check":
            currentRule.check = value as CheckType
            break
          case "scope":
            currentRule.scope = value as RuleScope
            break
          case "pattern":
            currentRule.pattern = value
            break
          case "action":
            currentRule.action = value as RuleAction
            break
          case "message":
            currentRule.message = value
            break
          case "tools":
            currentRule.tools = value.split(",").map(t => t.trim())
            break
          case "filefilter":
            currentRule.fileFilter = value
            break
        }
      }
    }
  }

  // Don't forget the last rule
  if (currentRule && currentRule.id) {
    result.rules.push(currentRule as ConstitutionRule)
  }

  return result
}

/**
 * Load constitution from project
 */
export function loadConstitution(projectPath: string): Constitution | null {
  const filePath = findConstitutionPath(projectPath)
  if (!filePath) {
    return null
  }

  try {
    const content = fs.readFileSync(filePath, "utf-8")
    return parseConstitution(content)
  } catch {
    return null
  }
}

// ============================================================================
// Rule Validators
// ============================================================================

/**
 * Check tool-restriction rules before tool execution
 */
function checkToolRestriction(
  rule: ConstitutionRule,
  toolName: string,
  toolArgs: Record<string, unknown>
): RuleViolation | null {
  if (rule.check !== "tool-restriction") {
    return null
  }

  // Check if tool is in restricted list
  if (rule.tools && !rule.tools.includes(toolName)) {
    return null
  }

  // Check pattern in tool args
  if (rule.pattern) {
    const argsStr = JSON.stringify(toolArgs)
    const regex = new RegExp(rule.pattern, "i")
    if (regex.test(argsStr)) {
      return {
        ruleId: rule.id,
        severity: rule.severity,
        message: rule.message || `Tool ${toolName} violates rule [${rule.id}]`,
        context: {
          toolName,
          matchedPattern: rule.pattern,
        },
      }
    }
  }

  // Check conditions
  if (rule.conditions) {
    const argsStr = JSON.stringify(toolArgs)
    for (const condition of rule.conditions) {
      const regex = new RegExp(condition.pattern, "i")
      if (regex.test(argsStr)) {
        return {
          ruleId: rule.id,
          severity: condition.action === "block" ? "error" : rule.severity,
          message: rule.message || `Tool ${toolName} matches restricted pattern: ${condition.pattern}`,
          context: {
            toolName,
            matchedPattern: condition.pattern,
          },
        }
      }
    }
  }

  return null
}

/**
 * Check file-pattern rules
 */
function checkFilePattern(
  rule: ConstitutionRule,
  filePath: string | undefined,
  _action: "create" | "edit" | "delete"
): RuleViolation | null {
  if (rule.check !== "file-pattern" || !filePath || !rule.pattern) {
    return null
  }

  const regex = new RegExp(rule.pattern)
  const matches = regex.test(filePath)

  if (rule.action === "forbid" && matches) {
    return {
      ruleId: rule.id,
      severity: rule.severity,
      message: rule.message || `File operation forbidden for: ${filePath}`,
      context: { filePath, matchedPattern: rule.pattern },
    }
  }

  return null
}

/**
 * Check content-pattern rules after file edit
 */
function checkContentPattern(
  rule: ConstitutionRule,
  filePath: string | undefined,
  content: string | undefined
): RuleViolation | null {
  if (rule.check !== "content-pattern" || !content || !rule.pattern) {
    return null
  }

  // Apply file filter if specified
  if (rule.fileFilter && filePath) {
    const filterRegex = new RegExp(
      rule.fileFilter.replace(/\*/g, ".*").replace(/\./g, "\\.")
    )
    if (!filterRegex.test(filePath)) {
      return null
    }
  }

  const regex = new RegExp(rule.pattern, "gm")
  if (regex.test(content)) {
    return {
      ruleId: rule.id,
      severity: rule.severity,
      message: rule.message || `Content pattern violation in: ${filePath || "output"}`,
      context: { filePath, matchedPattern: rule.pattern },
    }
  }

  return null
}

// ============================================================================
// Session State
// ============================================================================

interface RuleValidatorState {
  constitution: Constitution | null
  loadedAt?: number
}

const sessionStates = new Map<string, RuleValidatorState>()

function getOrCreateState(projectPath: string): RuleValidatorState {
  let state = sessionStates.get(projectPath)
  if (!state) {
    state = { constitution: null }
    sessionStates.set(projectPath, state)
  }
  return state
}

export function resetValidatorState(projectPath: string): void {
  sessionStates.delete(projectPath)
}

export function getValidatorState(projectPath: string): RuleValidatorState | undefined {
  return sessionStates.get(projectPath)
}

// ============================================================================
// Hook Handlers
// ============================================================================

/**
 * Load constitution on session start
 */
async function handleSessionStart(ctx: HookContext): Promise<HookResult> {
  const state = getOrCreateState(ctx.projectPath)
  state.constitution = loadConstitution(ctx.projectPath)
  state.loadedAt = Date.now()

  if (state.constitution) {
    return createHookResult({
      data: {
        constitution_loaded: true,
        mode: state.constitution.mode,
        rules_count: state.constitution.rules.length,
      },
    })
  }

  return createHookResult()
}

/**
 * Validate rules before tool execution
 */
async function handlePreToolUse(ctx: HookContext): Promise<HookResult> {
  const state = getOrCreateState(ctx.projectPath)

  // Lazy load constitution if not loaded
  if (!state.constitution) {
    state.constitution = loadConstitution(ctx.projectPath)
    if (!state.constitution) {
      return createHookResult()
    }
  }

  const constitution = state.constitution
  const toolName = ctx.toolName || ""
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>

  const violations: RuleViolation[] = []
  const warnings: RuleViolation[] = []

  // Extract file path from common tool args
  const filePath = extractFilePath(toolArgs)

  for (const rule of constitution.rules) {
    // Check tool restrictions
    const toolViolation = checkToolRestriction(rule, toolName, toolArgs)
    if (toolViolation) {
      if (toolViolation.severity === "error") {
        violations.push(toolViolation)
      } else {
        warnings.push(toolViolation)
      }
    }

    // Check file pattern (forbid)
    if (rule.action === "forbid") {
      const fileViolation = checkFilePattern(rule, filePath, "create")
      if (fileViolation) {
        if (fileViolation.severity === "error") {
          violations.push(fileViolation)
        } else {
          warnings.push(fileViolation)
        }
      }
    }
  }

  // Determine if we should block
  const shouldBlock = constitution.mode === "enforce" && violations.length > 0

  if (violations.length > 0 || warnings.length > 0) {
    return createHookResult({
      blocked: shouldBlock,
      message: formatViolationsMessage(violations, warnings, constitution.mode),
      data: {
        validation: {
          passed: !shouldBlock,
          violations,
          warnings,
        },
      },
    })
  }

  return createHookResult()
}

/**
 * Validate rules after tool execution
 */
async function handlePostToolUse(ctx: HookContext): Promise<HookResult> {
  const state = getOrCreateState(ctx.projectPath)

  if (!state.constitution) {
    return createHookResult()
  }

  const constitution = state.constitution
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>
  const toolResult = ctx.toolResult as Record<string, unknown> | undefined

  const violations: RuleViolation[] = []
  const warnings: RuleViolation[] = []

  const filePath = extractFilePath(toolArgs)
  const content = extractContent(toolArgs, toolResult)

  for (const rule of constitution.rules) {
    // Check content patterns
    const contentViolation = checkContentPattern(rule, filePath, content)
    if (contentViolation) {
      if (contentViolation.severity === "error") {
        violations.push(contentViolation)
      } else {
        warnings.push(contentViolation)
      }
    }
  }

  // In warn-only mode, we never block post-tool-use
  // We just record warnings
  if (violations.length > 0 || warnings.length > 0) {
    return createHookResult({
      blocked: false,  // Never block post-tool-use, damage is done
      message: formatViolationsMessage(violations, warnings, "warn-only"),
      data: {
        validation: {
          passed: violations.length === 0,
          violations,
          warnings,
        },
      },
    })
  }

  return createHookResult()
}

// ============================================================================
// Utilities
// ============================================================================

function extractFilePath(toolArgs: Record<string, unknown>): string | undefined {
  const pathKeys = ["path", "file_path", "filepath", "file", "filename"]
  for (const key of pathKeys) {
    if (typeof toolArgs[key] === "string") {
      return toolArgs[key] as string
    }
  }
  if (Array.isArray(toolArgs.diffs) && toolArgs.diffs.length > 0) {
    const firstDiff = toolArgs.diffs[0] as Record<string, unknown>
    if (typeof firstDiff?.file_path === "string") {
      return firstDiff.file_path
    }
  }
  return undefined
}

function extractContent(
  toolArgs: Record<string, unknown>,
  toolResult: Record<string, unknown> | undefined
): string | undefined {
  // From tool args (for write/edit tools)
  if (typeof toolArgs.content === "string") {
    return toolArgs.content
  }
  if (typeof toolArgs.contents === "string") {
    return toolArgs.contents
  }

  // From diffs
  if (Array.isArray(toolArgs.diffs)) {
    const contents = toolArgs.diffs
      .map((d: unknown) => (d as Record<string, unknown>)?.replace)
      .filter(Boolean)
      .join("\n")
    if (contents) {
      return contents
    }
  }

  // From result (for read tools)
  if (toolResult && typeof toolResult.content === "string") {
    return toolResult.content
  }

  return undefined
}

function formatViolationsMessage(
  violations: RuleViolation[],
  warnings: RuleViolation[],
  mode: ConstitutionMode
): string {
  const lines: string[] = []

  if (violations.length > 0) {
    lines.push(mode === "enforce" ? "⛔ 规则违反 (阻断)" : "⚠️ 规则违反 (警告)")
    for (const v of violations) {
      lines.push(`  [${v.ruleId}] ${v.message}`)
    }
  }

  if (warnings.length > 0) {
    lines.push("📋 规则警告")
    for (const w of warnings) {
      lines.push(`  [${w.ruleId}] ${w.message}`)
    }
  }

  if (mode === "warn-only") {
    lines.push("", "(当前为 warn-only 模式，不阻断执行)")
  }

  return lines.join("\n")
}

// ============================================================================
// Hook Export
// ============================================================================

export const menkanRuleValidator: Hook = {
  name: "menkan-rule-validator",
  triggers: ["session-start", "pre-tool-use", "post-tool-use"],
  priority: 200,  // High priority - check rules before other hooks

  enabled: (config: MenkanConfig) => {
    // Enable when menkan is enabled
    // TODO: Add specific config flag for rule_validator
    return config.enabled
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    switch (ctx.trigger) {
      case "session-start":
        return handleSessionStart(ctx)
      case "pre-tool-use":
        return handlePreToolUse(ctx)
      case "post-tool-use":
        return handlePostToolUse(ctx)
      default:
        return createHookResult()
    }
  },
}

export default menkanRuleValidator
