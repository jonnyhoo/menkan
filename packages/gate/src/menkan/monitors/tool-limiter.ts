import { MonitorResult, createMonitorResult } from "./types"

export interface ToolLimiterConfig {
  maxCallsPerTool?: number
  maxTotalCalls?: number
  windowMs?: number
  circuitBreakerThreshold?: number
  circuitBreakerResetMs?: number
  excludeTools?: string[]
}

interface ToolCallRecord {
  toolName: string
  timestamp: number
  success: boolean
}

interface CircuitState {
  failures: number
  lastFailure: number
  isOpen: boolean
  openedAt: number
}

export class ToolLimiter {
  private config: Required<ToolLimiterConfig>
  private callHistory: ToolCallRecord[] = []
  private circuitStates: Map<string, CircuitState> = new Map()

  constructor(config: ToolLimiterConfig = {}) {
    this.config = {
      maxCallsPerTool: config.maxCallsPerTool ?? 50,
      maxTotalCalls: config.maxTotalCalls ?? 200,
      windowMs: config.windowMs ?? 5 * 60 * 1000, // 5 minutes
      circuitBreakerThreshold: config.circuitBreakerThreshold ?? 5,
      circuitBreakerResetMs: config.circuitBreakerResetMs ?? 60 * 1000, // 1 minute
      excludeTools: config.excludeTools ?? [],
    }
  }

  checkBeforeCall(toolName: string): MonitorResult {
    if (this.config.excludeTools.includes(toolName)) {
      return createMonitorResult({ status: "ok", message: "工具已排除限制" })
    }

    const circuitResult = this.checkCircuitBreaker(toolName)
    if (circuitResult.shouldBlock) {
      return circuitResult
    }

    this.cleanupOldRecords()

    const toolCalls = this.callHistory.filter((r) => r.toolName === toolName)
    if (toolCalls.length >= this.config.maxCallsPerTool) {
      return createMonitorResult({
        status: "critical",
        message: `工具 [${toolName}] 调用次数已达上限 (${this.config.maxCallsPerTool}次/${this.config.windowMs / 1000}秒)`,
        shouldBlock: true,
        metadata: {
          toolName,
          currentCalls: toolCalls.length,
          limit: this.config.maxCallsPerTool,
        },
      })
    }

    if (this.callHistory.length >= this.config.maxTotalCalls) {
      return createMonitorResult({
        status: "critical",
        message: `总工具调用次数已达上限 (${this.config.maxTotalCalls}次/${this.config.windowMs / 1000}秒)`,
        shouldBlock: true,
        metadata: {
          currentCalls: this.callHistory.length,
          limit: this.config.maxTotalCalls,
        },
      })
    }

    const warningThreshold = 0.8
    if (toolCalls.length >= this.config.maxCallsPerTool * warningThreshold) {
      return createMonitorResult({
        status: "warning",
        message: `工具 [${toolName}] 调用次数接近上限 (${toolCalls.length}/${this.config.maxCallsPerTool})`,
        shouldBlock: false,
      })
    }

    return createMonitorResult({ status: "ok", message: "调用许可" })
  }

  recordCall(toolName: string, success: boolean): void {
    if (this.config.excludeTools.includes(toolName)) return

    this.callHistory.push({
      toolName,
      timestamp: Date.now(),
      success,
    })

    if (!success) {
      this.recordFailure(toolName)
    } else {
      this.recordSuccess(toolName)
    }
  }

  private checkCircuitBreaker(toolName: string): MonitorResult {
    const state = this.circuitStates.get(toolName)
    if (!state || !state.isOpen) {
      return createMonitorResult()
    }

    const now = Date.now()
    if (now - state.openedAt >= this.config.circuitBreakerResetMs) {
      state.isOpen = false
      state.failures = 0
      return createMonitorResult({ status: "ok", message: "熔断器已重置" })
    }

    const remainingMs = this.config.circuitBreakerResetMs - (now - state.openedAt)
    return createMonitorResult({
      status: "tripped",
      message: `工具 [${toolName}] 熔断中，${Math.ceil(remainingMs / 1000)}秒后重试`,
      shouldBlock: true,
      metadata: {
        toolName,
        failures: state.failures,
        resetInMs: remainingMs,
      },
    })
  }

  private recordFailure(toolName: string): void {
    let state = this.circuitStates.get(toolName)
    if (!state) {
      state = { failures: 0, lastFailure: 0, isOpen: false, openedAt: 0 }
      this.circuitStates.set(toolName, state)
    }

    state.failures++
    state.lastFailure = Date.now()

    if (state.failures >= this.config.circuitBreakerThreshold) {
      state.isOpen = true
      state.openedAt = Date.now()
    }
  }

  private recordSuccess(toolName: string): void {
    const state = this.circuitStates.get(toolName)
    if (state && !state.isOpen) {
      state.failures = Math.max(0, state.failures - 1)
    }
  }

  private cleanupOldRecords(): void {
    const cutoff = Date.now() - this.config.windowMs
    this.callHistory = this.callHistory.filter((r) => r.timestamp > cutoff)
  }

  getStats(): {
    totalCalls: number
    callsByTool: Record<string, number>
    trippedCircuits: string[]
  } {
    this.cleanupOldRecords()

    const callsByTool: Record<string, number> = {}
    for (const record of this.callHistory) {
      callsByTool[record.toolName] = (callsByTool[record.toolName] || 0) + 1
    }

    const trippedCircuits: string[] = []
    for (const [toolName, state] of this.circuitStates) {
      if (state.isOpen) {
        trippedCircuits.push(toolName)
      }
    }

    return {
      totalCalls: this.callHistory.length,
      callsByTool,
      trippedCircuits,
    }
  }

  reset(): void {
    this.callHistory = []
    this.circuitStates.clear()
  }
}

let globalLimiter: ToolLimiter | null = null

export function getGlobalToolLimiter(config?: ToolLimiterConfig): ToolLimiter {
  if (!globalLimiter) {
    globalLimiter = new ToolLimiter(config)
  }
  return globalLimiter
}

export function resetGlobalToolLimiter(): void {
  globalLimiter = null
}
