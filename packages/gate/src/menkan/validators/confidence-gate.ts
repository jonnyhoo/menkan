import { ValidatorResult } from "./types"

export interface ConfidenceGateConfig {
  minConfidence?: number
  blockOnLow?: boolean
  warnThreshold?: number
}

export interface ConfidenceSignals {
  hedgingScore?: number
  uncertaintyScore?: number
  specificity?: number
  sourceQuality?: number
  consistencyScore?: number
  customScore?: number
}

export interface ConfidenceGateResult extends ValidatorResult {
  finalConfidence: number
  signals: ConfidenceSignals
  blocked: boolean
  reason: string
}

const HEDGING_PHRASES = [
  /可能|也许|或许|大概|似乎/g,
  /maybe|perhaps|possibly|probably|might|could be/gi,
  /不太确定|不太清楚|不是很确定/g,
  /I('m| am) not (sure|certain)/gi,
  /据我所知|如果我没记错/g,
  /as far as I know|if I recall/gi,
]

const UNCERTAINTY_MARKERS = [
  /我认为|我觉得|我猜/g,
  /I think|I believe|I guess/gi,
  /大约|左右|上下/g,
  /about|approximately|around/gi,
  /之一|其中|某种程度/g,
]

const SPECIFICITY_POSITIVE = [
  /\d+(\.\d+)?%/g,           // 百分比
  /\d{4}[-\/]\d{1,2}/g,      // 日期
  /第\d+/g,                   // 序数
  /\[REF-\d+\]/gi,           // 引用
  /根据.+?(文档|报告|数据)/g, // 来源引用
]

export function evaluateConfidence(
  output: string,
  signals: ConfidenceSignals = {},
  config: ConfidenceGateConfig = {},
): ConfidenceGateResult {
  const { minConfidence = 0.7, blockOnLow = true, warnThreshold = 0.8 } = config

  const computedSignals: ConfidenceSignals = { ...signals }

  if (computedSignals.hedgingScore === undefined) {
    computedSignals.hedgingScore = computeHedgingScore(output)
  }

  if (computedSignals.uncertaintyScore === undefined) {
    computedSignals.uncertaintyScore = computeUncertaintyScore(output)
  }

  if (computedSignals.specificity === undefined) {
    computedSignals.specificity = computeSpecificityScore(output)
  }

  const weights = {
    hedging: 0.25,
    uncertainty: 0.25,
    specificity: 0.2,
    source: 0.15,
    consistency: 0.15,
  }

  let weightedSum = 0
  let totalWeight = 0

  weightedSum += (1 - (computedSignals.hedgingScore ?? 0)) * weights.hedging
  totalWeight += weights.hedging

  weightedSum += (1 - (computedSignals.uncertaintyScore ?? 0)) * weights.uncertainty
  totalWeight += weights.uncertainty

  weightedSum += (computedSignals.specificity ?? 0.5) * weights.specificity
  totalWeight += weights.specificity

  if (computedSignals.sourceQuality !== undefined) {
    weightedSum += computedSignals.sourceQuality * weights.source
    totalWeight += weights.source
  }

  if (computedSignals.consistencyScore !== undefined) {
    weightedSum += computedSignals.consistencyScore * weights.consistency
    totalWeight += weights.consistency
  }

  if (computedSignals.customScore !== undefined) {
    weightedSum += computedSignals.customScore * 0.3
    totalWeight += 0.3
  }

  const finalConfidence = totalWeight > 0 ? weightedSum / totalWeight : 0.5

  const blocked = blockOnLow && finalConfidence < minConfidence
  const issues: string[] = []
  const suggestions: string[] = []

  let reason = ""
  if (blocked) {
    reason = `置信度 ${(finalConfidence * 100).toFixed(0)}% 低于阈值 ${(minConfidence * 100).toFixed(0)}%`
    issues.push(reason)
    suggestions.push("增加具体数据或引用来源")
    suggestions.push("减少模糊表达")
  } else if (finalConfidence < warnThreshold) {
    reason = `置信度 ${(finalConfidence * 100).toFixed(0)}% 接近阈值`
    issues.push(reason)
  }

  return {
    passed: !blocked,
    confidence: finalConfidence,
    issues,
    suggestions,
    finalConfidence,
    signals: computedSignals,
    blocked,
    reason,
    metadata: {
      minConfidence,
      warnThreshold,
    },
  }
}

function computeHedgingScore(text: string): number {
  const wordCount = text.split(/\s+/).length
  if (wordCount === 0) return 0

  let hedgingCount = 0
  for (const pattern of HEDGING_PHRASES) {
    const matches = text.match(pattern)
    if (matches) {
      hedgingCount += matches.length
    }
  }

  return Math.min(1, hedgingCount / Math.max(1, wordCount / 50))
}

function computeUncertaintyScore(text: string): number {
  const wordCount = text.split(/\s+/).length
  if (wordCount === 0) return 0

  let uncertaintyCount = 0
  for (const pattern of UNCERTAINTY_MARKERS) {
    const matches = text.match(pattern)
    if (matches) {
      uncertaintyCount += matches.length
    }
  }

  return Math.min(1, uncertaintyCount / Math.max(1, wordCount / 50))
}

function computeSpecificityScore(text: string): number {
  const wordCount = text.split(/\s+/).length
  if (wordCount === 0) return 0.5

  let specificityCount = 0
  for (const pattern of SPECIFICITY_POSITIVE) {
    const matches = text.match(pattern)
    if (matches) {
      specificityCount += matches.length
    }
  }

  return Math.min(1, 0.5 + specificityCount / Math.max(1, wordCount / 100))
}

export function formatConfidenceReport(result: ConfidenceGateResult): string {
  const lines = [
    `🎯 置信度评估`,
    `━━━━━━━━━━━━━━`,
    `总置信度: ${(result.finalConfidence * 100).toFixed(0)}%`,
    `状态: ${result.blocked ? "❌ 阻断" : result.passed ? "✅ 通过" : "⚠️ 警告"}`,
    ``,
    `信号分解:`,
  ]

  const signalLabels: Record<keyof ConfidenceSignals, string> = {
    hedgingScore: "模糊表达",
    uncertaintyScore: "不确定性",
    specificity: "具体程度",
    sourceQuality: "来源质量",
    consistencyScore: "一致性",
    customScore: "自定义",
  }

  for (const [key, label] of Object.entries(signalLabels)) {
    const value = result.signals[key as keyof ConfidenceSignals]
    if (value !== undefined) {
      const display = key.includes("Score") && key !== "customScore"
        ? `${((1 - value) * 100).toFixed(0)}%`
        : `${(value * 100).toFixed(0)}%`
      lines.push(`  - ${label}: ${display}`)
    }
  }

  if (result.reason) {
    lines.push(``, `原因: ${result.reason}`)
  }

  return lines.join("\n")
}
