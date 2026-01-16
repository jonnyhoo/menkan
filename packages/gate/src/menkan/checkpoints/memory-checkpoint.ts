import { CheckpointData, CheckpointMeta } from "./types"

export interface CheckpointConfig {
  checkpointInterval?: number
  maxCheckpoints?: number
  storagePath?: string
}

export class MemoryCheckpointManager {
  private config: Required<CheckpointConfig>
  private checkpoints: Map<string, CheckpointData[]> = new Map()

  constructor(config: CheckpointConfig = {}) {
    this.config = {
      checkpointInterval: config.checkpointInterval ?? 10,
      maxCheckpoints: config.maxCheckpoints ?? 5,
      storagePath: config.storagePath ?? "",
    }
  }

  shouldCheckpoint(messageCount: number): boolean {
    return messageCount > 0 && messageCount % this.config.checkpointInterval === 0
  }

  saveCheckpoint(sessionId: string, data: Omit<CheckpointData, "sessionId" | "timestamp">): CheckpointMeta {
    const checkpoint: CheckpointData = {
      ...data,
      sessionId,
      timestamp: new Date().toISOString(),
    }

    let sessionCheckpoints = this.checkpoints.get(sessionId)
    if (!sessionCheckpoints) {
      sessionCheckpoints = []
      this.checkpoints.set(sessionId, sessionCheckpoints)
    }

    sessionCheckpoints.push(checkpoint)

    if (sessionCheckpoints.length > this.config.maxCheckpoints) {
      sessionCheckpoints.shift()
    }

    return {
      id: `${sessionId}-${checkpoint.messageCount}`,
      sessionId,
      createdAt: checkpoint.timestamp,
      messageCount: checkpoint.messageCount,
      size: JSON.stringify(checkpoint).length,
    }
  }

  getLatestCheckpoint(sessionId: string): CheckpointData | null {
    const sessionCheckpoints = this.checkpoints.get(sessionId)
    if (!sessionCheckpoints || sessionCheckpoints.length === 0) {
      return null
    }
    return sessionCheckpoints[sessionCheckpoints.length - 1]
  }

  restoreCheckpoint(sessionId: string, messageCount?: number): CheckpointData | null {
    const sessionCheckpoints = this.checkpoints.get(sessionId)
    if (!sessionCheckpoints || sessionCheckpoints.length === 0) {
      return null
    }

    if (messageCount !== undefined) {
      const exactMatch = sessionCheckpoints.find((c) => c.messageCount === messageCount)
      if (exactMatch) return exactMatch

      const closestBefore = sessionCheckpoints
        .filter((c) => c.messageCount <= messageCount)
        .sort((a, b) => b.messageCount - a.messageCount)[0]
      return closestBefore || null
    }

    return sessionCheckpoints[sessionCheckpoints.length - 1]
  }

  listCheckpoints(sessionId: string): CheckpointMeta[] {
    const sessionCheckpoints = this.checkpoints.get(sessionId)
    if (!sessionCheckpoints) return []

    return sessionCheckpoints.map((c) => ({
      id: `${sessionId}-${c.messageCount}`,
      sessionId,
      createdAt: c.timestamp,
      messageCount: c.messageCount,
      size: JSON.stringify(c).length,
    }))
  }

  clearSession(sessionId: string): void {
    this.checkpoints.delete(sessionId)
  }

  clearAll(): void {
    this.checkpoints.clear()
  }
}

const AMNESIA_PATTERNS = [
  /^(你好|您好|Hello|Hi)[！!,，]?\s*(我是|I'm|I am)/i,
  /^(欢迎|Welcome)\s*(使用|to)/i,
  /^(有什么|How can I|What can I)\s*(可以帮|help)/i,
  /^(请问|May I ask)\s*(有什么|what)/i,
  /^(作为|As)\s*(一个|an?)\s*(AI|助手|assistant)/i,
]

export function detectAmnesia(output: string): boolean {
  const firstLines = output.split("\n").slice(0, 3).join("\n")
  return AMNESIA_PATTERNS.some((p) => p.test(firstLines))
}

export interface AmnesiaCheckResult {
  detected: boolean
  shouldRestore: boolean
  message: string
  matchedPattern?: string
}

export function checkForAmnesia(
  output: string,
  sessionId: string,
  manager: MemoryCheckpointManager,
): AmnesiaCheckResult {
  const detected = detectAmnesia(output)

  if (!detected) {
    return {
      detected: false,
      shouldRestore: false,
      message: "",
    }
  }

  const latestCheckpoint = manager.getLatestCheckpoint(sessionId)
  const shouldRestore = latestCheckpoint !== null

  let matchedPattern: string | undefined
  for (const p of AMNESIA_PATTERNS) {
    const match = output.match(p)
    if (match) {
      matchedPattern = match[0]
      break
    }
  }

  return {
    detected: true,
    shouldRestore,
    message: shouldRestore
      ? `检测到上下文丢失（"${matchedPattern}"），可从检查点恢复 (消息 #${latestCheckpoint!.messageCount})`
      : `检测到上下文丢失（"${matchedPattern}"），但无可用检查点`,
    matchedPattern,
  }
}

let globalManager: MemoryCheckpointManager | null = null

export function getGlobalCheckpointManager(config?: CheckpointConfig): MemoryCheckpointManager {
  if (!globalManager) {
    globalManager = new MemoryCheckpointManager(config)
  }
  return globalManager
}

export function resetGlobalCheckpointManager(): void {
  globalManager = null
}
