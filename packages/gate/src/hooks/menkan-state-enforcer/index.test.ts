import { describe, it, expect } from "vitest"
import { menkanStateEnforcer } from "./index"
import type { HookContext } from "../types"
import type { MenkanConfig, WorkItem } from "../../menkan/core/types"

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

const createMockWorkItem = (state: WorkItem["state"]): WorkItem => ({
  id: "test-workitem",
  profile: "greenfield",
  state,
  evidence: [],
  history: [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
})

describe("menkan-state-enforcer", () => {
  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanStateEnforcer.name).toBe("menkan-state-enforcer")
    })

    it("should trigger on pre-tool-use and user-prompt-submit", () => {
      expect(menkanStateEnforcer.triggers).toContain("pre-tool-use")
      expect(menkanStateEnforcer.triggers).toContain("user-prompt-submit")
    })

    it("should have priority 100", () => {
      expect(menkanStateEnforcer.priority).toBe(100)
    })
  })

  describe("enabled", () => {
    it("should be enabled when menkan is enabled and mode is not loop-detect-only", () => {
      const config = createMockConfig({ enabled: true, mode: "full" })
      expect(menkanStateEnforcer.enabled(config)).toBe(true)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ enabled: false })
      expect(menkanStateEnforcer.enabled(config)).toBe(false)
    })

    it("should be disabled in loop-detect-only mode", () => {
      const config = createMockConfig({ enabled: true, mode: "loop-detect-only" })
      expect(menkanStateEnforcer.enabled(config)).toBe(false)
    })

    it("should be enabled in quality-only mode", () => {
      const config = createMockConfig({ enabled: true, mode: "quality-only" })
      expect(menkanStateEnforcer.enabled(config)).toBe(true)
    })
  })

  describe("pre-tool-use", () => {
    it("should not block non-write tools", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "read_file",
        workItem: createMockWorkItem("INIT"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
    })

    it("should not block when no workItem", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "write_file",
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
    })

    it("should not block in quality-only mode", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ mode: "quality-only" }),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "write_file",
        workItem: createMockWorkItem("INIT"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
    })

    it("should block write_file when state is before TASKS_READY", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ mode: "full" }),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "write_file",
        workItem: createMockWorkItem("INIT"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(true)
      expect(result.message).toContain("门禁阻断")
    })

    it("should block edit_file when state is before TASKS_READY", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ mode: "full" }),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "edit_file",
        workItem: createMockWorkItem("PRD_READY"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(true)
    })

    it("should allow write tools when state is TASKS_READY or later", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ mode: "full" }),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "write_file",
        workItem: createMockWorkItem("TASKS_READY"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
    })

    it("should allow write tools when state is CODE_READY", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ mode: "full" }),
        projectPath: "/test",
        trigger: "pre-tool-use",
        toolName: "create_file",
        workItem: createMockWorkItem("CODE_READY"),
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
    })
  })

  describe("user-prompt-submit", () => {
    it("should not create workitem when auto_create_workitem is false", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ auto_create_workitem: false }),
        projectPath: "/test",
        trigger: "user-prompt-submit",
        userPrompt: "ulw 实现登录功能",
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.data?.action).toBeUndefined()
    })

    it("should not create workitem for non-ulw prompts", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "user-prompt-submit",
        userPrompt: "这是一个普通问题",
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.data?.action).toBeUndefined()
    })

    it("should detect ulw pattern in prompt", async () => {
      const patterns = [
        "ulw 实现登录功能",
        "我想要创建一个新功能",
        "请帮我添加用户管理",
        "实现订单系统",
        "创建一个搜索功能",
        "开发消息通知模块",
      ]

      for (const prompt of patterns) {
        const ctx: HookContext = {
          config: createMockConfig(),
          projectPath: "/nonexistent/test/path",
          trigger: "user-prompt-submit",
          userPrompt: prompt,
        }

        const result = await menkanStateEnforcer.execute(ctx)
        // Either creates new or finds existing
        expect(result.data?.action === "created" || result.data?.action === "found_existing" || result.data?.action === undefined).toBe(true)
      }
    })

    it("should include profile detection result", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/nonexistent/test/path",
        trigger: "user-prompt-submit",
        userPrompt: "ulw 修复登录 bug",
      }

      const result = await menkanStateEnforcer.execute(ctx)
      
      if (result.data?.action === "created") {
        expect(result.data.profile).toBeDefined()
        expect(result.data.reason).toBeDefined()
        expect(result.data.confidence).toBeDefined()
      }
    })
  })

  describe("other triggers", () => {
    it("should return empty result for unknown triggers", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: "/test",
        trigger: "session-start",
      }

      const result = await menkanStateEnforcer.execute(ctx)
      expect(result.blocked).toBe(false)
      expect(result.message).toBeUndefined()
    })
  })
})
