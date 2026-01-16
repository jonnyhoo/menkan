import { describe, it, expect, beforeEach, afterEach } from "vitest"
import * as fs from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import {
  menkanLessonCapture,
  resetLessonState,
  getLessonState,
  recordAbort,
  readPendingLessons,
  clearPendingLessons,
  appendLesson,
  type PendingLesson,
} from "./index"
import type { HookContext } from "../types"
import type { MenkanConfig } from "../../menkan/core/types"

const createMockConfig = (overrides?: Partial<MenkanConfig>): MenkanConfig => ({
  enabled: true,
  mode: "full",
  strictness: "medium",
  quality_threshold: 0.7,
  enforce_prd: true,
  enforce_design: true,
  enforce_tasks: false,
  auto_create_workitem: true,
  loop_detection: true,
  debate_on_conflict: false,
  evidence_storage: "user",
  repo_storage_path: "spec/.menkan/",
  ...overrides,
})

describe("menkan-lesson-capture", () => {
  const sessionId = "test-session"
  let testProjectPath: string

  beforeEach(() => {
    resetLessonState(sessionId)
    // Create temp directory for testing
    testProjectPath = fs.mkdtempSync(path.join(os.tmpdir(), "menkan-test-"))
  })

  afterEach(() => {
    resetLessonState(sessionId)
    // Clean up temp directory
    if (fs.existsSync(testProjectPath)) {
      fs.rmSync(testProjectPath, { recursive: true, force: true })
    }
  })

  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanLessonCapture.name).toBe("menkan-lesson-capture")
    })

    it("should trigger on post-tool-use", () => {
      expect(menkanLessonCapture.triggers).toContain("post-tool-use")
    })

    it("should have priority 50", () => {
      expect(menkanLessonCapture.priority).toBe(50)
    })
  })

  describe("enabled", () => {
    it("should be enabled when menkan is enabled", () => {
      const config = createMockConfig({ enabled: true })
      expect(menkanLessonCapture.enabled(config)).toBe(true)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ enabled: false })
      expect(menkanLessonCapture.enabled(config)).toBe(false)
    })
  })

  describe("JSONL file operations", () => {
    it("should create .menkan directory and write lessons", () => {
      const lesson: PendingLesson = {
        timestamp: Date.now(),
        signal_type: "loop_detected",
        context: "Test lesson",
      }

      appendLesson(testProjectPath, lesson)

      const menkanDir = path.join(testProjectPath, ".menkan")
      expect(fs.existsSync(menkanDir)).toBe(true)

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons).toHaveLength(1)
      expect(lessons[0].signal_type).toBe("loop_detected")
    })

    it("should append multiple lessons", () => {
      const lessons: PendingLesson[] = [
        { timestamp: 1, signal_type: "loop_detected", context: "L1" },
        { timestamp: 2, signal_type: "repeated_file_edit", context: "L2" },
        { timestamp: 3, signal_type: "repeated_test_fail", context: "L3" },
      ]

      for (const lesson of lessons) {
        appendLesson(testProjectPath, lesson)
      }

      const read = readPendingLessons(testProjectPath)
      expect(read).toHaveLength(3)
      expect(read.map(l => l.signal_type)).toEqual([
        "loop_detected",
        "repeated_file_edit",
        "repeated_test_fail",
      ])
    })

    it("should clear pending lessons", () => {
      appendLesson(testProjectPath, {
        timestamp: Date.now(),
        signal_type: "loop_detected",
        context: "Test",
      })

      clearPendingLessons(testProjectPath)

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons).toHaveLength(0)
    })

    it("should return empty array for non-existent file", () => {
      const lessons = readPendingLessons(testProjectPath)
      expect(lessons).toHaveLength(0)
    })
  })

  describe("loop_detected signal", () => {
    it("should capture lesson when loop is detected", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "write_file",
        toolArgs: { path: "/test/file.ts" },
        toolResult: {
          loopDetection: {
            type: "error_loop",
            count: 3,
            pattern: "Module not found",
            suggestion: "Try a different approach",
          },
          action: "loop_detected",
        },
        workItemId: sessionId,
      }

      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.lessons_captured).toBe(1)
      expect(result.data?.signal_types).toContain("loop_detected")

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons).toHaveLength(1)
      expect(lessons[0].signal_type).toBe("loop_detected")
      expect(lessons[0].details?.loop_type).toBe("error_loop")
    })

    it("should not capture when no loop detected", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "write_file",
        toolArgs: { path: "/test/file.ts" },
        toolResult: { success: true },
        workItemId: sessionId,
      }

      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.lessons_captured).toBeUndefined()
      const lessons = readPendingLessons(testProjectPath)
      expect(lessons).toHaveLength(0)
    })
  })

  describe("repeated_file_edit signal", () => {
    it("should detect file edited 3+ times", async () => {
      const filePath = "/test/unstable.ts"

      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "edit_file",
          toolArgs: { path: filePath, content: `version ${i}` },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        const result = await menkanLessonCapture.execute(ctx)

        if (i < 2) {
          expect(result.data?.signal_types?.includes("repeated_file_edit")).toBeFalsy()
        } else {
          expect(result.data?.signal_types).toContain("repeated_file_edit")
        }
      }

      const lessons = readPendingLessons(testProjectPath)
      const editLessons = lessons.filter(l => l.signal_type === "repeated_file_edit")
      expect(editLessons).toHaveLength(1)
      expect(editLessons[0].file_path).toBe(filePath)
    })

    it("should handle edit_files with diffs array", async () => {
      const filePath = "/test/batch.ts"

      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "edit_files",
          toolArgs: {
            diffs: [{ file_path: filePath, search: "old", replace: `new${i}` }],
          },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        await menkanLessonCapture.execute(ctx)
      }

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons.some(l => l.signal_type === "repeated_file_edit")).toBe(true)
    })

    it("should not trigger for different files", async () => {
      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "edit_file",
          toolArgs: { path: `/test/file${i}.ts`, content: "content" },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        await menkanLessonCapture.execute(ctx)
      }

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons.filter(l => l.signal_type === "repeated_file_edit")).toHaveLength(0)
    })
  })

  describe("abort_then_manual signal", () => {
    it("should detect manual edit after abort", async () => {
      const filePath = "/test/aborted.ts"

      // Record abort
      recordAbort(sessionId, [filePath])

      // Manual edit after abort
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "edit_file",
        toolArgs: { path: filePath, content: "fixed content" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.signal_types).toContain("abort_then_manual")

      const lessons = readPendingLessons(testProjectPath)
      const abortLessons = lessons.filter(l => l.signal_type === "abort_then_manual")
      expect(abortLessons).toHaveLength(1)
      expect(abortLessons[0].file_path).toBe(filePath)
    })

    it("should not trigger for unrelated file after abort", async () => {
      recordAbort(sessionId, ["/test/aborted.ts"])

      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "edit_file",
        toolArgs: { path: "/test/other.ts", content: "content" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.signal_types?.includes("abort_then_manual")).toBeFalsy()
    })

    it("should not trigger if too long after abort", async () => {
      const filePath = "/test/old-abort.ts"

      // Manually set old abort timestamp
      const state = getLessonState(sessionId) || (() => {
        recordAbort(sessionId, [filePath])
        return getLessonState(sessionId)!
      })()
      state.lastAbortTimestamp = Date.now() - 10 * 60 * 1000  // 10 minutes ago

      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "edit_file",
        toolArgs: { path: filePath, content: "content" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.signal_types?.includes("abort_then_manual")).toBeFalsy()
    })
  })

  describe("repeated_test_fail signal", () => {
    it("should detect same test failing 2+ times", async () => {
      const command = "npm test -- --filter=auth"

      for (let i = 0; i < 2; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "run_shell_command",
          toolArgs: { command },
          toolResult: { exitCode: 1, error: "Test failed: expect(true).toBe(false)" },
          workItemId: sessionId,
        }
        const result = await menkanLessonCapture.execute(ctx)

        if (i < 1) {
          expect(result.data?.signal_types?.includes("repeated_test_fail")).toBeFalsy()
        } else {
          expect(result.data?.signal_types).toContain("repeated_test_fail")
        }
      }

      const lessons = readPendingLessons(testProjectPath)
      const testLessons = lessons.filter(l => l.signal_type === "repeated_test_fail")
      expect(testLessons).toHaveLength(1)
      expect(testLessons[0].details?.command).toBe(command)
    })

    it("should reset count when test passes", async () => {
      const command = "vitest run"

      // First failure
      const failCtx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "run_shell_command",
        toolArgs: { command },
        toolResult: { exitCode: 1 },
        workItemId: sessionId,
      }
      await menkanLessonCapture.execute(failCtx)

      // Test passes
      const passCtx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "run_shell_command",
        toolArgs: { command },
        toolResult: { exitCode: 0 },
        workItemId: sessionId,
      }
      await menkanLessonCapture.execute(passCtx)

      // Second failure (should be first in new sequence)
      await menkanLessonCapture.execute(failCtx)

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons.filter(l => l.signal_type === "repeated_test_fail")).toHaveLength(0)
    })

    it("should not trigger for non-test commands", async () => {
      const command = "npm run build"

      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "run_shell_command",
          toolArgs: { command },
          toolResult: { exitCode: 1 },
          workItemId: sessionId,
        }
        await menkanLessonCapture.execute(ctx)
      }

      const lessons = readPendingLessons(testProjectPath)
      expect(lessons.filter(l => l.signal_type === "repeated_test_fail")).toHaveLength(0)
    })

    it("should detect various test command patterns", async () => {
      const testCommands = [
        "npm test",
        "jest",
        "vitest",
        "pytest",
        "mocha tests/",
        "cargo test",
        "go test ./...",
      ]

      for (const command of testCommands) {
        resetLessonState(sessionId)
        clearPendingLessons(testProjectPath)

        for (let i = 0; i < 2; i++) {
          const ctx: HookContext = {
            config: createMockConfig(),
            projectPath: testProjectPath,
            trigger: "post-tool-use",
            toolName: "run_shell_command",
            toolArgs: { command },
            toolResult: { exitCode: 1 },
            workItemId: sessionId,
          }
          await menkanLessonCapture.execute(ctx)
        }

        const lessons = readPendingLessons(testProjectPath)
        expect(
          lessons.some(l => l.signal_type === "repeated_test_fail"),
          `Should detect test command: ${command}`
        ).toBe(true)
      }
    })
  })

  describe("multiple signals", () => {
    it("should capture multiple signals in one execution", async () => {
      const filePath = "/test/multi.ts"

      // Setup: edit file twice first
      for (let i = 0; i < 2; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "edit_file",
          toolArgs: { path: filePath, content: `v${i}` },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        await menkanLessonCapture.execute(ctx)
      }

      // Record abort for same file
      recordAbort(sessionId, [filePath])

      // Third edit triggers both repeated_file_edit and abort_then_manual
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "edit_file",
        toolArgs: { path: filePath, content: "v3" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.lessons_captured).toBe(2)
      expect(result.data?.signal_types).toContain("repeated_file_edit")
      expect(result.data?.signal_types).toContain("abort_then_manual")
    })
  })

  describe("state management", () => {
    it("should reset state for session", () => {
      recordAbort(sessionId, ["/test/file.ts"])
      expect(getLessonState(sessionId)).toBeDefined()

      resetLessonState(sessionId)
      expect(getLessonState(sessionId)).toBeUndefined()
    })

    it("should isolate state between sessions", async () => {
      const session1 = "session-1"
      const session2 = "session-2"

      // Edit file in session 1
      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: testProjectPath,
          trigger: "post-tool-use",
          toolName: "edit_file",
          toolArgs: { path: "/test/file.ts", content: `v${i}` },
          toolResult: { success: true },
          workItemId: session1,
        }
        await menkanLessonCapture.execute(ctx)
      }

      // Edit same file in session 2 (should not trigger)
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "edit_file",
        toolArgs: { path: "/test/file.ts", content: "new" },
        toolResult: { success: true },
        workItemId: session2,
      }
      const result = await menkanLessonCapture.execute(ctx)

      expect(result.data?.signal_types?.includes("repeated_file_edit")).toBeFalsy()

      // Cleanup
      resetLessonState(session1)
      resetLessonState(session2)
    })
  })
})
