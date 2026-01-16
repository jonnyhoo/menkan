import { MonitorResult } from "./types"

const DATE_PATTERNS = [
  /\b(202[4-9]|20[3-9]\d)\s*年/,
  /\b(202[4-9]|20[3-9]\d)[-\/]\d{1,2}[-\/]\d{1,2}/,
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s+(202[4-9]|20[3-9]\d)/i,
  /\b(Q[1-4])\s*(202[4-9]|20[3-9]\d)/i,
]

const VERSION_PATTERNS = [
  /\bv?\d+\.\d+(\.\d+)?\s*(版本|version|release)/i,
  /\b(latest|newest|current|recent)\s+(version|release)/i,
  /\b最新版本/,
  /\b当前版本/,
]

const TIME_SENSITIVE_KEYWORDS = [
  /\b(今天|今日|today)\b/i,
  /\b(昨天|yesterday)\b/i,
  /\b(本周|this week)\b/i,
  /\b(本月|this month)\b/i,
  /\b(最近|recently|lately)\b/i,
  /\b(目前|currently|now)\b/i,
  /\b(最新|latest|newest)\b/i,
]

const API_VERSION_PATTERNS = [
  /api\s*v?\d+(\.\d+)*/i,
  /\bSDK\s*v?\d+/i,
  /\bAPI\s+(version|版本)/i,
]

const PRICING_PATTERNS = [
  /\b(价格|pricing|cost|费用)\b/i,
  /\$\d+(\.\d{2})?/,
  /\b\d+\s*(美元|USD|CNY|元)\b/i,
]

export interface FreshnessCheckResult extends MonitorResult {
  detectedItems: FreshnessItem[]
  suggestWebSearch: boolean
  searchQueries: string[]
}

export interface FreshnessItem {
  type: "date" | "version" | "time_sensitive" | "api_version" | "pricing"
  text: string
  line: number
  context: string
}

export interface FreshnessCheckerOptions {
  checkDates?: boolean
  checkVersions?: boolean
  checkTimeSensitive?: boolean
  checkApiVersions?: boolean
  checkPricing?: boolean
  knowledgeCutoff?: Date
}

export function checkFreshness(
  input: string,
  options: FreshnessCheckerOptions = {},
): FreshnessCheckResult {
  const {
    checkDates = true,
    checkVersions = true,
    checkTimeSensitive = true,
    checkApiVersions = true,
    checkPricing = true,
    knowledgeCutoff = new Date("2025-04-01"),
  } = options

  const detectedItems: FreshnessItem[] = []
  const searchQueries: string[] = []
  const lines = input.split("\n")

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]
    const lineNum = lineIndex + 1

    if (checkDates) {
      for (const pattern of DATE_PATTERNS) {
        const match = line.match(pattern)
        if (match && isAfterCutoff(match[0], knowledgeCutoff)) {
          detectedItems.push({
            type: "date",
            text: match[0],
            line: lineNum,
            context: line.trim(),
          })
        }
      }
    }

    if (checkVersions) {
      for (const pattern of VERSION_PATTERNS) {
        const match = line.match(pattern)
        if (match) {
          detectedItems.push({
            type: "version",
            text: match[0],
            line: lineNum,
            context: line.trim(),
          })
          const productMatch = line.match(/(\w+(?:\s+\w+)?)\s+(?:v?\d+\.\d+|版本|version)/i)
          if (productMatch) {
            searchQueries.push(`${productMatch[1]} latest version`)
          }
        }
      }
    }

    if (checkTimeSensitive) {
      for (const pattern of TIME_SENSITIVE_KEYWORDS) {
        const match = line.match(pattern)
        if (match) {
          detectedItems.push({
            type: "time_sensitive",
            text: match[0],
            line: lineNum,
            context: line.trim(),
          })
        }
      }
    }

    if (checkApiVersions) {
      for (const pattern of API_VERSION_PATTERNS) {
        const match = line.match(pattern)
        if (match) {
          detectedItems.push({
            type: "api_version",
            text: match[0],
            line: lineNum,
            context: line.trim(),
          })
          searchQueries.push(`${match[0]} documentation`)
        }
      }
    }

    if (checkPricing) {
      for (const pattern of PRICING_PATTERNS) {
        const match = line.match(pattern)
        if (match) {
          detectedItems.push({
            type: "pricing",
            text: match[0],
            line: lineNum,
            context: line.trim(),
          })
        }
      }
    }
  }

  const suggestWebSearch = detectedItems.length > 0
  const uniqueQueries = [...new Set(searchQueries)].slice(0, 3)

  const typeMessages: Record<FreshnessItem["type"], string> = {
    date: "涉及知识截止日期后的时间",
    version: "涉及软件版本信息",
    time_sensitive: "涉及时效性表达",
    api_version: "涉及 API 版本",
    pricing: "涉及价格信息",
  }

  const issues = detectedItems.map((item) => `第 ${item.line} 行: ${typeMessages[item.type]}`)

  let status: "ok" | "warning" = "ok"
  let message = ""

  if (detectedItems.length > 0) {
    status = "warning"
    const types = [...new Set(detectedItems.map((i) => i.type))]
    message = `检测到 ${detectedItems.length} 处时效性内容 (${types.join(", ")})，建议联网验证`
  }

  return {
    status,
    message,
    shouldBlock: false,
    metadata: { issues },
    detectedItems,
    suggestWebSearch,
    searchQueries: uniqueQueries,
  }
}

function isAfterCutoff(dateStr: string, cutoff: Date): boolean {
  const yearMatch = dateStr.match(/20[2-9]\d/)
  if (!yearMatch) return false

  const year = parseInt(yearMatch[0], 10)
  return year >= cutoff.getFullYear()
}

export function formatFreshnessWarning(result: FreshnessCheckResult): string {
  if (!result.suggestWebSearch) return ""

  const lines = ["⚠️ 时效性提醒", ""]

  const byType = new Map<string, FreshnessItem[]>()
  for (const item of result.detectedItems) {
    const list = byType.get(item.type) || []
    list.push(item)
    byType.set(item.type, list)
  }

  const typeLabels: Record<string, string> = {
    date: "📅 日期",
    version: "📦 版本",
    time_sensitive: "⏰ 时效性表达",
    api_version: "🔌 API 版本",
    pricing: "💰 价格",
  }

  for (const [type, items] of byType) {
    lines.push(`${typeLabels[type] || type}:`)
    for (const item of items.slice(0, 3)) {
      lines.push(`  - 第 ${item.line} 行: "${item.text}"`)
    }
    if (items.length > 3) {
      lines.push(`  - ... 还有 ${items.length - 3} 处`)
    }
  }

  if (result.searchQueries.length > 0) {
    lines.push("", "建议搜索:")
    for (const q of result.searchQueries) {
      lines.push(`  - ${q}`)
    }
  }

  return lines.join("\n")
}
