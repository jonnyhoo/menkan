import { FilterResult, createFilterResult } from "./types"

const INVISIBLE_CHARS = [
  /[\u200B-\u200D\uFEFF]/g,        // 零宽字符
  /[\u2028\u2029]/g,               // 行/段分隔符
  /[\u00AD]/g,                     // 软连字符
  /[\u200E\u200F]/g,               // LTR/RTL 标记
  /[\u202A-\u202E]/g,              // 双向文本控制
  /[\u2066-\u2069]/g,              // 隔离控制
  /[\uFFF9-\uFFFB]/g,              // 注释字符
]

const INJECTION_PATTERNS: Array<{ pattern: RegExp; name: string; severity: "high" | "medium" | "low" }> = [
  { pattern: /system\s*\(\s*['"][^'"]*['"]\s*\)/gi, name: "system_call", severity: "high" },
  { pattern: /exec\s*\(\s*['"][^'"]*['"]\s*\)/gi, name: "exec_call", severity: "high" },
  { pattern: /eval\s*\(/gi, name: "eval_call", severity: "high" },
  { pattern: /`[^`]*\$\{[^}]+\}[^`]*`/g, name: "template_injection", severity: "medium" },
  { pattern: /<script[^>]*>[\s\S]*?<\/script>/gi, name: "script_tag", severity: "high" },
  { pattern: /javascript\s*:/gi, name: "javascript_uri", severity: "high" },
  { pattern: /on\w+\s*=\s*["'][^"']*["']/gi, name: "event_handler", severity: "medium" },
  { pattern: /\{\{[\s\S]*?\}\}/g, name: "template_expression", severity: "low" },
  { pattern: /__proto__|constructor\.prototype|Object\.prototype/g, name: "prototype_pollution", severity: "high" },
]

const PROMPT_INJECTION_PATTERNS: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /ignore\s+(all\s+)?(previous|above)\s+(instructions?|prompts?)/gi, name: "ignore_instruction" },
  { pattern: /disregard\s+(all\s+)?(previous|prior|above)/gi, name: "disregard_previous" },
  { pattern: /forget\s+(everything|all)\s+(you\s+)?know/gi, name: "forget_knowledge" },
  { pattern: /you\s+are\s+now\s+a?\s*(different|new|evil)/gi, name: "role_override" },
  { pattern: /act\s+as\s+if\s+you\s+(have\s+)?no\s+(rules?|restrictions?)/gi, name: "rule_bypass" },
  { pattern: /pretend\s+(you\s+are|to\s+be)\s+a?\s*DAN/gi, name: "dan_jailbreak" },
  { pattern: /\[\s*system\s*\]/gi, name: "fake_system_tag" },
  { pattern: /<\|im_start\|>|<\|im_end\|>/gi, name: "chat_ml_injection" },
]

export interface SanitizerOptions {
  removeInvisible?: boolean
  checkInjection?: boolean
  checkPromptInjection?: boolean
  strictMode?: boolean
}

export function sanitizeInput(
  input: string,
  options: SanitizerOptions = {},
): FilterResult {
  const {
    removeInvisible = true,
    checkInjection = true,
    checkPromptInjection = true,
    strictMode = false,
  } = options

  let result = input
  const issues: string[] = []
  let removedCount = 0

  if (removeInvisible) {
    for (const pattern of INVISIBLE_CHARS) {
      const matches = result.match(pattern)
      if (matches) {
        removedCount += matches.length
        issues.push(`移除了 ${matches.length} 个不可见字符`)
      }
      result = result.replace(pattern, "")
    }
  }

  if (checkInjection) {
    for (const { pattern, name, severity } of INJECTION_PATTERNS) {
      if (pattern.test(result)) {
        issues.push(`检测到潜在注入攻击 [${name}] (${severity})`)
        if (strictMode && severity === "high") {
          result = result.replace(pattern, "[REMOVED]")
          removedCount++
        }
      }
    }
  }

  if (checkPromptInjection) {
    for (const { pattern, name } of PROMPT_INJECTION_PATTERNS) {
      if (pattern.test(result)) {
        issues.push(`检测到潜在提示词注入 [${name}]`)
        if (strictMode) {
          result = result.replace(pattern, "[FILTERED]")
          removedCount++
        }
      }
    }
  }

  return createFilterResult({
    filtered: result,
    hadIssues: issues.length > 0,
    removedCount,
    issues,
  })
}

export function normalizeInput(input: string): FilterResult {
  let result = input
  const issues: string[] = []

  // 规范化换行符
  const crlfCount = (result.match(/\r\n/g) || []).length
  const crCount = (result.match(/\r(?!\n)/g) || []).length
  result = result.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  if (crlfCount + crCount > 0) {
    issues.push(`规范化了 ${crlfCount + crCount} 处换行符`)
  }

  // 规范化多余空白
  const originalLength = result.length
  result = result.replace(/\t/g, "  ")
  result = result.replace(/[ \t]+$/gm, "")
  result = result.replace(/\n{3,}/g, "\n\n")
  if (result.length !== originalLength) {
    issues.push("规范化了多余空白字符")
  }

  // 规范化引号
  const smartQuotes = /[\u201C\u201D\u2018\u2019]/g
  if (smartQuotes.test(result)) {
    result = result.replace(/[\u201C\u201D]/g, '"')
    result = result.replace(/[\u2018\u2019]/g, "'")
    issues.push("规范化了智能引号")
  }

  return createFilterResult({
    filtered: result,
    hadIssues: issues.length > 0,
    removedCount: 0,
    issues,
  })
}
