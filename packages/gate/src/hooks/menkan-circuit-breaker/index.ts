import { z } from "zod"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig } from "../../menkan/core/types"

/**
 * Circuit Breaker States:
 * - CLOSED: Normal operation, calls pass through
 * - OPEN: Circuit tripped, calls are blocked
 * - HALF_OPEN: Testing if service recovered, limited calls allowed
 */
export const CircuitStateSchema = z.enum(["CLOSED", "OPEN", "HALF_OPEN"])
export type CircuitState = z.infer<typeof CircuitStateSchema>

const CircuitBreakerStateSchema = z.object({
  state: CircuitStateSchema,
  consecutiveFailures: z.number(),
  lastFailureTimestamp: z.number().optional(),
  openedAt: z.number().optional(),
  halfOpenCallCount: z.number(),
  lastSuccessTimestamp: z.number().optional(),
})

type CircuitBreakerState = z.infer<typeof CircuitBreakerStateSchema>

// Configuration parameters
const DEFAULT_FAILURE_THRESHOLD = 3
const DEFAULT_TIMEOUT_SECONDS = 60
const DEFAULT_HALF_OPEN_MAX_CALLS = 1

// Session-scoped circuit breaker states
const circuitStates = new Map<string, CircuitBreakerState>()

function getOrCreateState(sessionId: string): CircuitBreakerState {
  let state = circuitStates.get(sessionId)
  if (!state) {
    state = {
      state: "CLOSED",
      consecutiveFailures: 0,
      halfOpenCallCount: 0,
    }
    circuitStates.set(sessionId, state)
  }
  return state
}

/**
 * Check if the circuit should transition from OPEN to HALF_OPEN
 * based on timeout expiration
 */
function checkTimeoutExpiration(
  cbState: CircuitBreakerState,
  timeoutSeconds: number
): void {
  if (cbState.state !== "OPEN" || !cbState.openedAt) {
    return
  }

  const now = Date.now()
  const timeoutMs = timeoutSeconds * 1000
  const elapsed = now - cbState.openedAt

  if (elapsed >= timeoutMs) {
    cbState.state = "HALF_OPEN"
    cbState.halfOpenCallCount = 0
  }
}

/**
 * Determine if an operation result indicates a failure
 */
function isFailure(toolResult: unknown): boolean {
  if (!toolResult || typeof toolResult !== "object") {
    return false
  }

  const result = toolResult as Record<string, unknown>

  // Check explicit error flag
  if (result.error) {
    return true
  }

  // Check exit code for command results
  if (result.exitCode !== undefined && result.exitCode !== 0) {
    return true
  }

  // Check for exception/error messages
  if (result.exception || result.errorMessage) {
    return true
  }

  return false
}

/**
 * Handle state transition on failure
 */
function handleFailure(
  cbState: CircuitBreakerState,
  failureThreshold: number
): void {
  const now = Date.now()
  cbState.consecutiveFailures++
  cbState.lastFailureTimestamp = now

  switch (cbState.state) {
    case "CLOSED":
      if (cbState.consecutiveFailures >= failureThreshold) {
        // Trip the circuit
        cbState.state = "OPEN"
        cbState.openedAt = now
      }
      break

    case "HALF_OPEN":
      // Any failure in HALF_OPEN trips the circuit again
      cbState.state = "OPEN"
      cbState.openedAt = now
      cbState.halfOpenCallCount = 0
      break

    case "OPEN":
      // Already open, just update timestamp
      cbState.openedAt = now
      break
  }
}

/**
 * Handle state transition on success
 */
function handleSuccess(cbState: CircuitBreakerState): void {
  const now = Date.now()
  cbState.lastSuccessTimestamp = now

  switch (cbState.state) {
    case "CLOSED":
      // Reset consecutive failures on success
      cbState.consecutiveFailures = 0
      break

    case "HALF_OPEN":
      // Success in HALF_OPEN means recovery
      cbState.state = "CLOSED"
      cbState.consecutiveFailures = 0
      cbState.halfOpenCallCount = 0
      cbState.openedAt = undefined
      break

    case "OPEN":
      // Shouldn't happen (calls blocked), but handle gracefully
      break
  }
}

/**
 * Pre-tool-use: Check if circuit is OPEN and block if so
 */
async function handlePreToolUse(
  ctx: HookContext,
  config: CircuitBreakerConfig
): Promise<HookResult> {
  const sessionId = ctx.workItemId || "default"
  const cbState = getOrCreateState(sessionId)

  // Check if timeout has expired (OPEN → HALF_OPEN)
  checkTimeoutExpiration(cbState, config.timeoutSeconds)

  if (cbState.state === "OPEN") {
    const remainingSeconds = cbState.openedAt
      ? Math.ceil((config.timeoutSeconds * 1000 - (Date.now() - cbState.openedAt)) / 1000)
      : config.timeoutSeconds

    return createHookResult({
      blocked: true,
      message: formatCircuitOpenMessage(cbState, remainingSeconds),
      data: {
        circuitBreaker: {
          state: cbState.state,
          consecutiveFailures: cbState.consecutiveFailures,
          remainingSeconds,
        },
        action: "circuit_open",
      },
    })
  }

  if (cbState.state === "HALF_OPEN") {
    // Check if we've exceeded max calls in HALF_OPEN
    if (cbState.halfOpenCallCount >= config.halfOpenMaxCalls) {
      return createHookResult({
        blocked: true,
        message: formatHalfOpenLimitMessage(),
        data: {
          circuitBreaker: {
            state: cbState.state,
            halfOpenCallCount: cbState.halfOpenCallCount,
            maxCalls: config.halfOpenMaxCalls,
          },
          action: "half_open_limit",
        },
      })
    }

    // Allow the call but increment counter
    cbState.halfOpenCallCount++
  }

  return createHookResult()
}

/**
 * Post-tool-use: Record success/failure and update state
 */
async function handlePostToolUse(
  ctx: HookContext,
  config: CircuitBreakerConfig
): Promise<HookResult> {
  const sessionId = ctx.workItemId || "default"
  const cbState = getOrCreateState(sessionId)

  const failed = isFailure(ctx.toolResult)

  if (failed) {
    handleFailure(cbState, config.failureThreshold)

    // If circuit just opened, notify
    if (cbState.state === "OPEN" && cbState.consecutiveFailures === config.failureThreshold) {
      return createHookResult({
        blocked: false,
        message: formatCircuitTrippedMessage(cbState, config),
        data: {
          circuitBreaker: {
            state: cbState.state,
            consecutiveFailures: cbState.consecutiveFailures,
            timeoutSeconds: config.timeoutSeconds,
          },
          action: "circuit_tripped",
        },
      })
    }
  } else {
    const previousState = cbState.state
    handleSuccess(cbState)

    // If recovered from HALF_OPEN, notify
    if (previousState === "HALF_OPEN" && cbState.state === "CLOSED") {
      return createHookResult({
        blocked: false,
        message: formatCircuitRecoveredMessage(),
        data: {
          circuitBreaker: {
            state: cbState.state,
          },
          action: "circuit_recovered",
        },
      })
    }
  }

  return createHookResult()
}

interface CircuitBreakerConfig {
  failureThreshold: number
  timeoutSeconds: number
  halfOpenMaxCalls: number
}

function getConfig(_menkanConfig: MenkanConfig): CircuitBreakerConfig {
  // Could be extended to read from menkan config
  return {
    failureThreshold: DEFAULT_FAILURE_THRESHOLD,
    timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
    halfOpenMaxCalls: DEFAULT_HALF_OPEN_MAX_CALLS,
  }
}

function formatCircuitOpenMessage(cbState: CircuitBreakerState, remainingSeconds: number): string {
  const lines = [
    "🔴 熔断器已开启",
    `连续失败次数: ${cbState.consecutiveFailures}`,
    `剩余冷却时间: ${remainingSeconds} 秒`,
    "",
    "熔断状态下所有工具调用被阻断，防止反复失败浪费资源。",
    "",
    "建议操作:",
    "  - 等待冷却时间结束后自动进入试探状态",
    "  - 使用 /gate status 检查状态",
    "  - 使用 /gate circuit-reset 强制重置熔断器",
  ]
  return lines.join("\n")
}

function formatHalfOpenLimitMessage(): string {
  const lines = [
    "🟡 熔断器试探中",
    "已达到试探调用上限，等待结果...",
    "",
    "请等待当前试探调用完成后再继续。",
  ]
  return lines.join("\n")
}

function formatCircuitTrippedMessage(
  cbState: CircuitBreakerState,
  config: CircuitBreakerConfig
): string {
  const lines = [
    "⚡ 熔断器已触发",
    `连续失败 ${cbState.consecutiveFailures} 次，熔断器已开启`,
    `冷却时间: ${config.timeoutSeconds} 秒`,
    "",
    "后续工具调用将被阻断，直到冷却结束。",
  ]
  return lines.join("\n")
}

function formatCircuitRecoveredMessage(): string {
  const lines = [
    "✅ 熔断器已恢复",
    "试探调用成功，熔断器已关闭。",
    "",
    "系统已恢复正常运行。",
  ]
  return lines.join("\n")
}

// Exported utilities for external use

export function resetCircuitBreaker(sessionId: string): void {
  circuitStates.delete(sessionId)
}

export function getCircuitBreakerState(sessionId: string): CircuitBreakerState | undefined {
  return circuitStates.get(sessionId)
}

export function forceOpenCircuit(sessionId: string): void {
  const state = getOrCreateState(sessionId)
  state.state = "OPEN"
  state.openedAt = Date.now()
}

export function forceCloseCircuit(sessionId: string): void {
  const state = getOrCreateState(sessionId)
  state.state = "CLOSED"
  state.consecutiveFailures = 0
  state.halfOpenCallCount = 0
  state.openedAt = undefined
}

export const menkanCircuitBreaker: Hook = {
  name: "menkan-circuit-breaker",
  triggers: ["pre-tool-use", "post-tool-use"],
  priority: 100, // Run before loop-detector (110)

  enabled: (config: MenkanConfig) => {
    return config.enabled && config.loop_detection
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    const config = getConfig(ctx.config)

    if (ctx.trigger === "pre-tool-use") {
      return handlePreToolUse(ctx, config)
    }

    if (ctx.trigger === "post-tool-use") {
      return handlePostToolUse(ctx, config)
    }

    return createHookResult()
  },
}

export default menkanCircuitBreaker
