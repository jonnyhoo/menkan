import { MonitorResult } from "./types"

export interface BaselineRecord {
  promptId: string
  promptHash: string
  output: string
  outputHash: string
  timestamp: string
  model?: string
  metadata?: Record<string, unknown>
}

export interface DriftCheckResult extends MonitorResult {
  promptId: string
  driftScore: number
  driftType: "none" | "minor" | "significant" | "major"
  details: DriftDetail[]
}

export interface DriftDetail {
  type: "length" | "structure" | "content" | "style"
  description: string
  severity: number
}

export interface DriftDetectorConfig {
  minorThreshold?: number
  significantThreshold?: number
  majorThreshold?: number
}

export class DriftDetector {
  private config: Required<DriftDetectorConfig>
  private baselines: Map<string, BaselineRecord> = new Map()

  constructor(config: DriftDetectorConfig = {}) {
    this.config = {
      minorThreshold: config.minorThreshold ?? 0.1,
      significantThreshold: config.significantThreshold ?? 0.3,
      majorThreshold: config.majorThreshold ?? 0.5,
    }
  }

  storeBaseline(
    promptId: string,
    prompt: string,
    output: string,
    model?: string,
    metadata?: Record<string, unknown>,
  ): void {
    this.baselines.set(promptId, {
      promptId,
      promptHash: simpleHash(prompt),
      output,
      outputHash: simpleHash(output),
      timestamp: new Date().toISOString(),
      model,
      metadata,
    })
  }

  detectDrift(promptId: string, newOutput: string): DriftCheckResult {
    const baseline = this.baselines.get(promptId)

    if (!baseline) {
      return {
        status: "ok",
        message: "无基准数据，首次运行",
        shouldBlock: false,
        promptId,
        driftScore: 0,
        driftType: "none",
        details: [],
      }
    }

    const details: DriftDetail[] = []
    let totalDrift = 0

    // 长度漂移
    const lengthRatio = newOutput.length / baseline.output.length
    const lengthDrift = Math.abs(1 - lengthRatio)
    if (lengthDrift > 0.2) {
      details.push({
        type: "length",
        description: `输出长度变化 ${((lengthRatio - 1) * 100).toFixed(0)}%`,
        severity: Math.min(1, lengthDrift),
      })
      totalDrift += lengthDrift * 0.2
    }

    // 结构漂移
    const structureDrift = compareStructure(baseline.output, newOutput)
    if (structureDrift > 0.1) {
      details.push({
        type: "structure",
        description: `结构差异 ${(structureDrift * 100).toFixed(0)}%`,
        severity: structureDrift,
      })
      totalDrift += structureDrift * 0.3
    }

    // 内容漂移
    const contentDrift = compareContent(baseline.output, newOutput)
    if (contentDrift > 0.1) {
      details.push({
        type: "content",
        description: `内容差异 ${(contentDrift * 100).toFixed(0)}%`,
        severity: contentDrift,
      })
      totalDrift += contentDrift * 0.4
    }

    // 风格漂移
    const styleDrift = compareStyle(baseline.output, newOutput)
    if (styleDrift > 0.1) {
      details.push({
        type: "style",
        description: `风格差异 ${(styleDrift * 100).toFixed(0)}%`,
        severity: styleDrift,
      })
      totalDrift += styleDrift * 0.1
    }

    const driftScore = Math.min(1, totalDrift)

    let driftType: "none" | "minor" | "significant" | "major" = "none"
    if (driftScore >= this.config.majorThreshold) {
      driftType = "major"
    } else if (driftScore >= this.config.significantThreshold) {
      driftType = "significant"
    } else if (driftScore >= this.config.minorThreshold) {
      driftType = "minor"
    }

    const status = driftType === "major" ? "critical" : driftType === "significant" ? "warning" : "ok"

    const issues: string[] = []
    if (driftType !== "none") {
      issues.push(`检测到 ${driftType} 级别漂移 (${(driftScore * 100).toFixed(0)}%)`)
    }

    return {
      status,
      message: issues.join("; ") || "未检测到明显漂移",
      shouldBlock: false,
      promptId,
      driftScore,
      driftType,
      details,
      metadata: {
        baselineTimestamp: baseline.timestamp,
        baselineModel: baseline.model,
      },
    }
  }

  getBaseline(promptId: string): BaselineRecord | null {
    return this.baselines.get(promptId) || null
  }

  listBaselines(): string[] {
    return Array.from(this.baselines.keys())
  }

  removeBaseline(promptId: string): boolean {
    return this.baselines.delete(promptId)
  }

  clearAllBaselines(): void {
    this.baselines.clear()
  }

  updateBaseline(promptId: string, newOutput: string): void {
    const existing = this.baselines.get(promptId)
    if (existing) {
      existing.output = newOutput
      existing.outputHash = simpleHash(newOutput)
      existing.timestamp = new Date().toISOString()
    }
  }
}

function simpleHash(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return hash.toString(16)
}

function compareStructure(a: string, b: string): number {
  const aStructure = extractStructure(a)
  const bStructure = extractStructure(b)

  const allKeys = new Set([...Object.keys(aStructure), ...Object.keys(bStructure)])
  let differences = 0

  for (const key of allKeys) {
    const aVal = aStructure[key] || 0
    const bVal = bStructure[key] || 0
    differences += Math.abs(aVal - bVal) / Math.max(aVal, bVal, 1)
  }

  return Math.min(1, differences / Math.max(allKeys.size, 1))
}

function extractStructure(text: string): Record<string, number> {
  return {
    paragraphs: (text.match(/\n\n/g) || []).length + 1,
    lists: (text.match(/^[\-\*\d\.]\s/gm) || []).length,
    headers: (text.match(/^#+\s/gm) || []).length,
    codeBlocks: (text.match(/```/g) || []).length / 2,
    sentences: (text.match(/[.!?。！？]/g) || []).length,
  }
}

function compareContent(a: string, b: string): number {
  const aWords = new Set(a.toLowerCase().split(/\s+/).filter((w) => w.length > 2))
  const bWords = new Set(b.toLowerCase().split(/\s+/).filter((w) => w.length > 2))

  const intersection = new Set([...aWords].filter((x) => bWords.has(x)))
  const union = new Set([...aWords, ...bWords])

  if (union.size === 0) return 0

  const jaccard = intersection.size / union.size
  return 1 - jaccard
}

function compareStyle(a: string, b: string): number {
  const aMetrics = computeStyleMetrics(a)
  const bMetrics = computeStyleMetrics(b)

  let totalDiff = 0
  const keys = Object.keys(aMetrics) as (keyof typeof aMetrics)[]

  for (const key of keys) {
    const diff = Math.abs(aMetrics[key] - bMetrics[key])
    totalDiff += diff
  }

  return Math.min(1, totalDiff / keys.length)
}

function computeStyleMetrics(text: string): {
  avgSentenceLength: number
  punctuationDensity: number
  formalityScore: number
} {
  const sentences = text.split(/[.!?。！？]/).filter((s) => s.trim())
  const words = text.split(/\s+/)
  const punctuation = (text.match(/[,;:，；：]/g) || []).length

  const avgSentenceLength = sentences.length > 0
    ? words.length / sentences.length / 50
    : 0

  const punctuationDensity = words.length > 0
    ? punctuation / words.length
    : 0

  const formalWords = (text.match(/\b(therefore|however|furthermore|此外|因此|然而)\b/gi) || []).length
  const formalityScore = words.length > 0
    ? Math.min(1, formalWords / words.length * 20)
    : 0

  return {
    avgSentenceLength: Math.min(1, avgSentenceLength),
    punctuationDensity: Math.min(1, punctuationDensity * 10),
    formalityScore,
  }
}

let globalDetector: DriftDetector | null = null

export function getGlobalDriftDetector(config?: DriftDetectorConfig): DriftDetector {
  if (!globalDetector) {
    globalDetector = new DriftDetector(config)
  }
  return globalDetector
}

export function resetGlobalDriftDetector(): void {
  globalDetector = null
}

export function formatDriftReport(result: DriftCheckResult): string {
  const driftEmoji = {
    none: "✅",
    minor: "📊",
    significant: "⚠️",
    major: "🚨",
  }

  const lines = [
    `${driftEmoji[result.driftType]} 漂移检测报告`,
    `━━━━━━━━━━━━━━━`,
    `Prompt ID: ${result.promptId}`,
    `漂移程度: ${result.driftType} (${(result.driftScore * 100).toFixed(0)}%)`,
  ]

  if (result.details.length > 0) {
    lines.push(``, `详情:`)
    for (const detail of result.details) {
      lines.push(`  - [${detail.type}] ${detail.description}`)
    }
  }

  return lines.join("\n")
}
