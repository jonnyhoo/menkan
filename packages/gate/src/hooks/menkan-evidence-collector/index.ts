import { v4 as uuidv4 } from "uuid"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig, Evidence } from "../../menkan/core/types"
import { createStorageContext, saveWorkItem, getCurrentCommit, computeFileHash, saveEvidenceLog } from "../../menkan/core/storage"
import { addEvidence } from "../../menkan/core/state-machine"

const FILE_WRITE_TOOLS = new Set([
  "write_file",
  "edit_file",
  "create_file",
  "patch_file",
  "str_replace_editor",
])

const COMMAND_TOOLS = new Set([
  "run_command",
  "execute_command",
  "bash",
  "shell",
  "terminal",
])

const TEST_COMMANDS = [
  /\bbun\s+test\b/,
  /\bnpm\s+(?:run\s+)?test\b/,
  /\byarn\s+test\b/,
  /\bpnpm\s+(?:run\s+)?test\b/,
  /\bpytest\b/,
  /\bgo\s+test\b/,
  /\bcargo\s+test\b/,
  /\bjest\b/,
  /\bvitest\b/,
  /\bmocha\b/,
]

const BUILD_COMMANDS = [
  /\bbun\s+(?:run\s+)?build\b/,
  /\bnpm\s+(?:run\s+)?build\b/,
  /\byarn\s+build\b/,
  /\bpnpm\s+(?:run\s+)?build\b/,
  /\btsc\b/,
  /\bgo\s+build\b/,
  /\bcargo\s+build\b/,
  /\bvite\s+build\b/,
]

const LINT_COMMANDS = [
  /\beslint\b/,
  /\bbiome\b/,
  /\bprettier\b/,
  /\bruff\b/,
  /\bgolangci-lint\b/,
  /\bclippy\b/,
  /\bbun\s+(?:run\s+)?lint\b/,
  /\bnpm\s+(?:run\s+)?lint\b/,
]

const TYPECHECK_COMMANDS = [
  /\btsc\s+--noEmit\b/,
  /\btsc\b.*--noEmit/,
  /\bbun\s+(?:run\s+)?typecheck\b/,
  /\bnpm\s+(?:run\s+)?typecheck\b/,
  /\bpyright\b/,
  /\bmypy\b/,
]

function detectCommandType(command: string): "tests" | "build" | "lint" | "typecheck" | null {
  for (const pattern of TYPECHECK_COMMANDS) {
    if (pattern.test(command)) return "typecheck"
  }
  for (const pattern of TEST_COMMANDS) {
    if (pattern.test(command)) return "tests"
  }
  for (const pattern of BUILD_COMMANDS) {
    if (pattern.test(command)) return "build"
  }
  for (const pattern of LINT_COMMANDS) {
    if (pattern.test(command)) return "lint"
  }
  return null
}

async function handlePostToolUse(ctx: HookContext): Promise<HookResult> {
  if (!ctx.toolName || !ctx.toolResult || !ctx.workItem || !ctx.workItemId) {
    return createHookResult()
  }

  const result = ctx.toolResult as Record<string, unknown>
  const storage = createStorageContext(ctx.config, ctx.projectPath)

  if (FILE_WRITE_TOOLS.has(ctx.toolName)) {
    return collectFileEvidence(ctx, result, storage)
  }

  if (COMMAND_TOOLS.has(ctx.toolName)) {
    return collectCommandEvidence(ctx, result, storage)
  }

  return createHookResult()
}

async function collectFileEvidence(
  ctx: HookContext,
  result: Record<string, unknown>,
  storage: ReturnType<typeof createStorageContext>,
): Promise<HookResult> {
  const filePath = (result.path || result.file_path || "") as string
  if (!filePath) {
    return createHookResult()
  }

  const commit = getCurrentCommit(ctx.projectPath)
  const hash = computeFileHash(filePath)

  const evidence: Evidence = {
    id: uuidv4(),
    type: "artifact",
    ref: filePath,
    produced_by: ctx.toolName!,
    timestamp: new Date().toISOString(),
    commit: commit ?? undefined,
    hash: hash ?? undefined,
    metadata: {
      toolArgs: ctx.toolArgs,
      fileSize: (result.size || result.bytes_written) as number | undefined,
    },
  }

  const updated = addEvidence(ctx.workItem!, evidence)
  saveWorkItem(storage.storagePath, updated)

  return createHookResult({
    async: true,
    data: {
      evidenceId: evidence.id,
      evidenceType: "artifact",
      ref: filePath,
      action: "evidence_collected",
    },
  })
}

async function collectCommandEvidence(
  ctx: HookContext,
  result: Record<string, unknown>,
  storage: ReturnType<typeof createStorageContext>,
): Promise<HookResult> {
  const command = (ctx.toolArgs?.command || ctx.toolArgs?.cmd || "") as string
  if (!command) {
    return createHookResult()
  }

  const checkType = detectCommandType(command)
  if (!checkType) {
    return createHookResult()
  }

  const exitCode = (result.exit_code ?? result.exitCode ?? result.code) as number | undefined
  const stdout = (result.stdout || result.output || "") as string
  const stderr = (result.stderr || "") as string
  const passed = exitCode === 0

  const evidenceId = uuidv4()
  const logsPath = saveEvidenceLog(
    storage.storagePath,
    ctx.workItemId!,
    evidenceId,
    `Command: ${command}\nExit code: ${exitCode}\n\nSTDOUT:\n${stdout}\n\nSTDERR:\n${stderr}`,
  )

  const commit = getCurrentCommit(ctx.projectPath)

  const evidence: Evidence = {
    id: evidenceId,
    type: "ci",
    ref: command,
    produced_by: ctx.toolName!,
    timestamp: new Date().toISOString(),
    commit: commit ?? undefined,
    metadata: {
      checkId: checkType,
      command: command.split(/\s+/),
      exitCode,
      passed,
      logsPath,
      durationMs: (result.duration_ms || result.durationMs) as number | undefined,
    },
  }

  const updated = addEvidence(ctx.workItem!, evidence)
  saveWorkItem(storage.storagePath, updated)

  const statusIcon = passed ? "✅" : "❌"
  const checkLabel = {
    tests: "测试",
    build: "构建",
    lint: "Lint",
    typecheck: "类型检查",
  }[checkType]

  return createHookResult({
    async: true,
    message: `${statusIcon} ${checkLabel} ${passed ? "通过" : "失败"} (已记录证据)`,
    data: {
      evidenceId: evidence.id,
      evidenceType: "ci",
      checkType,
      passed,
      action: "evidence_collected",
    },
  })
}

export const menkanEvidenceCollector: Hook = {
  name: "menkan-evidence-collector",
  triggers: ["post-tool-use"],
  priority: 80,

  enabled: (config: MenkanConfig) => {
    return config.enabled
  },

  execute: async (ctx: HookContext): Promise<HookResult> => {
    if (ctx.trigger === "post-tool-use") {
      return handlePostToolUse(ctx)
    }
    return createHookResult()
  },
}

export default menkanEvidenceCollector
