import { FilterResult } from "./types"

const CLICHE_PATTERNS: Array<{ pattern: RegExp; category: string; weight: number }> = [
  // 开场套话
  { pattern: /^(好的|当然|没问题)[，,。!！]?\s*(我来|让我)/i, category: "opening", weight: 0.5 },
  { pattern: /^(作为|身为)\s*(一个|一名)?\s*AI/i, category: "ai_identity", weight: 1.0 },
  { pattern: /^(我很高兴|我很乐意)\s*(帮助|为您)/i, category: "enthusiasm", weight: 0.3 },
  { pattern: /^I('d be| would be)?\s*(happy|glad|delighted)\s*to/i, category: "enthusiasm", weight: 0.3 },
  { pattern: /^Certainly!?\s*(I|Let me)/i, category: "opening", weight: 0.5 },

  // 过度谦虚
  { pattern: /这只是我的(个人)?(看法|观点|理解)/i, category: "hedging", weight: 0.3 },
  { pattern: /请(您)?(注意|谅解)/i, category: "hedging", weight: 0.2 },
  { pattern: /仅供参考/i, category: "hedging", weight: 0.3 },

  // 结尾套话
  { pattern: /希望(这|我的回答)(对您|能够)?有所帮助/i, category: "closing", weight: 0.5 },
  { pattern: /如果(您)?(还)?有(其他)?问题/i, category: "closing", weight: 0.3 },
  { pattern: /随时(可以)?(联系|询问|提问)/i, category: "closing", weight: 0.3 },
  { pattern: /I hope this helps/i, category: "closing", weight: 0.5 },
  { pattern: /Feel free to ask/i, category: "closing", weight: 0.3 },
  { pattern: /Let me know if you (have|need)/i, category: "closing", weight: 0.3 },

  // 过度解释
  { pattern: /简而言之[，,]?\s*就是说/i, category: "verbose", weight: 0.3 },
  { pattern: /换句话说[，,]?\s*也就是/i, category: "verbose", weight: 0.3 },
  { pattern: /In other words/i, category: "verbose", weight: 0.3 },

  // 空洞断言
  { pattern: /这是一个(非常)?重要的(问题|话题|方面)/i, category: "filler", weight: 0.4 },
  { pattern: /This is (a |an )?(very |really )?important/i, category: "filler", weight: 0.4 },
  { pattern: /That's a (great|good|excellent) question/i, category: "filler", weight: 0.6 },
  { pattern: /这是一个(很好|不错)的问题/i, category: "filler", weight: 0.6 },
]

export interface StyleFilterOptions {
  threshold?: number
  categories?: string[]
  returnDetails?: boolean
}

export interface StyleIssue {
  text: string
  category: string
  weight: number
  line: number
}

export interface StyleFilterResult extends FilterResult {
  score: number
  detectedPatterns: StyleIssue[]
}

export function filterStyle(
  output: string,
  options: StyleFilterOptions = {},
): StyleFilterResult {
  const {
    threshold = 1.5,
    categories,
  } = options

  const issues: string[] = []
  const detectedPatterns: StyleIssue[] = []
  let totalWeight = 0

  const lines = output.split("\n")

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]

    for (const { pattern, category, weight } of CLICHE_PATTERNS) {
      if (categories && !categories.includes(category)) continue

      const match = line.match(pattern)
      if (match) {
        totalWeight += weight
        detectedPatterns.push({
          text: match[0],
          category,
          weight,
          line: lineIndex + 1,
        })
      }
    }
  }

  const hadIssues = totalWeight >= threshold

  if (hadIssues) {
    const categoryCounts = new Map<string, number>()
    for (const p of detectedPatterns) {
      categoryCounts.set(p.category, (categoryCounts.get(p.category) || 0) + 1)
    }

    for (const [cat, count] of categoryCounts) {
      issues.push(`检测到 ${count} 处 [${cat}] 套话模式`)
    }
  }

  return {
    filtered: output,
    hadIssues,
    removedCount: 0,
    issues,
    score: totalWeight,
    detectedPatterns,
  }
}

export function getClicheSuggestion(category: string): string {
  const suggestions: Record<string, string> = {
    opening: "直接开始回答，无需客套开场",
    ai_identity: "避免强调 AI 身份，直接提供信息",
    enthusiasm: "减少情感表达，专注内容",
    hedging: "如果有把握，直接陈述；如果不确定，明确说明原因",
    closing: "回答完毕即可结束，无需额外客套",
    verbose: "精简表达，避免重复解释",
    filler: "删除空洞的评价，直接进入正题",
  }
  return suggestions[category] || "精简表达"
}
