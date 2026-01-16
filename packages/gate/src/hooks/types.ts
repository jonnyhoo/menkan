import { z } from "zod"
import { State, WorkItem, MenkanConfig } from "../menkan/core/types"

export const HookTriggerSchema = z.enum([
  "pre-tool-use",
  "post-tool-use",
  "user-prompt-submit",
  "session-start",
  "session-end",
])

export type HookTrigger = z.infer<typeof HookTriggerSchema>

export const HookResultSchema = z.object({
  blocked: z.boolean().default(false),
  message: z.string().optional(),
  async: z.boolean().default(false),
  data: z.record(z.string(), z.unknown()).optional(),
})

export type HookResult = z.infer<typeof HookResultSchema>

export interface HookContext {
  config: MenkanConfig
  projectPath: string
  workItemId?: string
  workItem?: WorkItem
  trigger: HookTrigger
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolResult?: unknown
  userPrompt?: string
}

export interface Hook {
  name: string
  triggers: HookTrigger[]
  priority: number
  enabled: (config: MenkanConfig) => boolean
  execute: (ctx: HookContext) => Promise<HookResult>
}

export function createHookResult(partial?: Partial<HookResult>): HookResult {
  return {
    blocked: false,
    async: false,
    ...partial,
  }
}

export function formatBlockMessage(
  currentState: State,
  requiredState: State,
  reason?: string,
): string {
  const lines = [
    "⛔ 门禁阻断",
    `当前状态: ${currentState}`,
    `需要状态: ${requiredState}`,
  ]

  if (reason) {
    lines.push(`原因: ${reason}`)
  }

  lines.push("", "一键命令:")
  lines.push(`  - 查看状态: /gate status`)
  lines.push(`  - 强制跳过: /gate override "原因..."`)

  return lines.join("\n")
}
