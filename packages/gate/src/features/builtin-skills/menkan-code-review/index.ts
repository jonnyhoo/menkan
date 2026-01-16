import * as fs from "fs"
import * as path from "path"
import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, CodeReviewInput } from "../types"

interface ReviewIssue {
  line?: number
  severity: "blocker" | "warning" | "info"
  message: string
  suggestion?: string
}

interface FileReview {
  file: string
  issues: ReviewIssue[]
}

const SECURITY_PATTERNS = [
  // 原有模式
  { pattern: /(?:password|secret|api_?key|token)\s*[:=]\s*["'][^"']+["']/gi, message: "可能存在硬编码凭证", severity: "blocker" as const },
  { pattern: /eval\s*\(/g, message: "使用 eval 可能存在安全风险", severity: "warning" as const },
  { pattern: /innerHTML\s*=/g, message: "使用 innerHTML 可能存在 XSS 风险", severity: "warning" as const },
  { pattern: /dangerouslySetInnerHTML/g, message: "使用 dangerouslySetInnerHTML 需要确保内容安全", severity: "warning" as const },
  // 新增：来自 security-guidance 官方插件
  { pattern: /\$\{\{\s*github\.event\.[^}]+\}\}/g, message: "GitHub Actions workflow 中使用未转义的用户输入可能导致命令注入", severity: "blocker" as const },
  { pattern: /child_process\.exec\s*\(|execSync\s*\(/g, message: "使用 child_process.exec 可能导致命令注入，建议使用 execFile", severity: "warning" as const },
  { pattern: /new\s+Function\s*\(/g, message: "使用 new Function() 动态执行代码可能导致注入漏洞", severity: "warning" as const },
  { pattern: /document\.write\s*\(/g, message: "document.write() 可能被利用进行 XSS 攻击，建议使用 DOM 方法", severity: "warning" as const },
  { pattern: /\bpickle\.loads?\s*\(/g, message: "pickle 反序列化不受信任的数据可能导致任意代码执行", severity: "blocker" as const },
  { pattern: /os\.system\s*\(|from\s+os\s+import\s+system/g, message: "os.system 执行用户可控参数可能导致命令注入", severity: "warning" as const },
]

const CODE_SMELL_PATTERNS = [
  { pattern: /console\.(log|debug|info)\(/g, message: "生产代码中存在 console 语句", severity: "info" as const },
  { pattern: /TODO|FIXME|HACK|XXX/g, message: "存在待处理标记", severity: "info" as const },
  { pattern: /any(?:\s|;|,|\))/g, message: "使用了 any 类型", severity: "warning" as const },
  { pattern: /\/\/\s*@ts-ignore/g, message: "使用了 @ts-ignore", severity: "warning" as const },
  { pattern: /\/\/\s*eslint-disable/g, message: "禁用了 ESLint 规则", severity: "info" as const },
]

const BEST_PRACTICE_PATTERNS = [
  { pattern: /catch\s*\(\s*\w*\s*\)\s*\{\s*\}/g, message: "空 catch 块可能吞掉错误", severity: "warning" as const },
  { pattern: /\.then\s*\([^)]*\)\s*$/gm, message: "Promise 链没有 catch 处理", severity: "warning" as const },
  { pattern: /async\s+function\s+\w+\s*\([^)]*\)\s*\{[^}]*\}/g, message: "async 函数应考虑错误处理", severity: "info" as const },
]

function reviewFileContent(filePath: string, content: string, focusAreas: string[]): FileReview {
  const issues: ReviewIssue[] = []
  const lines = content.split("\n")

  const checkSecurity = focusAreas.length === 0 || focusAreas.includes("security")
  const checkCodeSmells = focusAreas.length === 0 || focusAreas.includes("code-quality")
  const checkBestPractices = focusAreas.length === 0 || focusAreas.includes("best-practices")

  if (checkSecurity) {
    for (const { pattern, message, severity } of SECURITY_PATTERNS) {
      pattern.lastIndex = 0
      let match
      while ((match = pattern.exec(content)) !== null) {
        const line = content.slice(0, match.index).split("\n").length
        issues.push({ line, severity, message, suggestion: "检查并移除敏感信息" })
      }
    }
  }

  if (checkCodeSmells) {
    for (const { pattern, message, severity } of CODE_SMELL_PATTERNS) {
      pattern.lastIndex = 0
      let match
      while ((match = pattern.exec(content)) !== null) {
        const line = content.slice(0, match.index).split("\n").length
        issues.push({ line, severity, message })
      }
    }
  }

  if (checkBestPractices) {
    for (const { pattern, message, severity } of BEST_PRACTICE_PATTERNS) {
      pattern.lastIndex = 0
      let match
      while ((match = pattern.exec(content)) !== null) {
        const line = content.slice(0, match.index).split("\n").length
        issues.push({ line, severity, message })
      }
    }
  }

  if (lines.length > 500) {
    issues.push({
      severity: "warning",
      message: `文件过长 (${lines.length} 行)，考虑拆分`,
    })
  }

  const longLines = lines.filter(l => l.length > 120)
  if (longLines.length > 10) {
    issues.push({
      severity: "info",
      message: `${longLines.length} 行超过 120 字符`,
    })
  }

  return { file: filePath, issues }
}

function shouldSkipFile(filePath: string, config: { maxLines?: number; skipPatterns?: string[] }): boolean {
  const { maxLines = 500, skipPatterns = [] } = config
  
  for (const pattern of skipPatterns) {
    if (filePath.includes(pattern.replace("*", ""))) {
      return true
    }
  }

  if (!fs.existsSync(filePath)) {
    return true
  }

  try {
    const content = fs.readFileSync(filePath, "utf-8")
    if (content.split("\n").length > maxLines) {
      return true
    }
  } catch {
    return true
  }

  return false
}

function formatReviewReport(reviews: FileReview[], _blockers: string[]): string {
  const lines = ["📝 代码审查报告", "━".repeat(30)]

  let totalIssues = 0
  let blockerCount = 0
  let warningCount = 0
  let infoCount = 0

  for (const review of reviews) {
    if (review.issues.length === 0) continue

    totalIssues += review.issues.length
    lines.push(`\n📄 ${path.basename(review.file)}`)

    for (const issue of review.issues.slice(0, 5)) {
      const icon = issue.severity === "blocker" ? "🔴" : issue.severity === "warning" ? "🟡" : "🔵"
      const lineInfo = issue.line ? `:${issue.line}` : ""
      lines.push(`  ${icon} ${issue.message}${lineInfo}`)

      if (issue.severity === "blocker") blockerCount++
      else if (issue.severity === "warning") warningCount++
      else infoCount++
    }

    if (review.issues.length > 5) {
      lines.push(`  ... 还有 ${review.issues.length - 5} 个问题`)
    }
  }

  lines.push("\n" + "━".repeat(30))
  lines.push(`总计: ${totalIssues} 个问题 (🔴 ${blockerCount} | 🟡 ${warningCount} | 🔵 ${infoCount})`)

  if (blockerCount > 0) {
    lines.push("\n⛔ 存在阻断问题，需要修复后才能推进")
  } else if (warningCount > 0) {
    lines.push("\n⚠️ 存在警告，建议修复")
  } else {
    lines.push("\n✅ 代码审查通过")
  }

  return lines.join("\n")
}

async function execute(ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const reviewInput = input as CodeReviewInput

  if (!reviewInput.files || reviewInput.files.length === 0) {
    return createErrorOutput("缺少要审查的文件列表")
  }

  const crossReviewConfig = ctx.config.cross_review || {} as { max_file_lines?: number; skip_patterns?: string[] }
  const maxFileLines = crossReviewConfig.max_file_lines || 500
  const skipPatterns = crossReviewConfig.skip_patterns || ["*.min.js", "*.d.ts", "vendor/*"]

  const reviews: FileReview[] = []
  const blockers: string[] = []

  for (const file of reviewInput.files) {
    const fullPath = path.isAbsolute(file) ? file : path.join(ctx.projectPath, file)

    if (shouldSkipFile(fullPath, { maxLines: maxFileLines, skipPatterns })) {
      continue
    }

    try {
      const content = fs.readFileSync(fullPath, "utf-8")
      const review = reviewFileContent(fullPath, content, reviewInput.focusAreas || [])
      reviews.push(review)

      for (const issue of review.issues) {
        if (issue.severity === "blocker") {
          blockers.push(`${path.basename(file)}: ${issue.message}`)
        }
      }
    } catch (error) {
      reviews.push({
        file: fullPath,
        issues: [{ severity: "info", message: `无法读取文件: ${error}` }],
      })
    }
  }

  const summary = formatReviewReport(reviews, blockers)

  return createSkillOutput({
    message: summary,
    data: {
      reviews,
      summary,
      blockers,
    },
  })
}

export const menkanCodeReview: Skill = {
  name: "menkan-code-review",
  description: "执行代码审查，检测安全问题和代码质量",
  execute,
}

export default menkanCodeReview
