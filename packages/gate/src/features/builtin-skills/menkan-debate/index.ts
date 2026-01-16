import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, DebateInput } from "../types"

interface OptionAnalysis {
  option: string
  pros: string[]
  cons: string[]
  score: number
}

const DEFAULT_CRITERIA = [
  "实现复杂度",
  "可维护性",
  "性能",
  "扩展性",
  "风险",
]

function analyzeOption(option: string, _criteria: string[]): OptionAnalysis {
  const pros: string[] = []
  const cons: string[] = []
  let score = 0.5

  const lower = option.toLowerCase()

  if (/simple|简单|straightforward/i.test(lower)) {
    pros.push("实现简单直接")
    score += 0.1
  }

  if (/complex|复杂|sophisticated/i.test(lower)) {
    cons.push("实现复杂度较高")
    score -= 0.1
  }

  if (/scalable|可扩展|extensible/i.test(lower)) {
    pros.push("具有良好的扩展性")
    score += 0.1
  }

  if (/fast|快|performance|高性能/i.test(lower)) {
    pros.push("性能表现好")
    score += 0.1
  }

  if (/standard|标准|conventional|主流/i.test(lower)) {
    pros.push("采用标准/主流方案")
    score += 0.1
  }

  if (/risk|风险|experimental|实验/i.test(lower)) {
    cons.push("存在一定风险")
    score -= 0.1
  }

  if (/maintain|维护|clean|清晰/i.test(lower)) {
    pros.push("易于维护")
    score += 0.1
  }

  if (pros.length === 0) {
    pros.push("通用方案")
  }
  if (cons.length === 0) {
    cons.push("需要进一步评估")
  }

  return {
    option,
    pros,
    cons,
    score: Math.max(0, Math.min(1, score)),
  }
}

function selectRecommendation(analyses: OptionAnalysis[]): { recommendation: string; reasoning: string } {
  const sorted = [...analyses].sort((a, b) => b.score - a.score)
  const best = sorted[0]
  const second = sorted[1]

  let reasoning = `推荐「${best.option}」`
  
  if (best.pros.length > 0) {
    reasoning += `，主要优势: ${best.pros.slice(0, 2).join("、")}`
  }
  
  if (second && best.score - second.score < 0.1) {
    reasoning += `。备选方案「${second.option}」也值得考虑`
  }

  return {
    recommendation: best.option,
    reasoning,
  }
}

function formatComparisonTable(analyses: OptionAnalysis[]): string {
  const lines = ["## 方案对比\n"]
  
  for (const analysis of analyses) {
    lines.push(`### ${analysis.option}`)
    lines.push(`得分: ${(analysis.score * 100).toFixed(0)}%\n`)
    lines.push("**优势:**")
    for (const pro of analysis.pros) {
      lines.push(`- ✅ ${pro}`)
    }
    lines.push("\n**劣势:**")
    for (const con of analysis.cons) {
      lines.push(`- ⚠️ ${con}`)
    }
    lines.push("")
  }

  return lines.join("\n")
}

async function execute(_ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const debateInput = input as DebateInput

  if (!debateInput.topic) {
    return createErrorOutput("缺少 topic 参数")
  }

  if (!debateInput.options || debateInput.options.length < 2) {
    return createErrorOutput("需要至少 2 个选项进行对比")
  }

  const criteria = debateInput.criteria || DEFAULT_CRITERIA
  const analyses = debateInput.options.map(opt => analyzeOption(opt, criteria))
  const { recommendation, reasoning } = selectRecommendation(analyses)

  const comparisonTable = formatComparisonTable(analyses)
  
  const message = `📊 方案辩论: ${debateInput.topic}

${comparisonTable}

## 推荐
🎯 **${recommendation}**

${reasoning}
`

  return createSkillOutput({
    message,
    data: {
      comparison: analyses,
      recommendation,
      reasoning,
    },
  })
}

export const menkanDebate: Skill = {
  name: "menkan-debate",
  description: "多方案辩论对比，输出推荐方案",
  execute,
}

export default menkanDebate
