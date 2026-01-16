import * as fs from "node:fs"
import * as path from "node:path"
import { Hook, HookContext, HookResult, createHookResult } from "../types"
import { MenkanConfig } from "../../menkan/core/types"

// Signal types that trigger lesson capture
export type LessonSignalType =
  | "loop_detected"        // loop-detector 触发（阻断事件）
  | "repeated_file_edit"   // 同文件多次修改（edit 同 path 3+ 次）
  | "abort_then_manual"    // 用户中断后手动改
  | "repeated_test_fail"   // 测试反复失败（同 test 失败 2+ 次）

export interface PendingLesson {
  timestamp: number
  signal_type: LessonSignalType
  context: string
  file_path?: string
  error_message?: string
  session_id?: string
  tool_name?: string
  details?: Record<string, unknown>
}

// Session state for tracking patterns
interface LessonCaptureState {
  fileEditCounts: Map<string, number>      // path -> edit count
  testFailCounts: Map<string, number>       // test identifier -> fail count
  lastAbortTimestamp?: number               // timestamp of last abort
  abortedFiles: Set<string>                 // files that were being edited at abort
}

const sessionStates = new Map<string, LessonCaptureState>()

// Thresholds
const REPEATED_EDIT_THRESHOLD = 3
const REPEATED_TEST_FAIL_THRESHOLD = 2
const ABORT_WINDOW_MS = 5 * 60 * 1000  // 5 minutes after abort

// Tools that indicate file editing
const EDIT_TOOLS = ["edit_file", "edit_files", "write_file", "create_file", "patch_file"]
const TEST_TOOLS = ["run_command", "run_shell_command", "execute_command"]
const TEST_PATTERNS = [/test/i, /spec/i, /jest/i, /vitest/i, /pytest/i, /mocha/i]

function getOrCreateState(sessionId: string): LessonCaptureState {
  let state = sessionStates.get(sessionId)
  if (!state) {
    state = {
      fileEditCounts: new Map(),
      testFailCounts: new Map(),
      abortedFiles: new Set(),
    }
    sessionStates.set(sessionId, state)
  }
  return state
}

function getMenkanDir(projectPath: string): string {
  return path.join(projectPath, ".menkan")
}

function getLessonsFilePath(projectPath: string): string {
  return path.join(getMenkanDir(projectPath), "pending-lessons.jsonl")
}

function ensureMenkanDir(projectPath: string): void {
  const menkanDir = getMenkanDir(projectPath)
  if (!fs.existsSync(menkanDir)) {
    fs.mkdirSync(menkanDir, { recursive: true })
  }
}

export function appendLesson(projectPath: string, lesson: PendingLesson): void {
  ensureMenkanDir(projectPath)
  const filePath = getLessonsFilePath(projectPath)
  const line = JSON.stringify(lesson) + "\n"
  fs.appendFileSync(filePath, line, "utf-8")
}

export function readPendingLessons(projectPath: string): PendingLesson[] {
  const filePath = getLessonsFilePath(projectPath)
  if (!fs.existsSync(filePath)) {
    return []
  }
  const content = fs.readFileSync(filePath, "utf-8")
  return content
    .split("\n")
    .filter(line => line.trim())
    .map(line => JSON.parse(line) as PendingLesson)
}

export function clearPendingLessons(projectPath: string): void {
  const filePath = getLessonsFilePath(projectPath)
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath)
  }
}

// Extract all file paths from tool args (for batch edits)
function extractAllFilePaths(toolArgs: Record<string, unknown>): string[] {
  const paths: string[] = []
  
  // Single file path
  const pathKeys = ["path", "file_path", "filepath", "file", "filename"]
  for (const key of pathKeys) {
    if (typeof toolArgs[key] === "string") {
      paths.push(toolArgs[key] as string)
    }
  }
  
  // Multiple files in diffs array
  if (Array.isArray(toolArgs.diffs)) {
    for (const diff of toolArgs.diffs) {
      const d = diff as Record<string, unknown>
      if (typeof d?.file_path === "string") {
        paths.push(d.file_path)
      }
    }
  }
  
  // Files array
  if (Array.isArray(toolArgs.files)) {
    for (const file of toolArgs.files) {
      if (typeof file === "string") {
        paths.push(file)
      } else if (typeof (file as Record<string, unknown>)?.path === "string") {
        paths.push((file as Record<string, unknown>).path as string)
      }
    }
  }
  
  return [...new Set(paths)]
}

// Check if command is a test command
function isTestCommand(command: string): boolean {
  return TEST_PATTERNS.some(pattern => pattern.test(command))
}

// Generate a test identifier from command
function getTestIdentifier(command: string): string {
  // Normalize the command to identify same test
  return command
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

// Detect loop-detector triggered lesson
function detectLoopTriggered(ctx: HookContext): PendingLesson | null {
  const data = ctx.toolResult as Record<string, unknown> | undefined
  
  // Check if this result indicates loop detection blocked
  if (data?.loopDetection && (data as Record<string, unknown>).action === "loop_detected") {
    const loopData = data.loopDetection as Record<string, unknown>
    return {
      timestamp: Date.now(),
      signal_type: "loop_detected",
      context: `Loop detected: ${loopData.type || "unknown"}`,
      tool_name: ctx.toolName,
      session_id: ctx.workItemId,
      error_message: loopData.suggestion as string,
      details: {
        loop_type: loopData.type,
        count: loopData.count,
        pattern: loopData.pattern,
      },
    }
  }
  
  return null
}

// Detect repeated file edits
function detectRepeatedFileEdit(
  ctx: HookContext,
  state: LessonCaptureState
): PendingLesson | null {
  const toolName = ctx.toolName || ""
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>
  
  if (!EDIT_TOOLS.includes(toolName)) {
    return null
  }
  
  const filePaths = extractAllFilePaths(toolArgs)
  
  for (const filePath of filePaths) {
    const count = (state.fileEditCounts.get(filePath) || 0) + 1
    state.fileEditCounts.set(filePath, count)
    
    if (count === REPEATED_EDIT_THRESHOLD) {
      return {
        timestamp: Date.now(),
        signal_type: "repeated_file_edit",
        context: `File edited ${count} times: possible instability`,
        file_path: filePath,
        tool_name: toolName,
        session_id: ctx.workItemId,
        details: {
          edit_count: count,
        },
      }
    }
  }
  
  return null
}

// Detect abort then manual edit pattern
function detectAbortThenManual(
  ctx: HookContext,
  state: LessonCaptureState
): PendingLesson | null {
  const toolName = ctx.toolName || ""
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>
  
  // Check if this is an edit shortly after an abort
  if (!EDIT_TOOLS.includes(toolName)) {
    return null
  }
  
  if (!state.lastAbortTimestamp) {
    return null
  }
  
  const timeSinceAbort = Date.now() - state.lastAbortTimestamp
  if (timeSinceAbort > ABORT_WINDOW_MS) {
    // Too long since abort, clear the state
    state.lastAbortTimestamp = undefined
    state.abortedFiles.clear()
    return null
  }
  
  const filePaths = extractAllFilePaths(toolArgs)
  
  // Check if any file was being edited at abort time
  for (const filePath of filePaths) {
    if (state.abortedFiles.has(filePath)) {
      // User manually edited a file that was involved in abort
      state.abortedFiles.delete(filePath)
      return {
        timestamp: Date.now(),
        signal_type: "abort_then_manual",
        context: "Manual edit after abort - likely LLM couldn't complete task",
        file_path: filePath,
        tool_name: toolName,
        session_id: ctx.workItemId,
        details: {
          time_since_abort_ms: timeSinceAbort,
        },
      }
    }
  }
  
  return null
}

// Detect repeated test failures
function detectRepeatedTestFail(
  ctx: HookContext,
  state: LessonCaptureState
): PendingLesson | null {
  const toolName = ctx.toolName || ""
  const toolArgs = (ctx.toolArgs || {}) as Record<string, unknown>
  const toolResult = ctx.toolResult as Record<string, unknown> | undefined
  
  if (!TEST_TOOLS.includes(toolName)) {
    return null
  }
  
  const command = String(toolArgs.command || toolArgs.cmd || "")
  if (!isTestCommand(command)) {
    return null
  }
  
  // Check if test failed
  const exitCode = toolResult?.exitCode ?? toolResult?.exit_code
  const hasError = toolResult?.error || (typeof exitCode === "number" && exitCode !== 0)
  
  if (!hasError) {
    // Test passed, reset count
    const testId = getTestIdentifier(command)
    state.testFailCounts.delete(testId)
    return null
  }
  
  const testId = getTestIdentifier(command)
  const count = (state.testFailCounts.get(testId) || 0) + 1
  state.testFailCounts.set(testId, count)
  
  if (count === REPEATED_TEST_FAIL_THRESHOLD) {
    const errorMsg = String(
      toolResult?.error || toolResult?.stderr || toolResult?.message || "Test failed"
    )
    return {
      timestamp: Date.now(),
      signal_type: "repeated_test_fail",
      context: `Test failed ${count} times consecutively`,
      tool_name: toolName,
      session_id: ctx.workItemId,
      error_message: errorMsg.slice(0, 500),
      details: {
        fail_count: count,
        command,
        exit_code: exitCode,
      },
    }
  }
  
  return null
}

// Record abort event (called externally or via notification)
export function recordAbort(sessionId: string, filePaths: string[]): void {
  const state = getOrCreateState(sessionId)
  state.lastAbortTimestamp = Date.now()
  state.abortedFiles = new Set(filePaths)
}

// Reset state for session
export function resetLessonState(sessionId: string): void {
  sessionStates.delete(sessionId)
}

// Get current state (for testing)
export function getLessonState(sessionId: string): LessonCaptureState | undefined {
  return sessionStates.get(sessionId)
}

async function handlePostToolUse(ctx: HookContext): Promise<HookResult> {
  const sessionId = ctx.workItemId || "default"
  const state = getOrCreateState(sessionId)
  const lessons: PendingLesson[] = []
  
  // Check all detection signals
  const loopLesson = detectLoopTriggered(ctx)
  if (loopLesson) {
    lessons.push(loopLesson)
  }
  
  const editLesson = detectRepeatedFileEdit(ctx, state)
  if (editLesson) {
    lessons.push(editLesson)
  }
  
  const abortLesson = detectAbortThenManual(ctx, state)
  if (abortLesson) {
    lessons.push(abortLesson)
  }
  
  const testLesson = detectRepeatedTestFail(ctx, state)
  if (testLesson) {
    lessons.push(testLesson)
  }
  
  // Append all detected lessons
  for (const lesson of lessons) {
    appendLesson(ctx.projectPath, lesson)
  }
  
  // Return result with captured lessons info
  if (lessons.length > 0) {
    return createHookResult({
      async: true,  // Async because we're writing to file, not blocking
      data: {
        lessons_captured: lessons.length,
        signal_types: lessons.map(l => l.signal_type),
      },
    })
  }
  
  return createHookResult()
}

export const menkanLessonCapture: Hook = {
  name: "menkan-lesson-capture",
  triggers: ["post-tool-use"],
  priority: 50,  // Lower priority than loop-detector (110) to process after it
  
  enabled: (config: MenkanConfig) => {
    // Enable when menkan is enabled - can add specific config flag later
    return config.enabled
  },
  
  execute: async (ctx: HookContext): Promise<HookResult> => {
    if (ctx.trigger === "post-tool-use") {
      return handlePostToolUse(ctx)
    }
    return createHookResult()
  },
}

export default menkanLessonCapture
