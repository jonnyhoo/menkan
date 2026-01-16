import { ValidatorResult, createValidatorResult } from "./types"

const GARBLED_PATTERNS = [
  /[\uFFFD]{2,}/,                    // 连续替换字符
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F]{3,}/, // 连续控制字符
  /[�]{2,}/,                         // 连续问号替换
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/, // 孤立的高代理项
  /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/, // 孤立的低代理项
]

const REPETITION_PATTERNS = [
  /(.)\1{10,}/,                      // 单字符重复超过 10 次
  /(.{2,5})\1{5,}/,                  // 短序列重复超过 5 次
]

const MIXED_ENCODING_PATTERNS = [
  /[\u4E00-\u9FFF][\x00-\x1F][\u4E00-\u9FFF]/, // 中文夹杂控制字符
  /[a-zA-Z]{3,}[\uFFFD]+[a-zA-Z]{3,}/, // 英文夹杂替换字符
]

export interface EncodingCheckOptions {
  checkGarbled?: boolean
  checkRepetition?: boolean
  checkMixedEncoding?: boolean
  maxRepetitionLength?: number
}

export interface EncodingIssue {
  type: "garbled" | "repetition" | "mixed_encoding" | "invalid_utf8"
  position: number
  text: string
  description: string
}

export function checkEncoding(
  output: string,
  options: EncodingCheckOptions = {},
): ValidatorResult {
  const {
    checkGarbled = true,
    checkRepetition = true,
    checkMixedEncoding = true,
  } = options

  const issues: string[] = []
  const suggestions: string[] = []
  const detectedIssues: EncodingIssue[] = []

  if (checkGarbled) {
    for (const pattern of GARBLED_PATTERNS) {
      const match = output.match(pattern)
      if (match && match.index !== undefined) {
        detectedIssues.push({
          type: "garbled",
          position: match.index,
          text: match[0].slice(0, 20),
          description: "检测到乱码字符序列",
        })
        issues.push(`位置 ${match.index}: 检测到乱码字符`)
      }
    }
  }

  if (checkRepetition) {
    for (const pattern of REPETITION_PATTERNS) {
      const match = output.match(pattern)
      if (match && match.index !== undefined) {
        detectedIssues.push({
          type: "repetition",
          position: match.index,
          text: match[0].slice(0, 30),
          description: "检测到异常字符重复",
        })
        issues.push(`位置 ${match.index}: 检测到异常重复 "${match[1]?.slice(0, 5) || match[0][0]}..."`)
      }
    }
  }

  if (checkMixedEncoding) {
    for (const pattern of MIXED_ENCODING_PATTERNS) {
      const match = output.match(pattern)
      if (match && match.index !== undefined) {
        detectedIssues.push({
          type: "mixed_encoding",
          position: match.index,
          text: match[0].slice(0, 20),
          description: "检测到编码混乱",
        })
        issues.push(`位置 ${match.index}: 检测到编码混乱`)
      }
    }
  }

  const nullCount = (output.match(/\0/g) || []).length
  if (nullCount > 0) {
    detectedIssues.push({
      type: "invalid_utf8",
      position: output.indexOf("\0"),
      text: "\\0",
      description: `检测到 ${nullCount} 个空字符`,
    })
    issues.push(`检测到 ${nullCount} 个空字符 (NUL)`)
  }

  const passed = detectedIssues.length === 0

  if (!passed) {
    suggestions.push("建议重新生成输出")
    suggestions.push("检查输入是否包含异常字符")
  }

  const confidence = passed ? 1.0 : Math.max(0, 1 - detectedIssues.length * 0.2)

  return createValidatorResult({
    passed,
    confidence,
    issues,
    suggestions,
    metadata: {
      detectedIssues,
      totalIssues: detectedIssues.length,
    },
  })
}

export function cleanGarbledOutput(output: string): string {
  let result = output

  result = result.replace(/[\uFFFD]+/g, "")
  result = result.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, "")
  result = result.replace(/(.)\1{10,}/g, (_match, char) => char.repeat(3) + "...")
  result = result.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "")
  result = result.replace(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")

  return result
}
