import { MonitorResult, createMonitorResult } from "./types"

export interface TokenUsageRecord {
  timestamp: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  model?: string
  sessionId?: string
}

export interface TokenMonitorConfig {
  maxTokensPerRequest?: number
  maxTokensPerSession?: number
  warningThreshold?: number
  windowMs?: number
  anomalyStdDevMultiplier?: number
}

export class TokenMonitor {
  private config: Required<TokenMonitorConfig>
  private usageHistory: TokenUsageRecord[] = []
  private sessionTotals: Map<string, number> = new Map()

  constructor(config: TokenMonitorConfig = {}) {
    this.config = {
      maxTokensPerRequest: config.maxTokensPerRequest ?? 100000,
      maxTokensPerSession: config.maxTokensPerSession ?? 1000000,
      warningThreshold: config.warningThreshold ?? 0.8,
      windowMs: config.windowMs ?? 60 * 60 * 1000, // 1 hour
      anomalyStdDevMultiplier: config.anomalyStdDevMultiplier ?? 2.5,
    }
  }

  trackUsage(
    inputTokens: number,
    outputTokens: number,
    sessionId?: string,
    model?: string,
  ): MonitorResult {
    const totalTokens = inputTokens + outputTokens

    const record: TokenUsageRecord = {
      timestamp: Date.now(),
      inputTokens,
      outputTokens,
      totalTokens,
      model,
      sessionId,
    }

    this.usageHistory.push(record)
    this.cleanupOldRecords()

    if (sessionId) {
      const currentTotal = this.sessionTotals.get(sessionId) || 0
      this.sessionTotals.set(sessionId, currentTotal + totalTokens)
    }

    const issues: string[] = []
    let status: "ok" | "warning" | "critical" = "ok"

    if (totalTokens > this.config.maxTokensPerRequest) {
      status = "critical"
      issues.push(`单次请求 token 数 (${totalTokens}) 超过上限 (${this.config.maxTokensPerRequest})`)
    } else if (totalTokens > this.config.maxTokensPerRequest * this.config.warningThreshold) {
      status = "warning"
      issues.push(`单次请求 token 数 (${totalTokens}) 接近上限`)
    }

    if (sessionId) {
      const sessionTotal = this.sessionTotals.get(sessionId) || 0
      if (sessionTotal > this.config.maxTokensPerSession) {
        status = "critical"
        issues.push(`会话 token 总数 (${sessionTotal}) 超过上限 (${this.config.maxTokensPerSession})`)
      } else if (sessionTotal > this.config.maxTokensPerSession * this.config.warningThreshold) {
        if (status !== "critical") status = "warning"
        issues.push(`会话 token 总数 (${sessionTotal}) 接近上限`)
      }
    }

    const anomaly = this.detectAnomaly(totalTokens)
    if (anomaly.isAnomaly) {
      if (status !== "critical") status = "warning"
      issues.push(`检测到异常: ${anomaly.reason}`)
    }

    return createMonitorResult({
      status,
      message: issues.join("; ") || "Token 使用正常",
      shouldBlock: status === "critical",
      metadata: {
        inputTokens,
        outputTokens,
        totalTokens,
        sessionTotal: sessionId ? this.sessionTotals.get(sessionId) : undefined,
        anomalyDetected: anomaly.isAnomaly,
      },
    })
  }

  detectAnomaly(currentTokens: number): { isAnomaly: boolean; reason: string } {
    if (this.usageHistory.length < 5) {
      return { isAnomaly: false, reason: "" }
    }

    const recentTokens = this.usageHistory.slice(-20).map((r) => r.totalTokens)
    const mean = recentTokens.reduce((a, b) => a + b, 0) / recentTokens.length
    const variance = recentTokens.reduce((sum, t) => sum + Math.pow(t - mean, 2), 0) / recentTokens.length
    const stdDev = Math.sqrt(variance)

    const threshold = mean + stdDev * this.config.anomalyStdDevMultiplier

    if (currentTokens > threshold && stdDev > 0) {
      return {
        isAnomaly: true,
        reason: `Token 数 (${currentTokens}) 超过统计阈值 (${Math.round(threshold)})`,
      }
    }

    const recentWindow = this.usageHistory.slice(-5)
    const isIncreasing = recentWindow.every((r, i) => {
      if (i === 0) return true
      return r.totalTokens >= recentWindow[i - 1].totalTokens * 1.2
    })

    if (isIncreasing && recentWindow.length >= 5) {
      return {
        isAnomaly: true,
        reason: "Token 消耗持续快速增长",
      }
    }

    return { isAnomaly: false, reason: "" }
  }

  getStats(sessionId?: string): {
    totalTokens: number
    requestCount: number
    avgTokensPerRequest: number
    maxTokens: number
    recentTrend: "stable" | "increasing" | "decreasing"
  } {
    this.cleanupOldRecords()

    const records = sessionId
      ? this.usageHistory.filter((r) => r.sessionId === sessionId)
      : this.usageHistory

    if (records.length === 0) {
      return {
        totalTokens: 0,
        requestCount: 0,
        avgTokensPerRequest: 0,
        maxTokens: 0,
        recentTrend: "stable",
      }
    }

    const totalTokens = records.reduce((sum, r) => sum + r.totalTokens, 0)
    const maxTokens = Math.max(...records.map((r) => r.totalTokens))
    const avgTokensPerRequest = totalTokens / records.length

    let recentTrend: "stable" | "increasing" | "decreasing" = "stable"
    if (records.length >= 5) {
      const firstHalf = records.slice(0, Math.floor(records.length / 2))
      const secondHalf = records.slice(Math.floor(records.length / 2))

      const firstAvg = firstHalf.reduce((s, r) => s + r.totalTokens, 0) / firstHalf.length
      const secondAvg = secondHalf.reduce((s, r) => s + r.totalTokens, 0) / secondHalf.length

      if (secondAvg > firstAvg * 1.2) recentTrend = "increasing"
      else if (secondAvg < firstAvg * 0.8) recentTrend = "decreasing"
    }

    return {
      totalTokens,
      requestCount: records.length,
      avgTokensPerRequest: Math.round(avgTokensPerRequest),
      maxTokens,
      recentTrend,
    }
  }

  private cleanupOldRecords(): void {
    const cutoff = Date.now() - this.config.windowMs
    this.usageHistory = this.usageHistory.filter((r) => r.timestamp > cutoff)
  }

  resetSession(sessionId: string): void {
    this.sessionTotals.delete(sessionId)
    this.usageHistory = this.usageHistory.filter((r) => r.sessionId !== sessionId)
  }

  reset(): void {
    this.usageHistory = []
    this.sessionTotals.clear()
  }
}

let globalMonitor: TokenMonitor | null = null

export function getGlobalTokenMonitor(config?: TokenMonitorConfig): TokenMonitor {
  if (!globalMonitor) {
    globalMonitor = new TokenMonitor(config)
  }
  return globalMonitor
}

export function resetGlobalTokenMonitor(): void {
  globalMonitor = null
}

export function formatTokenReport(stats: ReturnType<TokenMonitor["getStats"]>): string {
  const trendEmoji = {
    stable: "➡️",
    increasing: "📈",
    decreasing: "📉",
  }

  return [
    `📊 Token 使用统计`,
    `━━━━━━━━━━━━━━━`,
    `总消耗: ${stats.totalTokens.toLocaleString()} tokens`,
    `请求数: ${stats.requestCount}`,
    `平均每次: ${stats.avgTokensPerRequest.toLocaleString()} tokens`,
    `最大单次: ${stats.maxTokens.toLocaleString()} tokens`,
    `趋势: ${trendEmoji[stats.recentTrend]} ${stats.recentTrend}`,
  ].join("\n")
}
