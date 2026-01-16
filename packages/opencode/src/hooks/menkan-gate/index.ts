/**
 * Menkan Gate Hook Adapter for oh-my-opencode
 *
 * This adapter bridges menkan-gate hooks into the oh-my-opencode plugin system.
 * It provides quality gates, state machine enforcement, and loop detection.
 */
import type { PluginInput } from "@opencode-ai/plugin"
import type { MenkanConfig } from "../../config/schema"
import { log } from "../../shared"
import type { ContextCollector } from "../../features/context-injector"
import { getMenkanGlobalRules, getMenkanSubagentReminder } from "./menkan-rules"

// Types from menkan-gate (inline to avoid import issues)
export type MenkanHookTrigger =
  | "pre-tool-use"
  | "post-tool-use"
  | "user-prompt-submit"
  | "session-start"
  | "session-end"

export interface MenkanHookResult {
  blocked: boolean
  message?: string
  async?: boolean
  data?: Record<string, unknown>
}

export interface MenkanHookContext {
  config: Record<string, unknown>
  projectPath: string
  workItemId?: string
  trigger: MenkanHookTrigger
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolResult?: unknown
  userPrompt?: string
}

export interface MenkanHook {
  name: string
  triggers: MenkanHookTrigger[]
  priority: number
  enabled: (config: Record<string, unknown>) => boolean
  execute: (ctx: MenkanHookContext) => Promise<MenkanHookResult>
}

export type MenkanState =
  | "INIT"
  | "PRD_READY"
  | "DESIGN_READY"
  | "TASKS_READY"
  | "CODE_READY"
  | "REVIEW_PASSED"
  | "MERGED"

// Dynamic import menkan-gate to avoid bundling issues
interface MenkanGateModule {
  hooks: {
    getEnabledHooks: (config: unknown) => MenkanHook[]
  }
  core: unknown
}

async function importMenkanGate(): Promise<MenkanGateModule | null> {
  try {
    // Try importing the built menkan-gate from node_modules
    const menkanHooks = await import("@menkan/gate")
    return {
      hooks: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        getEnabledHooks: (menkanHooks.getEnabledHooks as any) || (() => []),
      },
      core: menkanHooks,
    }
  } catch (err) {
    log("[menkan-gate] Failed to import menkan-gate", { error: String(err) })
    return null
  }
}

interface MenkanGateState {
  initialized: boolean
  currentWorkItemId?: string
  loopCount: number
  lastToolCall?: { tool: string; timestamp: number }
}

const sessionState = new Map<string, MenkanGateState>()

function getSessionState(sessionId: string): MenkanGateState {
  if (!sessionState.has(sessionId)) {
    sessionState.set(sessionId, {
      initialized: false,
      loopCount: 0,
    })
  }
  return sessionState.get(sessionId)!
}

/**
 * Convert oh-my-opencode MenkanConfig to menkan-gate MenkanConfig
 */
function convertConfig(config?: MenkanConfig): Record<string, unknown> {
  if (!config) {
    return {
      enabled: false,
      mode: "quality-only",
      strictness: "medium",
      quality_threshold: 0.7,
    }
  }

  return {
    enabled: config.enabled ?? true,
    mode: config.mode ?? "quality-only",
    strictness: config.strictness ?? "medium",
    quality_threshold: config.quality_threshold ?? 0.7,
    enforce_prd: config.enforce_prd,
    enforce_design: config.enforce_design,
    enforce_tasks: config.enforce_tasks,
    auto_create_workitem: config.auto_create_workitem ?? true,
    loop_detection: config.loop_detection ?? true,
    debate_on_conflict: config.debate_on_conflict ?? false,
    evidence_storage: config.evidence_storage ?? "user",
    repo_storage_path: config.repo_storage_path ?? "spec/.menkan/",
    cross_review: config.cross_review,
    ralph_integration: config.ralph_integration,
  }
}

export interface MenkanGateHookOptions {
  config?: MenkanConfig
  contextCollector?: ContextCollector
}

/**
 * Create Menkan Gate hooks for oh-my-opencode
 *
 * This integrates menkan-gate's quality gates and state machine into
 * the oh-my-opencode hook system.
 */
export function createMenkanGateHook(
  ctx: PluginInput,
  options: MenkanGateHookOptions = {}
) {
  const { config, contextCollector } = options
  const menkanConfig = convertConfig(config)

  if (!config?.enabled) {
    log("[menkan-gate] Menkan Gate is disabled")
    return {}
  }

  return {
    /**
     * Pre-tool-use hook: Check if the tool operation is allowed
     * based on current state and quality gates
     */
    "tool.execute.before": async (
      input: { tool: string; sessionID: string; callID: string },
      output: { args: Record<string, unknown> }
    ): Promise<void> => {
      const menkan = await importMenkanGate()
      if (!menkan) return

      const state = getSessionState(input.sessionID)

      // Check for potential loops
      if (config.loop_detection !== false) {
        const now = Date.now()
        if (
          state.lastToolCall?.tool === input.tool &&
          now - state.lastToolCall.timestamp < 2000
        ) {
          state.loopCount++
          if (state.loopCount >= 3) {
            log("[menkan-gate] Loop detected", {
              sessionID: input.sessionID,
              tool: input.tool,
              count: state.loopCount,
            })

            // Inject warning but don't block
            if (contextCollector) {
              contextCollector.register(input.sessionID, {
                id: "menkan-loop-warning",
                source: "menkan-gate" as const,
                content: `⚠️ 检测到重复工具调用: ${input.tool} 已连续调用 ${state.loopCount} 次。请检查是否陷入循环。`,
                priority: "high" as const,
              })
            }
          }
        } else {
          state.loopCount = 0
        }
        state.lastToolCall = { tool: input.tool, timestamp: now }
      }

      // Run menkan hooks
      const enabledHooks = menkan.hooks.getEnabledHooks(menkanConfig as any)
      for (const hook of enabledHooks) {
        if (!hook.triggers.includes("pre-tool-use")) continue

        try {
          const result = await hook.execute({
            config: menkanConfig as any,
            projectPath: ctx.directory,
            workItemId: state.currentWorkItemId,
            trigger: "pre-tool-use",
            toolName: input.tool,
            toolArgs: output.args,
          })

          if (result.blocked) {
            log("[menkan-gate] Tool blocked by hook", {
              sessionID: input.sessionID,
              tool: input.tool,
              hook: hook.name,
              message: result.message,
            })
            throw new Error(result.message || `Tool ${input.tool} blocked by ${hook.name}`)
          }

          if (result.message && contextCollector) {
            contextCollector.register(input.sessionID, {
              id: `menkan-${hook.name}`,
              source: "menkan-gate" as const,
              content: result.message,
              priority: "normal" as const,
            })
          }
        } catch (err) {
          if (err instanceof Error && err.message.includes("blocked")) {
            throw err
          }
          log("[menkan-gate] Hook error", { hook: hook.name, error: String(err) })
        }
      }
    },

    /**
     * Post-tool-use hook: Collect evidence and update state
     */
    "tool.execute.after": async (
      input: { tool: string; sessionID: string; callID: string },
      output: { title: string; output: string; metadata: unknown }
    ): Promise<void> => {
      const menkan = await importMenkanGate()
      if (!menkan) return

      const state = getSessionState(input.sessionID)

      const enabledHooks = menkan.hooks.getEnabledHooks(menkanConfig as any)
      for (const hook of enabledHooks) {
        if (!hook.triggers.includes("post-tool-use")) continue

        try {
          const result = await hook.execute({
            config: menkanConfig as any,
            projectPath: ctx.directory,
            workItemId: state.currentWorkItemId,
            trigger: "post-tool-use",
            toolName: input.tool,
            toolResult: output.metadata || output.output,
          })

          if (result.message) {
            output.output = `${output.output}\n\n${result.message}`
          }

          // Update workitem ID if returned
          if (result.data?.workItemId) {
            state.currentWorkItemId = result.data.workItemId as string
          }
        } catch (err) {
          log("[menkan-gate] Post-hook error", { hook: hook.name, error: String(err) })
        }
      }
    },

    /**
     * User prompt hook: Check state requirements and inject context
     */
    "chat.message": async (
      input: {
        sessionID: string
        agent?: string
        model?: { providerID: string; modelID: string }
        messageID?: string
      },
      output: {
        message: Record<string, unknown>
        parts: Array<{ type: string; text?: string; [key: string]: unknown }>
      }
    ): Promise<void> => {
      const menkan = await importMenkanGate()
      if (!menkan) return

      const state = getSessionState(input.sessionID)

      const textParts = output.parts.filter((p) => p.type === "text" && p.text)
      const prompt = textParts.map((p) => p.text ?? "").join("\n")

      const enabledHooks = menkan.hooks.getEnabledHooks(menkanConfig as any)
      for (const hook of enabledHooks) {
        if (!hook.triggers.includes("user-prompt-submit")) continue

        try {
          const result = await hook.execute({
            config: menkanConfig as any,
            projectPath: ctx.directory,
            workItemId: state.currentWorkItemId,
            trigger: "user-prompt-submit",
            userPrompt: prompt,
          })

          if (result.blocked) {
            throw new Error(result.message || "Prompt blocked by menkan-gate")
          }

          if (result.message && contextCollector) {
            contextCollector.register(input.sessionID, {
              id: `menkan-${hook.name}-prompt`,
              source: "menkan-gate" as const,
              content: result.message,
              priority: "high" as const,
            })
          }
        } catch (err) {
          if (err instanceof Error && err.message.includes("blocked")) {
            throw err
          }
          log("[menkan-gate] Prompt hook error", { hook: hook.name, error: String(err) })
        }
      }
    },

    /**
     * Session idle event: Run session-end hooks
     */
    event: async (input: { event: { type: string; properties?: unknown } }) => {
      const { event } = input

      if (event.type === "session.idle") {
        const props = event.properties as Record<string, unknown> | undefined
        const sessionID = props?.sessionID as string | undefined
        if (!sessionID) return

        const menkan = await importMenkanGate()
        if (!menkan) return

        const state = getSessionState(sessionID)

        const enabledHooks = menkan.hooks.getEnabledHooks(menkanConfig as any)
        for (const hook of enabledHooks) {
          if (!hook.triggers.includes("session-end")) continue

          try {
            await hook.execute({
              config: menkanConfig as any,
              projectPath: ctx.directory,
              workItemId: state.currentWorkItemId,
              trigger: "session-end",
            })
          } catch (err) {
            log("[menkan-gate] Session-end hook error", { hook: hook.name, error: String(err) })
          }
        }
      }

      if (event.type === "session.deleted") {
        const props = event.properties as Record<string, unknown> | undefined
        const sessionInfo = props?.info as { id?: string } | undefined
        if (sessionInfo?.id) {
          sessionState.delete(sessionInfo.id)
        }
      }
    },
  }
}

/**
 * Get current menkan-gate state for a session
 */
export function getMenkanSessionState(sessionId: string): MenkanGateState | undefined {
  return sessionState.get(sessionId)
}

/**
 * Clear menkan-gate state for a session
 */
export function clearMenkanSessionState(sessionId: string): void {
  sessionState.delete(sessionId)
}

// Re-export rules functions for use in other modules
export { getMenkanGlobalRules, getMenkanSubagentReminder }
