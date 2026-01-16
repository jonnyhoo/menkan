import { Hook, HookContext, HookResult, createHookResult, formatBlockMessage } from "../types"
import { State, MenkanConfig } from "../../menkan/core/types"
import { isStateBefore, createWorkItem } from "../../menkan/core/state-machine"
import { createStorageContext, saveWorkItem, loadWorkItem } from "../../menkan/core/storage"
import { detectProfileFromPrompt } from "../../menkan/core/profile-detector"

const WRITE_TOOLS = new Set([
  "write_file",
  "edit_file",
  "create_file",
  "patch_file",
  "str_replace_editor",
])

const ULW_PATTERNS = [
  /^ulw\s+/i,
  /^我想要/,
  /^请帮我/,
  /^实现/,
  /^创建.*功能/,
  /^开发/,
]

function extractWorkItemId(prompt: string): string {
  const match = prompt.match(/(?:feature|feat|task|issue)[-_]?(\w+)/i)
  if (match) {
    return `feature-${match[1]}`
  }
  return `workitem-${Date.now().toString(36)}`
}

function isUlwPrompt(prompt: string): boolean {
  return ULW_PATTERNS.some(pattern => pattern.test(prompt))
}

async function handlePreToolUse(ctx: HookContext): Promise<HookResult> {
  if (!ctx.toolName || !WRITE_TOOLS.has(ctx.toolName)) {
    return createHookResult()
  }

  if (!ctx.workItem) {
    return createHookResult()
  }

  const requiredState: State = "TASKS_READY"
  
  if (ctx.config.mode === "quality-only") {
    return createHookResult()
  }

  if (isStateBefore(ctx.workItem.state, requiredState)) {
    const reason = getBlockReason(ctx.workItem.state, ctx.config)
    return createHookResult({
      blocked: true,
      message: formatBlockMessage(ctx.workItem.state, requiredState, reason),
    })
  }

  return createHookResult()
}

function getBlockReason(currentState: State, config: MenkanConfig): string {
  const enforce = {
    low: { prd: false, design: false, tasks: false },
    medium: { prd: true, design: true, tasks: false },
    high: { prd: true, design: true, tasks: true },
  }[config.strictness]

  switch (currentState) {
    case "INIT":
      return enforce.prd ? "还没有完成 PRD" : "还没有完成准备工作"
    case "PRD_READY":
      return enforce.design ? "还没有完成技术设计" : "还没有完成设计阶段"
    case "DESIGN_READY":
      return enforce.tasks ? "还没有完成任务分解" : "还没有完成任务规划"
    default:
      return "状态不满足要求"
  }
}

async function handleUserPromptSubmit(ctx: HookContext): Promise<HookResult> {
  if (!ctx.userPrompt || !ctx.config.auto_create_workitem) {
    return createHookResult()
  }

  if (!isUlwPrompt(ctx.userPrompt)) {
    return createHookResult()
  }

  const storage = createStorageContext(ctx.config, ctx.projectPath)
  const workItemId = extractWorkItemId(ctx.userPrompt)
  
  const existing = loadWorkItem(storage.storagePath, workItemId)
  if (existing) {
    return createHookResult({
      data: { workItemId, action: "found_existing" },
    })
  }

  const detection = detectProfileFromPrompt(ctx.userPrompt, ctx.projectPath)
  const workItem = createWorkItem(workItemId, detection.profile, ctx.config.strictness)
  saveWorkItem(storage.storagePath, workItem)

  return createHookResult({
    message: `📦 已创建 WorkItem: ${workItemId} (profile: ${detection.profile}, ${detection.reason})`,
    data: { 
      workItemId, 
      profile: detection.profile, 
      confidence: detection.confidence,
      reason: detection.reason,
      action: "created",
    },
  })
}

export const menkanStateEnforcer: Hook = {
  name: "menkan-state-enforcer",
  triggers: ["pre-tool-use", "user-prompt-submit"],
  priority: 100,
  
  enabled: (config: MenkanConfig) => {
    return config.enabled && config.mode !== "loop-detect-only"
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    switch (ctx.trigger) {
      case "pre-tool-use":
        return handlePreToolUse(ctx)
      case "user-prompt-submit":
        return handleUserPromptSubmit(ctx)
      default:
        return createHookResult()
    }
  },
}

export default menkanStateEnforcer
