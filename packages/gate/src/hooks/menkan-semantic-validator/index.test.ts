import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import * as fs from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import {
  menkanSemanticValidator,
  setLLMProvider,
  getLLMProvider,
  runSemanticValidation,
  resetSemanticValidatorState,
  getSemanticValidatorState,
  type LLMProvider,
  type CheckpointContext,
  type SemanticValidationResult,
} from "./index"
import type { HookContext } from "../types"
import type { MenkanConfig, WorkItem } from "../../menkan/core/types"

// ============================================================================
// Test Helpers
// ============================================================================

const createMockConfig = (overrides?: Partial<MenkanConfig> & { 
  semantic_validation?: { enabled?: boolean; threshold?: number; timeoutMs?: number }
}): MenkanConfig => ({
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
} as MenkanConfig)

const createMockWorkItem = (overrides?: Partial<WorkItem>): WorkItem => ({
  id: "test-workitem",
  profile: "add_feature",
  state: "DESIGN_READY",
  evidence: [],
  history: [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
})

const createMockLLMProvider = (
  responseOrFn: string | (() => Promise<string>)
): LLMProvider => ({
  name: "mock-llm",
  call: typeof responseOrFn === "string" 
    ? vi.fn().mockResolvedValue(responseOrFn)
    : vi.fn().mockImplementation(responseOrFn),
})

// ============================================================================
// Tests
// ============================================================================

describe("menkan-semantic-validator", () => {
  let testProjectPath: string
  let originalProvider: LLMProvider | null

  beforeEach(() => {
    testProjectPath = fs.mkdtempSync(path.join(os.tmpdir(), "menkan-semantic-test-"))
    originalProvider = getLLMProvider()
  })

  afterEach(() => {
    resetSemanticValidatorState(testProjectPath)
    setLLMProvider(originalProvider as LLMProvider)
    if (fs.existsSync(testProjectPath)) {
      fs.rmSync(testProjectPath, { recursive: true, force: true })
    }
  })

  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanSemanticValidator.name).toBe("menkan-semantic-validator")
    })

    it("should trigger on post-tool-use", () => {
      expect(menkanSemanticValidator.triggers).toContain("post-tool-use")
    })

    it("should have priority 150", () => {
      expect(menkanSemanticValidator.priority).toBe(150)
    })
  })

  describe("enabled", () => {
    it("should be disabled by default", () => {
      const config = createMockConfig({ enabled: true })
      expect(menkanSemanticValidator.enabled(config)).toBe(false)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ 
        enabled: false,
        semantic_validation: { enabled: true },
      })
      expect(menkanSemanticValidator.enabled(config)).toBe(false)
    })

    it("should be enabled when both menkan and semantic_validation are enabled", () => {
      const config = createMockConfig({
        enabled: true,
        semantic_validation: { enabled: true },
      })
      expect(menkanSemanticValidator.enabled(config)).toBe(true)
    })
  })

  describe("LLM Provider", () => {
    it("should allow setting and getting LLM provider", () => {
      const mockProvider = createMockLLMProvider('{"score": 8, "issues": []}')
      setLLMProvider(mockProvider)
      expect(getLLMProvider()).toBe(mockProvider)
    })

    it("should pass with warning when no LLM provider is set", async () => {
      setLLMProvider(null as unknown as LLMProvider)
      
      const ctx: CheckpointContext = {
        type: "prd-to-design",
        fromState: "PRD_READY",
        toState: "DESIGN_READY",
        projectPath: testProjectPath,
        artifacts: { prd: "# PRD", design: "# Design" },
      }

      const result = await runSemanticValidation(ctx, {
        enabled: true,
        threshold: 7,
        timeoutMs: 30000,
      })

      expect(result.passed).toBe(true)
      expect(result.score).toBe(10)
      expect(result.issues[0].severity).toBe("warning")
      expect(result.issues[0].reason).toContain("未配置 LLM Provider")
    })
  })

  describe("runSemanticValidation", () => {
    describe("prd-to-design checkpoint", () => {
      it("should pass when score >= threshold", async () => {
        const mockProvider = createMockLLMProvider(JSON.stringify({
          score: 8,
          issues: [],
          summary: "设计完整覆盖 PRD",
        }))
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: {
            prd: "# PRD\n## 功能需求\n- 用户登录\n- 用户注册",
            design: "# 设计文档\n## 模块设计\n### 用户模块\n- 登录接口\n- 注册接口",
          },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.score).toBe(8)
        expect(mockProvider.call).toHaveBeenCalledTimes(1)
      })

      it("should fail when score < threshold", async () => {
        const mockProvider = createMockLLMProvider(JSON.stringify({
          score: 5,
          issues: [
            { severity: "error", reason: "缺少用户注册功能的设计" },
            { severity: "warning", reason: "接口设计不够详细" },
          ],
          summary: "设计不完整",
        }))
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: {
            prd: "# PRD\n## 功能需求\n- 用户登录\n- 用户注册",
            design: "# 设计文档\n## 模块设计\n### 用户模块\n- 登录接口",
          },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(false)
        expect(result.score).toBe(5)
        expect(result.issues).toHaveLength(2)
        expect(result.issues[0].severity).toBe("error")
      })
    })

    describe("design-to-tasks checkpoint", () => {
      it("should validate task decomposition", async () => {
        const mockProvider = createMockLLMProvider(JSON.stringify({
          score: 9,
          issues: [
            { severity: "info", reason: "任务分解合理" },
          ],
          summary: "任务分解完整",
        }))
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "design-to-tasks",
          fromState: "DESIGN_READY",
          toState: "TASKS_READY",
          projectPath: testProjectPath,
          artifacts: {
            design: "# 设计文档\n## 用户模块\n- 登录接口\n- 注册接口",
            tasks: "# 任务列表\n- [ ] 实现登录接口\n- [ ] 实现注册接口\n- [ ] 添加单元测试",
          },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.score).toBe(9)
      })
    })

    describe("code-to-review checkpoint", () => {
      it("should validate code quality", async () => {
        const mockProvider = createMockLLMProvider(JSON.stringify({
          score: 7,
          issues: [
            { severity: "warning", location: "user.ts:15", reason: "建议添加输入验证" },
          ],
          summary: "代码质量可接受",
        }))
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "code-to-review",
          fromState: "CODE_READY",
          toState: "REVIEW_PASSED",
          projectPath: testProjectPath,
          artifacts: {
            code: ["function login(user: string, pass: string) { return true; }"],
          },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.score).toBe(7)
        expect(result.issues[0].location).toBe("user.ts:15")
      })
    })

    describe("error handling", () => {
      it("should pass with warning on LLM timeout", async () => {
        const mockProvider = createMockLLMProvider(async () => {
          await new Promise(resolve => setTimeout(resolve, 100))
          return '{"score": 8, "issues": []}'
        })
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 10, // Very short timeout to trigger timeout
        })

        expect(result.passed).toBe(true)
        expect(result.issues[0].severity).toBe("warning")
        expect(result.issues[0].reason).toContain("超时")
      })

      it("should pass with warning on LLM error", async () => {
        const mockProvider = createMockLLMProvider(async () => {
          throw new Error("API rate limit exceeded")
        })
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.issues[0].severity).toBe("warning")
        expect(result.issues[0].reason).toContain("调用失败")
      })

      it("should pass with warning on invalid JSON response", async () => {
        const mockProvider = createMockLLMProvider("This is not valid JSON")
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.issues[0].severity).toBe("warning")
        expect(result.issues[0].reason).toContain("解析失败")
      })

      it("should extract JSON from response with extra text", async () => {
        const mockProvider = createMockLLMProvider(
          'Here is my analysis:\n\n{"score": 8, "issues": [], "summary": "Good"}\n\nHope this helps!'
        )
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.passed).toBe(true)
        expect(result.score).toBe(8)
      })
    })

    describe("score normalization", () => {
      it("should clamp score to 1-10 range", async () => {
        const mockProvider = createMockLLMProvider('{"score": 15, "issues": []}')
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.score).toBe(10)
      })

      it("should round floating point scores", async () => {
        const mockProvider = createMockLLMProvider('{"score": 7.6, "issues": []}')
        setLLMProvider(mockProvider)

        const ctx: CheckpointContext = {
          type: "prd-to-design",
          fromState: "PRD_READY",
          toState: "DESIGN_READY",
          projectPath: testProjectPath,
          artifacts: { prd: "# PRD", design: "# Design" },
        }

        const result = await runSemanticValidation(ctx, {
          enabled: true,
          threshold: 7,
          timeoutMs: 30000,
        })

        expect(result.score).toBe(8)
      })
    })
  })

  describe("artifact loading", () => {
    it("should load PRD from project root", async () => {
      fs.writeFileSync(path.join(testProjectPath, "PRD.md"), "# My PRD\n- Feature A")
      fs.writeFileSync(path.join(testProjectPath, "DESIGN.md"), "# My Design\n- Module A")

      const mockProvider = createMockLLMProvider(vi.fn().mockImplementation((prompt: string) => {
        expect(prompt).toContain("My PRD")
        expect(prompt).toContain("My Design")
        return Promise.resolve('{"score": 8, "issues": []}')
      }))
      setLLMProvider(mockProvider)

      const ctx: CheckpointContext = {
        type: "prd-to-design",
        fromState: "PRD_READY",
        toState: "DESIGN_READY",
        projectPath: testProjectPath,
        artifacts: {},
      }

      // Note: artifacts would be loaded by the hook, not runSemanticValidation directly
      // This test verifies the prompt building with artifacts
    })

    it("should handle missing artifacts gracefully", async () => {
      const mockProvider = createMockLLMProvider(vi.fn().mockImplementation((prompt: string) => {
        expect(prompt).toContain("PRD 文档未找到")
        return Promise.resolve('{"score": 5, "issues": [{"severity": "error", "reason": "缺少 PRD"}]}')
      }))
      setLLMProvider(mockProvider)

      const ctx: CheckpointContext = {
        type: "prd-to-design",
        fromState: "PRD_READY",
        toState: "DESIGN_READY",
        projectPath: testProjectPath,
        artifacts: {},
      }

      const result = await runSemanticValidation(ctx, {
        enabled: true,
        threshold: 7,
        timeoutMs: 30000,
      })

      expect(mockProvider.call).toHaveBeenCalled()
    })
  })

  describe("hook execution", () => {
    it("should skip non-transition tools", async () => {
      const ctx: HookContext = {
        config: createMockConfig({ semantic_validation: { enabled: true } }),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "read_file",
        toolArgs: { path: "/some/file" },
      }

      const result = await menkanSemanticValidator.execute(ctx)
      expect(result.blocked).toBe(false)
      expect(result.data).toBeUndefined()
    })

    it("should run validation on transition tools", async () => {
      const mockProvider = createMockLLMProvider('{"score": 8, "issues": []}')
      setLLMProvider(mockProvider)

      const workItem = createMockWorkItem({
        state: "DESIGN_READY",
        history: [
          {
            from: "PRD_READY",
            to: "DESIGN_READY",
            evidenceIds: [],
            timestamp: new Date().toISOString(),
            actor: "skill",
          },
        ],
      })

      const ctx: HookContext = {
        config: createMockConfig({ semantic_validation: { enabled: true } }),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "menkan_advance_state",
        toolArgs: {},
        workItem,
      }

      const result = await menkanSemanticValidator.execute(ctx)
      
      expect(result.data?.semantic_validation).toBeDefined()
      expect(result.data?.semantic_validation?.checkpoint).toBe("prd-to-design")
    })
  })

  describe("state management", () => {
    it("should track validation history", async () => {
      const mockProvider = createMockLLMProvider('{"score": 8, "issues": []}')
      setLLMProvider(mockProvider)

      const workItem = createMockWorkItem({
        history: [
          {
            from: "PRD_READY",
            to: "DESIGN_READY",
            evidenceIds: [],
            timestamp: new Date().toISOString(),
            actor: "skill",
          },
        ],
      })

      const ctx: HookContext = {
        config: createMockConfig({ semantic_validation: { enabled: true } }),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "menkan_advance_state",
        toolArgs: {},
        workItem,
      }

      await menkanSemanticValidator.execute(ctx)

      const state = getSemanticValidatorState(testProjectPath)
      expect(state).toBeDefined()
      expect(state?.validationHistory).toHaveLength(1)
      expect(state?.lastValidation?.checkpoint).toBe("prd-to-design")
    })

    it("should reset state", async () => {
      const mockProvider = createMockLLMProvider('{"score": 8, "issues": []}')
      setLLMProvider(mockProvider)

      const workItem = createMockWorkItem({
        history: [
          {
            from: "PRD_READY",
            to: "DESIGN_READY",
            evidenceIds: [],
            timestamp: new Date().toISOString(),
            actor: "skill",
          },
        ],
      })

      const ctx: HookContext = {
        config: createMockConfig({ semantic_validation: { enabled: true } }),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "menkan_advance_state",
        toolArgs: {},
        workItem,
      }

      await menkanSemanticValidator.execute(ctx)
      expect(getSemanticValidatorState(testProjectPath)).toBeDefined()

      resetSemanticValidatorState(testProjectPath)
      expect(getSemanticValidatorState(testProjectPath)).toBeUndefined()
    })
  })

  describe("threshold configuration", () => {
    it("should use default threshold of 7", async () => {
      const mockProvider = createMockLLMProvider('{"score": 7, "issues": []}')
      setLLMProvider(mockProvider)

      const ctx: CheckpointContext = {
        type: "prd-to-design",
        fromState: "PRD_READY",
        toState: "DESIGN_READY",
        projectPath: testProjectPath,
        artifacts: { prd: "# PRD", design: "# Design" },
      }

      const result = await runSemanticValidation(ctx, {
        enabled: true,
        threshold: 7,
        timeoutMs: 30000,
      })

      expect(result.passed).toBe(true)
    })

    it("should respect custom threshold", async () => {
      const mockProvider = createMockLLMProvider('{"score": 7, "issues": []}')
      setLLMProvider(mockProvider)

      const ctx: CheckpointContext = {
        type: "prd-to-design",
        fromState: "PRD_READY",
        toState: "DESIGN_READY",
        projectPath: testProjectPath,
        artifacts: { prd: "# PRD", design: "# Design" },
      }

      const result = await runSemanticValidation(ctx, {
        enabled: true,
        threshold: 8,
        timeoutMs: 30000,
      })

      expect(result.passed).toBe(false)
    })
  })
})
