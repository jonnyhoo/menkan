import { ValidatorResult } from "./types"

export interface ConsensusConfig {
  runs?: number
  minAgreement?: number
  timeout?: number
}

export interface ConsensusResult extends ValidatorResult {
  results: string[]
  consensus: string | null
  agreementRatio: number
  divergentIndices: number[]
}

export type RunFunction = (prompt: string) => Promise<string>

export async function checkConsensus(
  prompt: string,
  runFn: RunFunction,
  config: ConsensusConfig = {},
): Promise<ConsensusResult> {
  const { runs = 3, minAgreement = 0.67, timeout = 30000 } = config

  const results: string[] = []
  const issues: string[] = []
  const suggestions: string[] = []

  const runWithTimeout = async (index: number): Promise<string> => {
    const timeoutPromise = new Promise<string>((_, reject) => {
      setTimeout(() => reject(new Error(`Run ${index} timed out`)), timeout)
    })
    return Promise.race([runFn(prompt), timeoutPromise])
  }

  for (let i = 0; i < runs; i++) {
    try {
      const result = await runWithTimeout(i)
      results.push(result)
    } catch (error) {
      results.push(`[ERROR: ${error instanceof Error ? error.message : "Unknown error"}]`)
      issues.push(`第 ${i + 1} 次运行失败`)
    }
  }

  const validResults = results.filter((r) => !r.startsWith("[ERROR"))
  if (validResults.length === 0) {
    return {
      passed: false,
      confidence: 0,
      issues: ["所有运行都失败"],
      suggestions: ["检查运行函数是否正常"],
      results,
      consensus: null,
      agreementRatio: 0,
      divergentIndices: [],
    }
  }

  const normalizedResults = validResults.map(normalizeForComparison)
  const { consensus, agreementRatio, divergentIndices } = findConsensus(normalizedResults)

  const passed = agreementRatio >= minAgreement

  if (!passed) {
    issues.push(`一致性比例 ${(agreementRatio * 100).toFixed(0)}% 低于阈值 ${(minAgreement * 100).toFixed(0)}%`)
    suggestions.push("结果存在分歧，建议人工复核")
    suggestions.push("考虑增加运行次数或调整提示词")
  }

  const consensusOutput = consensus !== null ? validResults[consensus] : null

  return {
    passed,
    confidence: agreementRatio,
    issues,
    suggestions,
    results,
    consensus: consensusOutput,
    agreementRatio,
    divergentIndices,
    metadata: {
      totalRuns: runs,
      successfulRuns: validResults.length,
      normalizedResults,
    },
  }
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\w\u4e00-\u9fff\s]/g, "")
    .trim()
}

function findConsensus(
  results: string[],
): { consensus: number | null; agreementRatio: number; divergentIndices: number[] } {
  if (results.length === 0) {
    return { consensus: null, agreementRatio: 0, divergentIndices: [] }
  }

  if (results.length === 1) {
    return { consensus: 0, agreementRatio: 1, divergentIndices: [] }
  }

  const groups = new Map<number, number[]>()

  for (let i = 0; i < results.length; i++) {
    let foundGroup = false

    for (const [representative, members] of groups) {
      if (isSimilar(results[i], results[representative])) {
        members.push(i)
        foundGroup = true
        break
      }
    }

    if (!foundGroup) {
      groups.set(i, [i])
    }
  }

  let largestGroup: number[] = []
  let consensusIndex: number | null = null

  for (const [representative, members] of groups) {
    if (members.length > largestGroup.length) {
      largestGroup = members
      consensusIndex = representative
    }
  }

  const agreementRatio = largestGroup.length / results.length

  const divergentIndices: number[] = []
  for (let i = 0; i < results.length; i++) {
    if (!largestGroup.includes(i)) {
      divergentIndices.push(i)
    }
  }

  return { consensus: consensusIndex, agreementRatio, divergentIndices }
}

function isSimilar(a: string, b: string, threshold = 0.8): boolean {
  if (a === b) return true

  const distance = levenshteinDistance(a, b)
  const maxLength = Math.max(a.length, b.length)
  const similarity = 1 - distance / maxLength

  return similarity >= threshold
}

function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length

  const matrix: number[][] = []

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i]
  }

  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1]
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1,
        )
      }
    }
  }

  return matrix[b.length][a.length]
}

export function formatConsensusReport(result: ConsensusResult): string {
  const lines = [
    `📊 一致性检查报告`,
    `━━━━━━━━━━━━━━━━━━`,
    `运行次数: ${result.results.length}`,
    `一致性: ${(result.agreementRatio * 100).toFixed(0)}%`,
    `状态: ${result.passed ? "✅ 通过" : "❌ 未通过"}`,
  ]

  if (result.divergentIndices.length > 0) {
    lines.push(``, `分歧结果: 第 ${result.divergentIndices.map((i) => i + 1).join(", ")} 次运行`)
  }

  if (result.consensus) {
    lines.push(``, `共识结果:`, result.consensus.slice(0, 200) + (result.consensus.length > 200 ? "..." : ""))
  }

  return lines.join("\n")
}
