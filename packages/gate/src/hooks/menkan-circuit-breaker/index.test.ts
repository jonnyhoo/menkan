import { describe, it, expect, beforeEach, vi } from "vitest"
import {
  menkanCircuitBreaker,
  resetCircuitBreaker,
  getCircuitBreakerState,
  forceOpenCircuit,
  forceCloseCircuit,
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

const createPreToolUseContext = (sessionId: string): HookContext => ({
  config: createMockConfig(),
  projectPath: "/test",
  trigger: "pre-tool-use",
  toolName: "run_command",
  toolArgs: { command: "npm test" },
  workItemId: sessionId,
})

const createPostToolUseContext = (
  sessionId: string,
  toolResult: unknown
): HookContext => ({
  config: createMockConfig(),
  projectPath: "/test",
  trigger: "post-tool-use",
  toolName: "run_command",
  toolArgs: { command: "npm test" },
  toolResult,
  workItemId: sessionId,
})

describe("menkan-circuit-breaker", () => {
  const sessionId = "test-session"

  beforeEach(() => {
    resetCircuitBreaker(sessionId)
    vi.useRealTimers()
  })

  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanCircuitBreaker.name).toBe("menkan-circuit-breaker")
    })

    it("should trigger on pre-tool-use and post-tool-use", () => {
      expect(menkanCircuitBreaker.triggers).toContain("pre-tool-use")
      expect(menkanCircuitBreaker.triggers).toContain("post-tool-use")
    })

    it("should have priority 100", () => {
      expect(menkanCircuitBreaker.priority).toBe(100)
    })
  })

  describe("enabled", () => {
    it("should be enabled when menkan and loop_detection are enabled", () => {
      const config = createMockConfig({ enabled: true, loop_detection: true })
      expect(menkanCircuitBreaker.enabled(config)).toBe(true)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ enabled: false })
      expect(menkanCircuitBreaker.enabled(config)).toBe(false)
    })

    it("should be disabled when loop_detection is disabled", () => {
      const config = createMockConfig({ enabled: true, loop_detection: false })
      expect(menkanCircuitBreaker.enabled(config)).toBe(false)
    })
  })

  describe("CLOSED state", () => {
    it("should start in CLOSED state", () => {
      const ctx = createPreToolUseContext(sessionId)
      menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("CLOSED")
    })

    it("should allow calls in CLOSED state", async () => {
      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.blocked).toBe(false)
    })

    it("should reset consecutive failures on success", async () => {
      // Simulate 2 failures
      for (let i = 0; i < 2; i++) {
        const ctx = createPostToolUseContext(sessionId, { error: "fail", exitCode: 1 })
        await menkanCircuitBreaker.execute(ctx)
      }

      let state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(2)

      // Success should reset
      const successCtx = createPostToolUseContext(sessionId, { success: true })
      await menkanCircuitBreaker.execute(successCtx)

      state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(0)
    })
  })

  describe("CLOSED → OPEN transition", () => {
    it("should trip circuit after 3 consecutive failures", async () => {
      for (let i = 0; i < 3; i++) {
        const ctx = createPostToolUseContext(sessionId, { error: "fail", exitCode: 1 })
        const result = await menkanCircuitBreaker.execute(ctx)

        if (i < 2) {
          expect(result.blocked).toBe(false)
        } else {
          // Third failure triggers circuit
          expect(result.data?.action).toBe("circuit_tripped")
        }
      }

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("OPEN")
    })

    it("should include timeout info when circuit trips", async () => {
      for (let i = 0; i < 3; i++) {
        const ctx = createPostToolUseContext(sessionId, { error: "fail", exitCode: 1 })
        const result = await menkanCircuitBreaker.execute(ctx)

        if (i === 2) {
          expect(result.data?.circuitBreaker?.timeoutSeconds).toBe(60)
        }
      }
    })
  })

  describe("OPEN state", () => {
    beforeEach(() => {
      forceOpenCircuit(sessionId)
    })

    it("should block calls in OPEN state", async () => {
      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.blocked).toBe(true)
      expect(result.data?.action).toBe("circuit_open")
    })

    it("should include remaining time in block message", async () => {
      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.data?.circuitBreaker?.remainingSeconds).toBeGreaterThan(0)
      expect(result.data?.circuitBreaker?.remainingSeconds).toBeLessThanOrEqual(60)
    })

    it("should show friendly message when blocked", async () => {
      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.message).toContain("熔断器已开启")
      expect(result.message).toContain("建议操作")
    })
  })

  describe("OPEN → HALF_OPEN transition", () => {
    it("should transition to HALF_OPEN after timeout expires", async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)

      // Advance time past timeout
      vi.advanceTimersByTime(61 * 1000)

      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.blocked).toBe(false)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("HALF_OPEN")
    })

    it("should not transition before timeout expires", async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)

      // Advance time but not past timeout
      vi.advanceTimersByTime(30 * 1000)

      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.blocked).toBe(true)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("OPEN")
    })
  })

  describe("HALF_OPEN state", () => {
    beforeEach(async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)
      vi.advanceTimersByTime(61 * 1000)
      // Trigger transition to HALF_OPEN
      const ctx = createPreToolUseContext(sessionId)
      await menkanCircuitBreaker.execute(ctx)
    })

    it("should allow limited calls in HALF_OPEN", async () => {
      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("HALF_OPEN")
      expect(state?.halfOpenCallCount).toBe(1)
    })

    it("should block after max calls exceeded in HALF_OPEN", async () => {
      // First call was made in beforeEach, second should be blocked
      const ctx = createPreToolUseContext(sessionId)
      const result = await menkanCircuitBreaker.execute(ctx)

      expect(result.blocked).toBe(true)
      expect(result.data?.action).toBe("half_open_limit")
    })
  })

  describe("HALF_OPEN → CLOSED transition", () => {
    it("should close circuit on success in HALF_OPEN", async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)
      vi.advanceTimersByTime(61 * 1000)

      // Trigger transition to HALF_OPEN
      const preCtx = createPreToolUseContext(sessionId)
      await menkanCircuitBreaker.execute(preCtx)

      // Success in HALF_OPEN
      const postCtx = createPostToolUseContext(sessionId, { success: true })
      const result = await menkanCircuitBreaker.execute(postCtx)

      expect(result.data?.action).toBe("circuit_recovered")

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("CLOSED")
      expect(state?.consecutiveFailures).toBe(0)
    })

    it("should show recovery message", async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)
      vi.advanceTimersByTime(61 * 1000)

      const preCtx = createPreToolUseContext(sessionId)
      await menkanCircuitBreaker.execute(preCtx)

      const postCtx = createPostToolUseContext(sessionId, { success: true })
      const result = await menkanCircuitBreaker.execute(postCtx)

      expect(result.message).toContain("熔断器已恢复")
    })
  })

  describe("HALF_OPEN → OPEN transition", () => {
    it("should reopen circuit on failure in HALF_OPEN", async () => {
      vi.useFakeTimers()
      forceOpenCircuit(sessionId)
      vi.advanceTimersByTime(61 * 1000)

      // Trigger transition to HALF_OPEN
      const preCtx = createPreToolUseContext(sessionId)
      await menkanCircuitBreaker.execute(preCtx)

      // Failure in HALF_OPEN
      const postCtx = createPostToolUseContext(sessionId, { error: "still failing", exitCode: 1 })
      await menkanCircuitBreaker.execute(postCtx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("OPEN")
    })
  })

  describe("failure detection", () => {
    it("should detect error flag as failure", async () => {
      const ctx = createPostToolUseContext(sessionId, { error: "something went wrong" })
      await menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(1)
    })

    it("should detect non-zero exit code as failure", async () => {
      const ctx = createPostToolUseContext(sessionId, { exitCode: 1 })
      await menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(1)
    })

    it("should detect exception as failure", async () => {
      const ctx = createPostToolUseContext(sessionId, { exception: "RuntimeError" })
      await menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(1)
    })

    it("should not treat success as failure", async () => {
      const ctx = createPostToolUseContext(sessionId, { success: true, exitCode: 0 })
      await menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(0)
    })

    it("should not treat null/undefined result as failure", async () => {
      const ctx = createPostToolUseContext(sessionId, null)
      await menkanCircuitBreaker.execute(ctx)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.consecutiveFailures).toBe(0)
    })
  })

  describe("utility functions", () => {
    it("resetCircuitBreaker should clear state", () => {
      forceOpenCircuit(sessionId)
      expect(getCircuitBreakerState(sessionId)?.state).toBe("OPEN")

      resetCircuitBreaker(sessionId)
      expect(getCircuitBreakerState(sessionId)).toBeUndefined()
    })

    it("forceOpenCircuit should set OPEN state", () => {
      forceOpenCircuit(sessionId)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("OPEN")
      expect(state?.openedAt).toBeDefined()
    })

    it("forceCloseCircuit should reset to CLOSED state", () => {
      forceOpenCircuit(sessionId)
      forceCloseCircuit(sessionId)

      const state = getCircuitBreakerState(sessionId)
      expect(state?.state).toBe("CLOSED")
      expect(state?.consecutiveFailures).toBe(0)
      expect(state?.openedAt).toBeUndefined()
    })
  })

  describe("session isolation", () => {
    it("should maintain separate states for different sessions", async () => {
      const session1 = "session-1"
      const session2 = "session-2"

      // Trip circuit for session 1
      for (let i = 0; i < 3; i++) {
        const ctx = createPostToolUseContext(session1, { error: "fail", exitCode: 1 })
        await menkanCircuitBreaker.execute(ctx)
      }

      // Session 1 should be OPEN
      expect(getCircuitBreakerState(session1)?.state).toBe("OPEN")

      // Session 2 should still be CLOSED
      const ctx2 = createPreToolUseContext(session2)
      const result = await menkanCircuitBreaker.execute(ctx2)

      expect(result.blocked).toBe(false)
      expect(getCircuitBreakerState(session2)?.state).toBe("CLOSED")
    })
  })
})
