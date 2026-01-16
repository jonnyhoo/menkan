import { z } from "zod"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig } from "../../menkan/core/types"

const _LoopStateSchema = z.object({
  errorHistory: z.array(z.object({
    timestamp: z.number(),
    toolName: z.string(),
    errorHash: z.string(),
    message: z.string(),
  })),
  actionHistory: z.array(z.object({
    timestamp: z.number(),
    toolName: z.string(),
    argsHash: z.string(),
  })),
  lastReset: z.number(),
  originalInstruction: z.string().optional(),
  taskKeywords: z.array(z.string()).optional(),
  conclusionAttempts: z.number().optional(),
  lastConclusionTimestamp: z.number().optional(),
})

type LoopState = z.infer<typeof _LoopStateSchema>

const sessionStates = new Map<string, LoopState>()

const LOOP_DETECTION_WINDOW_MS = 5 * 60 * 1000
const MAX_SAME_ERROR_COUNT = 3
const MAX_SAME_ACTION_COUNT = 5
const RESET_THRESHOLD_MS = 10 * 60 * 1000
const MIN_ACTIONS_BEFORE_CONCLUSION = 3
const MAX_PREMATURE_CONCLUSIONS = 2
const DRIFT_DETECTION_THRESHOLD = 5

function hashString(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return hash.toString(36)
}

function normalizeError(error: unknown): string {
  if (typeof error === "string") {
    return error.replace(/\d+/g, "N").replace(/0x[a-f0-9]+/gi, "0xN")
  }
  if (error instanceof Error) {
    return normalizeError(error.message)
  }
  return String(error)
}

function getOrCreateState(sessionId: string): LoopState {
  let state = sessionStates.get(sessionId)
  if (!state) {
    state = {
      errorHistory: [],
      actionHistory: [],
      lastReset: Date.now(),
    }
    sessionStates.set(sessionId, state)
  }
  return state
}

function pruneOldEntries(state: LoopState): void {
  const now = Date.now()
  const cutoff = now - LOOP_DETECTION_WINDOW_MS

  state.errorHistory = state.errorHistory.filter(e => e.timestamp > cutoff)
  state.actionHistory = state.actionHistory.filter(a => a.timestamp > cutoff)

  if (now - state.lastReset > RESET_THRESHOLD_MS) {
    state.errorHistory = []
    state.actionHistory = []
    state.lastReset = now
  }
}

interface LoopDetectionResult {
  detected: boolean
  type?: "error_loop" | "action_loop" | "circular_reasoning" | "premature_conclusion" | "instruction_drift"
  count: number
  pattern?: string
  suggestion?: string
}

// 结论性工具/消息模式
const CONCLUSION_PATTERNS = [
  /任务完成/,
  /已完成/,
  /完成了/,
  /搞定/,
  /done/i,
  /finished/i,
  /completed/i,
  /task.*complete/i,
]

// 检测是否为结论性操作
function isConclusion(toolName: string, args: Record<string, unknown>): boolean {
  const conclusionTools = ["attempt_completion", "task_complete", "submit_result"]
  if (conclusionTools.includes(toolName)) {
    return true
  }

  // 检查消息内容
  const content = String(args?.message || args?.content || args?.result || "")
  return CONCLUSION_PATTERNS.some(p => p.test(content))
}

// 从指令中提取关键词
function extractKeywords(instruction: string): string[] {
  const stopWords = new Set(["的", "是", "在", "了", "和", "与", "或", "要", "请", "帮", "我", "a", "the", "is", "to", "for", "and", "or"])
  
  // 提取英文单词
  const englishWords = instruction
    .toLowerCase()
    .match(/[a-z]+/g) || []
  
  // 提取中文词汇（简单分词：2-4字组合）
  const chineseText = instruction.replace(/[^\u4e00-\u9fa5]/g, "")
  const chineseWords: string[] = []
  
  // 提取2字、3字、4字词组
  for (let len = 2; len <= 4; len++) {
    for (let i = 0; i <= chineseText.length - len; i++) {
      const word = chineseText.slice(i, i + len)
      if (!stopWords.has(word)) {
        chineseWords.push(word)
      }
    }
  }
  
  // 合并并去重
  const allWords = [...englishWords, ...chineseWords]
    .filter(w => w.length > 1 && !stopWords.has(w))
  
  return [...new Set(allWords)]
}

// 检测操作是否与原始指令相关
function isRelatedToInstruction(toolName: string, args: Record<string, unknown>, keywords: string[]): boolean {
  if (keywords.length === 0) return true

  const content = JSON.stringify({ toolName, args }).toLowerCase()
  const matchCount = keywords.filter(kw => content.includes(kw)).length
  return matchCount > 0 || keywords.length < 2
}

function detectErrorLoop(state: LoopState, errorHash: string): LoopDetectionResult {
  const sameErrors = state.errorHistory.filter(e => e.errorHash === errorHash)
  
  if (sameErrors.length >= MAX_SAME_ERROR_COUNT) {
    return {
      detected: true,
      type: "error_loop",
      count: sameErrors.length,
      pattern: sameErrors[0]?.message,
      suggestion: "检测到重复错误，建议：1) 换一种方法 2) 寻求帮助 3) 先修复根本问题",
    }
  }

  return { detected: false, count: sameErrors.length }
}

function detectActionLoop(state: LoopState, argsHash: string, toolName: string): LoopDetectionResult {
  const sameActions = state.actionHistory.filter(
    a => a.argsHash === argsHash && a.toolName === toolName
  )

  if (sameActions.length >= MAX_SAME_ACTION_COUNT) {
    return {
      detected: true,
      type: "action_loop",
      count: sameActions.length,
      pattern: `${toolName} with same args`,
      suggestion: "检测到重复操作，可能陷入循环。建议检查前置条件或换方法。",
    }
  }

  return { detected: false, count: sameActions.length }
}

function detectCircularReasoning(state: LoopState): LoopDetectionResult {
  if (state.actionHistory.length < 6) {
    return { detected: false, count: 0 }
  }

  const recent = state.actionHistory.slice(-12)
  
  // 统计工具调用频率
  const toolCounts = new Map<string, number>()
  for (const action of recent) {
    toolCounts.set(action.toolName, (toolCounts.get(action.toolName) || 0) + 1)
  }

  // 检查是否有少量工具反复交替使用
  const uniqueTools = toolCounts.size
  const totalActions = recent.length
  
  // 如果只用了2-3种工具但执行了8次以上，可能是循环
  if (uniqueTools <= 3 && totalActions >= 8) {
    // 检查是否有工具被重复使用多次
    const maxCount = Math.max(...toolCounts.values())
    if (maxCount >= 4) {
      const repeatedTools = [...toolCounts.entries()]
        .filter(([_, count]) => count >= 3)
        .map(([tool, _]) => tool)
      
      return {
        detected: true,
        type: "circular_reasoning",
        count: maxCount,
        pattern: repeatedTools.join(" ↔ "),
        suggestion: "检测到循环推理模式。建议退出当前思路，重新规划。",
      }
    }
  }

  return { detected: false, count: 0 }
}

function detectPrematureConclusion(
  state: LoopState,
  toolName: string,
  args: Record<string, unknown>
): LoopDetectionResult {
  if (!isConclusion(toolName, args)) {
    return { detected: false, count: 0 }
  }

  // 不计算当前结论操作本身，只计算实际工作操作
  const conclusionTools = ["attempt_completion", "task_complete", "submit_result", "send_message"]
  const workActionCount = state.actionHistory.filter(
    a => !conclusionTools.includes(a.toolName) && !CONCLUSION_PATTERNS.some(p => p.test(a.toolName))
  ).length

  const now = Date.now()

  // 检查是否有足够的工作操作历史
  if (workActionCount < MIN_ACTIONS_BEFORE_CONCLUSION) {
    const attempts = (state.conclusionAttempts || 0) + 1
    state.conclusionAttempts = attempts
    state.lastConclusionTimestamp = now

    if (attempts >= MAX_PREMATURE_CONCLUSIONS) {
      return {
        detected: true,
        type: "premature_conclusion",
        count: attempts,
        pattern: `仅 ${workActionCount} 次工作操作后尝试结束`,
        suggestion: "检测到过早结束。任务可能未完成，建议：1) 验证所有需求已满足 2) 运行测试确认 3) 检查边界情况",
      }
    }
  } else {
    // 有足够操作时重置计数
    state.conclusionAttempts = 0
  }

  state.lastConclusionTimestamp = now
  return { detected: false, count: state.conclusionAttempts || 0 }
}

function detectInstructionDrift(
  state: LoopState,
  toolName: string,
  args: Record<string, unknown>
): LoopDetectionResult {
  const keywords = state.taskKeywords || []
  if (keywords.length === 0) {
    return { detected: false, count: 0 }
  }

  // 跳过读取类工具，它们通常是探索性的
  const readOnlyTools = ["read_file", "read_files", "grep", "file_glob", "ls", "cat", "find"]
  if (readOnlyTools.includes(toolName)) {
    return { detected: false, count: 0 }
  }

  // 统计最近操作中与原始指令无关的比例
  const recentActions = state.actionHistory.slice(-DRIFT_DETECTION_THRESHOLD)
  let unrelatedCount = 0

  // 当前操作是否相关
  if (!isRelatedToInstruction(toolName, args, keywords)) {
    unrelatedCount++
  }

  // 检查最近操作（简化：仅基于工具名判断）
  for (const action of recentActions) {
    if (!readOnlyTools.includes(action.toolName)) {
      // 通过工具名简单判断
      const toolLower = action.toolName.toLowerCase()
      const hasKeywordMatch = keywords.some(kw => toolLower.includes(kw))
      if (!hasKeywordMatch && keywords.length >= 2) {
        unrelatedCount++
      }
    }
  }

  const threshold = Math.ceil(DRIFT_DETECTION_THRESHOLD * 0.6)
  if (unrelatedCount >= threshold && state.actionHistory.length >= DRIFT_DETECTION_THRESHOLD) {
    return {
      detected: true,
      type: "instruction_drift",
      count: unrelatedCount,
      pattern: `最近 ${DRIFT_DETECTION_THRESHOLD} 次操作中 ${unrelatedCount} 次与原始任务无关`,
      suggestion: "检测到偏离原始指令。建议：1) 重新阅读原始需求 2) 检查当前操作是否与任务相关 3) 考虑是否需要回到主线任务",
    }
  }

  return { detected: false, count: unrelatedCount }
}

async function handlePostToolUse(ctx: HookContext): Promise<HookResult> {
  const sessionId = ctx.workItemId || "default"
  const state = getOrCreateState(sessionId)
  pruneOldEntries(state)

  const toolName = ctx.toolName || "unknown"
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>
  const argsHash = hashString(JSON.stringify(toolArgs))
  const now = Date.now()

  state.actionHistory.push({
    timestamp: now,
    toolName,
    argsHash,
  })

  const result = ctx.toolResult as Record<string, unknown> | undefined
  const hasError = result?.error || result?.exitCode !== undefined && result.exitCode !== 0

  if (hasError) {
    const errorMsg = normalizeError(result?.error || result?.stderr || result?.message || "unknown error")
    const errorHash = hashString(errorMsg)

    state.errorHistory.push({
      timestamp: now,
      toolName,
      errorHash,
      message: errorMsg.slice(0, 200),
    })

    const errorLoopResult = detectErrorLoop(state, errorHash)
    if (errorLoopResult.detected) {
      state.errorHistory = []
      return createHookResult({
        blocked: true,
        message: formatLoopMessage(errorLoopResult),
        data: { loopDetection: errorLoopResult, action: "loop_detected" },
      })
    }
  }

  const actionLoopResult = detectActionLoop(state, argsHash, toolName)
  if (actionLoopResult.detected) {
    state.actionHistory = []
    return createHookResult({
      blocked: true,
      message: formatLoopMessage(actionLoopResult),
      data: { loopDetection: actionLoopResult, action: "loop_detected" },
    })
  }

  const circularResult = detectCircularReasoning(state)
  if (circularResult.detected) {
    state.actionHistory = []
    return createHookResult({
      blocked: true,
      message: formatLoopMessage(circularResult),
      data: { loopDetection: circularResult, action: "loop_detected" },
    })
  }

  // 检测过早结束
  const prematureResult = detectPrematureConclusion(state, toolName, toolArgs)
  if (prematureResult.detected) {
    state.conclusionAttempts = 0
    return createHookResult({
      blocked: true,
      message: formatLoopMessage(prematureResult),
      data: { loopDetection: prematureResult, action: "loop_detected" },
    })
  }

  // 检测指令偏离
  const driftResult = detectInstructionDrift(state, toolName, toolArgs)
  if (driftResult.detected) {
    return createHookResult({
      blocked: true,
      message: formatLoopMessage(driftResult),
      data: { loopDetection: driftResult, action: "loop_detected" },
    })
  }

  return createHookResult()
}

function formatLoopMessage(result: LoopDetectionResult): string {
  const typeLabels: Record<string, string> = {
    error_loop: "🔄 错误循环",
    action_loop: "🔄 操作循环",
    circular_reasoning: "🔄 循环推理",
    premature_conclusion: "⚠️ 过早结束",
    instruction_drift: "↗️ 指令偏离",
  }

  const lines = [
    typeLabels[result.type!] || "🔄 循环检测",
    `检测次数: ${result.count}`,
  ]

  if (result.pattern) {
    lines.push(`模式: ${result.pattern}`)
  }

  if (result.suggestion) {
    lines.push("", result.suggestion)
  }

  lines.push("", "建议操作:")
  lines.push("  - 暂停当前任务，重新分析问题")
  lines.push("  - 使用 /gate status 检查状态")
  lines.push("  - 考虑分解为更小的任务")

  return lines.join("\n")
}

export function resetLoopState(sessionId: string): void {
  sessionStates.delete(sessionId)
}

export function getLoopState(sessionId: string): LoopState | undefined {
  return sessionStates.get(sessionId)
}

export function setOriginalInstruction(sessionId: string, instruction: string): void {
  const state = getOrCreateState(sessionId)
  state.originalInstruction = instruction
  state.taskKeywords = extractKeywords(instruction)
}

export const menkanLoopDetector: Hook = {
  name: "menkan-loop-detector",
  triggers: ["post-tool-use"],
  priority: 110,

  enabled: (config: MenkanConfig) => {
    return config.enabled && config.loop_detection
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    if (ctx.trigger === "post-tool-use") {
      return handlePostToolUse(ctx)
    }
    return createHookResult()
  },
}

export default menkanLoopDetector
