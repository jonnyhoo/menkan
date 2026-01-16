import { ValidatorResult, createValidatorResult } from "./types"

const EVIDENCE_PATTERNS = [
  /\[REF-\d+\]/i,
  /\[来源:.+?\]/,
  /\[Source:.+?\]/i,
  /根据.+?(文档|记录|证据)/,
  /According to .+/i,
  /\(见.+?\)/,
  /\(see .+?\)/i,
]

const ASSERTION_PATTERNS = [
  /必须|应该|需要|一定/,
  /must|should|shall|require/i,
  /建议|推荐/,
  /recommend/i,
  /禁止|不得|不允许/,
  /prohibit|forbidden|must not/i,
]

const NEEDS_VERIFICATION_TAG = "[需验证]"

export interface EvidenceValidationOptions {
  strictMode?: boolean
  markUnverified?: boolean
  minConfidence?: number
}

export function validateEvidence(
  output: string,
  options: EvidenceValidationOptions = {},
): ValidatorResult {
  const { strictMode = false, markUnverified = true, minConfidence = 0.7 } = options

  const lines = output.split("\n")
  const issues: string[] = []
  const suggestions: string[] = []
  const unverifiedAssertions: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    const hasAssertion = ASSERTION_PATTERNS.some((p) => p.test(line))
    if (!hasAssertion) continue

    const hasEvidence = EVIDENCE_PATTERNS.some((p) => p.test(line))
    if (hasEvidence) continue

    const nearbyHasEvidence = checkNearbyEvidence(lines, i)
    if (nearbyHasEvidence) continue

    unverifiedAssertions.push(line)
    issues.push(`第 ${i + 1} 行断言缺少证据引用: "${truncate(line, 60)}"`)
  }

  if (unverifiedAssertions.length > 0) {
    if (markUnverified) {
      suggestions.push(`为以下断言添加 ${NEEDS_VERIFICATION_TAG} 标记或补充证据引用`)
    }
    suggestions.push("使用 [REF-xxx] 格式引用证据")
    suggestions.push("或使用 [来源: xxx] 标注来源")
  }

  const totalAssertions = lines.filter((l) =>
    ASSERTION_PATTERNS.some((p) => p.test(l)),
  ).length
  const verifiedRatio = totalAssertions > 0
    ? (totalAssertions - unverifiedAssertions.length) / totalAssertions
    : 1.0

  const passed = strictMode
    ? unverifiedAssertions.length === 0
    : verifiedRatio >= minConfidence

  return createValidatorResult({
    passed,
    confidence: verifiedRatio,
    issues,
    suggestions,
    metadata: {
      totalAssertions,
      unverifiedCount: unverifiedAssertions.length,
      verifiedRatio,
    },
  })
}

function checkNearbyEvidence(lines: string[], index: number): boolean {
  const range = 2
  const start = Math.max(0, index - range)
  const end = Math.min(lines.length - 1, index + range)

  for (let i = start; i <= end; i++) {
    if (i === index) continue
    if (EVIDENCE_PATTERNS.some((p) => p.test(lines[i]))) {
      return true
    }
  }
  return false
}

function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str
  return str.slice(0, maxLength - 3) + "..."
}

export function markUnverifiedAssertions(output: string): string {
  const result = validateEvidence(output, { strictMode: true })
  if (result.passed) return output

  const lines = output.split("\n")
  const marked = lines.map((line, i) => {
    const hasAssertion = ASSERTION_PATTERNS.some((p) => p.test(line))
    const hasEvidence = EVIDENCE_PATTERNS.some((p) => p.test(line))

    if (hasAssertion && !hasEvidence && !line.includes(NEEDS_VERIFICATION_TAG)) {
      const nearbyHasEvidence = checkNearbyEvidence(lines, i)
      if (!nearbyHasEvidence) {
        return `${line} ${NEEDS_VERIFICATION_TAG}`
      }
    }
    return line
  })

  return marked.join("\n")
}
