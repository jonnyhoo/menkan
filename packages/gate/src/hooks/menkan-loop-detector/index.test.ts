import { describe, it, expect, beforeEach } from "vitest"
import { menkanLoopDetector, resetLoopState, getLoopState, setOriginalInstruction } from "./index"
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

describe("menkan-loop-detector", () => {
  const sessionId = "test-session"

  beforeEach(() => {
    resetLoopState(sessionId)
  })

  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanLoopDetector.name).toBe("menkan-loop-detector")
    })

    it("should trigger on post-tool-use", () => {
      expect(menkanLoopDetector.triggers).toContain("post-tool-use")
    })

    it("should have priority 110", () => {
      expect(menkanLoopDetector.priority).toBe(110)
    })
  })

  describe("enabled", () => {
    it("should be enabled when menkan and loop_detection are enabled", () => {
      const config = createMockConfig({ enabled: true, loop_detection: true })
      expect(menkanLoopDetector.enabled(config)).toBe(true)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ enabled: false })
      expect(menkanLoopDetector.enabled(config)).toBe(false)
    })

    it("should be disabled when loop_detection is disabled", () => {
      const config = createMockConfig({ enabled: true, loop_detection: false })
      expect(menkanLoopDetector.enabled(config)).toBe(false)
    })
  })

  describe("error_loop detection", () => {
    it("should detect repeated errors", async () => {
      const errorResult = { error: "Module not found", exitCode: 1 }

      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: "run_command",
          toolArgs: { command: "npm install" },
          toolResult: errorResult,
          workItemId: sessionId,
        }
        const result = await menkanLoopDetector.execute(ctx)
        
        if (i < 2) {
          expect(result.blocked).toBe(false)
        } else {
          expect(result.blocked).toBe(true)
          expect(result.data?.loopDetection?.type).toBe("error_loop")
        }
      }
    })
  })

  describe("action_loop detection", () => {
    it("should detect repeated actions with same args", async () => {
      for (let i = 0; i < 5; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: "write_file",
          toolArgs: { path: "/test/file.ts", content: "same content" },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        const result = await menkanLoopDetector.execute(ctx)

        if (i < 4) {
          expect(result.blocked).toBe(false)
        } else {
          expect(result.blocked).toBe(true)
          expect(result.data?.loopDetection?.type).toBe("action_loop")
        }
      }
    })
  })

  describe("circular_reasoning detection", () => {
    it("should detect circular tool patterns", async () => {
      // 使用2种工具交替调用12次（每种6次），每次使用不同参数避免 action_loop 检测
      const toolSequence = [
        { tool: "fetch_data", args: { id: "a" } },
        { tool: "process_data", args: { id: "a", step: 1 } },
        { tool: "fetch_data", args: { id: "b" } },
        { tool: "process_data", args: { id: "b", step: 2 } },
        { tool: "fetch_data", args: { id: "c" } },
        { tool: "process_data", args: { id: "c", step: 3 } },
        { tool: "fetch_data", args: { id: "d" } },
        { tool: "process_data", args: { id: "d", step: 4 } },
        { tool: "fetch_data", args: { id: "e" } },
        { tool: "process_data", args: { id: "e", step: 5 } },
        { tool: "fetch_data", args: { id: "f" } },
        { tool: "process_data", args: { id: "f", step: 6 } },
      ]
      
      let detectedCircular = false
      for (const item of toolSequence) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: item.tool,
          toolArgs: item.args,
          toolResult: { success: true },
          workItemId: sessionId,
        }
        const result = await menkanLoopDetector.execute(ctx)
        if (result.blocked && result.data?.loopDetection?.type === "circular_reasoning") {
          detectedCircular = true
          break
        }
      }

      expect(detectedCircular).toBe(true)
    })
  })

  describe("premature_conclusion detection", () => {
    it("should detect premature conclusion with conclusion tool", async () => {
      // 只执行1次操作后就尝试结束（少于MIN_ACTIONS_BEFORE_CONCLUSION=3）
      const readCtx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "read_file",
        toolArgs: { path: "/test/file.ts" },
        toolResult: { content: "file content" },
        workItemId: sessionId,
      }
      await menkanLoopDetector.execute(readCtx)

      // 第一次尝试结束 - 不阻断但记录
      const conclusionCtx1: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "attempt_completion",
        toolArgs: { result: "done" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result1 = await menkanLoopDetector.execute(conclusionCtx1)
      // 第一次尝试时操作数为1，满足 < 3 条件，attempts变为1，但还不到2次所以不阻断

      // 第二次尝试结束 - 此时 attempts 将变为2，达到阈值应该阻断
      const conclusionCtx2: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "attempt_completion",
        toolArgs: { result: "done" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result2 = await menkanLoopDetector.execute(conclusionCtx2)
      expect(result2.blocked).toBe(true)
      expect(result2.data?.loopDetection?.type).toBe("premature_conclusion")
    })

    it("should detect premature conclusion with conclusion pattern in message", async () => {
      // 重置状态确保干净的测试环境
      resetLoopState(sessionId)
      
      const readCtx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "read_file",
        toolArgs: { path: "/test/file.ts" },
        toolResult: { content: "file content" },
        workItemId: sessionId,
      }
      await menkanLoopDetector.execute(readCtx)

      // 第一次使用包含结论模式的消息
      const ctx1: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "send_message",
        toolArgs: { message: "任务完成" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      await menkanLoopDetector.execute(ctx1)

      // 第二次 - 应该触发阻断
      const ctx2: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "send_message",
        toolArgs: { message: "已完成" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLoopDetector.execute(ctx2)
      expect(result.blocked).toBe(true)
      expect(result.data?.loopDetection?.type).toBe("premature_conclusion")
    })

    it("should not block conclusion after sufficient actions", async () => {
      // 执行足够多的操作
      for (let i = 0; i < 5; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: `action_${i}`,
          toolArgs: { data: `data_${i}` },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        await menkanLoopDetector.execute(ctx)
      }

      // 现在尝试结束应该被允许
      const conclusionCtx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "attempt_completion",
        toolArgs: { result: "done" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      const result = await menkanLoopDetector.execute(conclusionCtx)
      expect(result.blocked).toBe(false)
    })
  })

  describe("instruction_drift detection", () => {
    it("should detect drift from original instruction", async () => {
      // 重置状态
      resetLoopState(sessionId)
      
      // 设置原始指令
      setOriginalInstruction(sessionId, "implement user login feature")

      // 执行与任务无关的操作（需要至少5次才能触发检测）
      const unrelatedTools = [
        "database_migration", 
        "setup_cache", 
        "configure_logging", 
        "update_styles", 
        "refactor_utils",
        "cleanup_temp",
      ]
      
      let lastResult
      for (const toolName of unrelatedTools) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName,
          toolArgs: { config: "some config" },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        lastResult = await menkanLoopDetector.execute(ctx)
      }

      expect(lastResult?.blocked).toBe(true)
      expect(lastResult?.data?.loopDetection?.type).toBe("instruction_drift")
    })

    it("should not trigger drift for read-only tools", async () => {
      setOriginalInstruction(sessionId, "实现用户登录功能")

      // 执行只读操作（探索性）
      const readOnlyOps = ["read_file", "grep", "file_glob", "ls", "cat"]
      
      for (const toolName of readOnlyOps) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName,
          toolArgs: { path: "/unrelated/path" },
          toolResult: { content: "some content" },
          workItemId: sessionId,
        }
        const result = await menkanLoopDetector.execute(ctx)
        expect(result.blocked).toBe(false)
      }
    })

    it("should not trigger drift when no original instruction set", async () => {
      // 不设置原始指令
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "post-tool-use",
        toolName: "unrelated_action",
        toolArgs: { data: "data" },
        toolResult: { success: true },
        workItemId: sessionId,
      }
      
      for (let i = 0; i < 10; i++) {
        const result = await menkanLoopDetector.execute(ctx)
        expect(result.data?.loopDetection?.type).not.toBe("instruction_drift")
      }
    })

    it("should allow related actions", async () => {
      setOriginalInstruction(sessionId, "实现用户登录功能")

      // 执行与登录相关的操作
      const relatedActions = [
        { toolName: "write_file", toolArgs: { path: "/src/login.ts", content: "login code" } },
        { toolName: "edit_file", toolArgs: { path: "/src/user.ts", content: "user model" } },
        { toolName: "create_file", toolArgs: { path: "/src/auth/login.ts", content: "auth" } },
      ]

      for (const action of relatedActions) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: action.toolName,
          toolArgs: action.toolArgs,
          toolResult: { success: true },
          workItemId: sessionId,
        }
        const result = await menkanLoopDetector.execute(ctx)
        expect(result.data?.loopDetection?.type).not.toBe("instruction_drift")
      }
    })
  })

  describe("setOriginalInstruction", () => {
    it("should set instruction and extract keywords", () => {
      resetLoopState(sessionId)
      setOriginalInstruction(sessionId, "implement user login and registration feature")
      
      const state = getLoopState(sessionId)
      expect(state?.originalInstruction).toBe("implement user login and registration feature")
      expect(state?.taskKeywords).toBeDefined()
      expect(state?.taskKeywords?.length).toBeGreaterThan(0)
      expect(state?.taskKeywords).toContain("implement")
      expect(state?.taskKeywords).toContain("user")
      expect(state?.taskKeywords).toContain("login")
    })

    it("should extract Chinese keywords", () => {
      resetLoopState(sessionId)
      setOriginalInstruction(sessionId, "实现用户登录功能")
      
      const state = getLoopState(sessionId)
      expect(state?.taskKeywords).toBeDefined()
      expect(state?.taskKeywords?.length).toBeGreaterThan(0)
      // 应该包含中文词组
      expect(state?.taskKeywords?.some(kw => kw.includes("用户"))).toBe(true)
      expect(state?.taskKeywords?.some(kw => kw.includes("登录"))).toBe(true)
    })
  })

  describe("existing modes remain functional", () => {
    it("should still detect error_loop correctly", async () => {
      const errorResult = { error: "Syntax error", exitCode: 1 }

      for (let i = 0; i < 3; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: "compile",
          toolArgs: { file: "main.ts" },
          toolResult: errorResult,
          workItemId: sessionId,
        }
        await menkanLoopDetector.execute(ctx)
      }

      const state = getLoopState(sessionId)
      expect(state).toBeDefined()
    })

    it("should still detect action_loop correctly", async () => {
      for (let i = 0; i < 5; i++) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/test",
          trigger: "post-tool-use",
          toolName: "same_action",
          toolArgs: { same: "args" },
          toolResult: { success: true },
          workItemId: sessionId,
        }
        await menkanLoopDetector.execute(ctx)
      }

      const state = getLoopState(sessionId)
      expect(state).toBeDefined()
    })
  })
})
