import { describe, test, expect, beforeEach } from "bun:test"
import { ConcurrencyManager } from "./concurrency"
import type { BackgroundTaskConfig } from "../../config/schema"

describe("ConcurrencyManager.getConcurrencyLimit", () => {
  test("should return model-specific limit when modelConcurrency is set", () => {
    // #given
    const config: BackgroundTaskConfig = {
      modelConcurrency: { "anthropic/claude-sonnet-4-5": 5 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then
    expect(limit).toBe(5)
  })

  test("should return provider limit when providerConcurrency is set for model provider", () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { anthropic: 3 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then
    expect(limit).toBe(3)
  })

  test("should return provider limit even when modelConcurrency exists but doesn't match", () => {
    // #given
    const config: BackgroundTaskConfig = {
      modelConcurrency: { "google/gemini-3-pro": 5 },
      providerConcurrency: { anthropic: 3 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then
    expect(limit).toBe(3)
  })

  test("should return default 1 per provider when no config provided", () => {
    // #given
    const manager = new ConcurrencyManager()

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then (1 task per provider by default)
    expect(limit).toBe(1)
  })

  test("should return default 1 per provider when config exists but no concurrency settings", () => {
    // #given
    const config: BackgroundTaskConfig = {}
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then (1 task per provider by default)
    expect(limit).toBe(1)
  })

  test("should prioritize model-specific over provider-specific over default", () => {
    // #given
    const config: BackgroundTaskConfig = {
      modelConcurrency: { "anthropic/claude-sonnet-4-5": 10 },
      providerConcurrency: { anthropic: 5 },
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const modelLimit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")
    const providerLimit = manager.getConcurrencyLimit("anthropic/claude-opus-4-5")
    const defaultLimit = manager.getConcurrencyLimit("google/gemini-3-pro")

    // #then
    expect(modelLimit).toBe(10)
    expect(providerLimit).toBe(5)
    expect(defaultLimit).toBe(1)  // default 1 per provider
  })

  test("should handle models without provider part", () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { "custom-model": 4 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("custom-model")

    // #then
    expect(limit).toBe(4)
  })

  test("should return Infinity when providerConcurrency is 0 for matching provider", () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { "any": 0 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("any/model")

    // #then
    expect(limit).toBe(Infinity)
  })

  test("should return Infinity when providerConcurrency is 0", () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { anthropic: 0 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then
    expect(limit).toBe(Infinity)
  })

  test("should return Infinity when modelConcurrency is 0", () => {
    // #given
    const config: BackgroundTaskConfig = {
      modelConcurrency: { "anthropic/claude-sonnet-4-5": 0 }
    }
    const manager = new ConcurrencyManager(config)

    // #when
    const limit = manager.getConcurrencyLimit("anthropic/claude-sonnet-4-5")

    // #then
    expect(limit).toBe(Infinity)
  })
})

describe("ConcurrencyManager.acquire/release", () => {
  let manager: ConcurrencyManager

  beforeEach(() => {
    // #given
    const config: BackgroundTaskConfig = {}
    manager = new ConcurrencyManager(config)
  })

  test("should allow acquiring up to limit", async () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { "model": 2 }
    }
    manager = new ConcurrencyManager(config)

    // #when
    await manager.acquire("model/a")
    await manager.acquire("model/a")

    // #then - both resolved without waiting
    expect(true).toBe(true)
  })

  test("should default to 1 task per provider", async () => {
    // #given - no config = default limit of 1 per provider
    manager = new ConcurrencyManager()
    await manager.acquire("model-a")

    // #when - try to acquire second task for same provider
    let resolved = false
    const waitPromise = manager.acquire("model-a").then(() => { resolved = true })

    // Give microtask queue a chance to run
    await Promise.resolve()

    // #then - should be waiting (default is 1 per provider)
    expect(resolved).toBe(false)

    // Cleanup
    manager.release("model-a")
    await waitPromise
  })

  test("should queue when limit reached", async () => {
    // #given (default is 1 per provider)
    manager = new ConcurrencyManager()
    await manager.acquire("model-a")

    // #when
    let resolved = false
    const waitPromise = manager.acquire("model-a").then(() => { resolved = true })

    // Give microtask queue a chance to run
    await Promise.resolve()

    // #then - should still be waiting
    expect(resolved).toBe(false)

    // #when - release
    manager.release("model-a")
    await waitPromise

    // #then - now resolved
    expect(resolved).toBe(true)
  })

  test("should queue multiple tasks and process in order", async () => {
    // #given (default is 1 per provider)
    manager = new ConcurrencyManager()
    await manager.acquire("model-a")

    // #when
    const order: string[] = []
    const task1 = manager.acquire("model-a").then(() => { order.push("1") })
    const task2 = manager.acquire("model-a").then(() => { order.push("2") })
    const task3 = manager.acquire("model-a").then(() => { order.push("3") })

    // Give microtask queue a chance to run
    await Promise.resolve()

    // #then - none resolved yet
    expect(order).toEqual([])

    // #when - release one at a time
    manager.release("model-a")
    await task1
    expect(order).toEqual(["1"])

    manager.release("model-a")
    await task2
    expect(order).toEqual(["1", "2"])

    manager.release("model-a")
    await task3
    expect(order).toEqual(["1", "2", "3"])
  })

  test("should handle independent models separately", async () => {
    // #given (default is 1 per provider)
    manager = new ConcurrencyManager()
    await manager.acquire("model-a")

    // #when - acquire different model
    const resolved = await Promise.race([
      manager.acquire("model-b").then(() => "resolved"),
      Promise.resolve("timeout").then(() => "timeout")
    ])

    // #then - different model should resolve immediately
    expect(resolved).toBe("resolved")
  })

  test("should allow re-acquiring after release", async () => {
    // #given (default is 1 per provider)
    manager = new ConcurrencyManager()

    // #when
    await manager.acquire("model-a")
    manager.release("model-a")
    await manager.acquire("model-a")

    // #then
    expect(true).toBe(true)
  })

  test("should handle release when no acquire", () => {
    // #given
    manager = new ConcurrencyManager()

    // #when - release without acquire
    manager.release("model-a")

    // #then - should not throw
    expect(true).toBe(true)
  })

  test("should handle release when no prior acquire", () => {
    // #given - default config

    // #when - release without acquire
    manager.release("model-a")

    // #then - should not throw
    expect(true).toBe(true)
  })

  test("should handle multiple acquires and releases correctly", async () => {
    // #given
    const config: BackgroundTaskConfig = {
      providerConcurrency: { "model": 3 }
    }
    manager = new ConcurrencyManager(config)

    // #when
    await manager.acquire("model/a")
    await manager.acquire("model/a")
    await manager.acquire("model/a")

    // Release all
    manager.release("model/a")
    manager.release("model/a")
    manager.release("model/a")

    // Should be able to acquire again
    await manager.acquire("model/a")

    // #then
    expect(true).toBe(true)
  })

  test("should use model-specific limit for acquire", async () => {
    // #given
    const config: BackgroundTaskConfig = {
      modelConcurrency: { "anthropic/claude-sonnet-4-5": 2 },
    }
    manager = new ConcurrencyManager(config)
    await manager.acquire("anthropic/claude-sonnet-4-5")
    await manager.acquire("anthropic/claude-sonnet-4-5")

    // #when
    let resolved = false
    const waitPromise = manager.acquire("anthropic/claude-sonnet-4-5").then(() => { resolved = true })

    // Give microtask queue a chance to run
    await Promise.resolve()

    // #then - should be waiting (model-specific limit is 2)
    expect(resolved).toBe(false)

    // Cleanup
    manager.release("anthropic/claude-sonnet-4-5")
    await waitPromise
  })
})

describe("ConcurrencyManager - Provider-based global limits", () => {
  test("should compute global limit from unique providers in omoConfig.agents", () => {
    // #given - 3 unique providers in agents config
    const omoConfig = {
      agents: {
        oracle: { model: "minimax-cn/MiniMax-M2.1" },
        explore: { model: "zhipuai-coding-plan/glm-4.7" },
        librarian: { model: "nvidia/openai/gpt-oss-120b" },
      },
    }
    const manager = new ConcurrencyManager(undefined, omoConfig as any)

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(3)  // minimax-cn, zhipuai-coding-plan, nvidia
    expect(manager.getGlobalLimit()).toBe(3)  // min(3, 5) = 3
  })

  test("should compute global limit from unique providers in omoConfig.categories", () => {
    // #given - 2 unique providers in categories config
    const omoConfig = {
      categories: {
        "visual": { model: "google/gemini-3-pro" },
        "quick": { model: "anthropic/claude-haiku" },
        "general": { model: "anthropic/claude-sonnet" },  // same provider as quick
      },
    }
    const manager = new ConcurrencyManager(undefined, omoConfig as any)

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(2)  // google, anthropic
    expect(manager.getGlobalLimit()).toBe(2)  // min(2, 5) = 2
  })

  test("should cap global limit at 5 even with more providers", () => {
    // #given - 6 unique providers
    const omoConfig = {
      agents: {
        a: { model: "provider1/model" },
        b: { model: "provider2/model" },
        c: { model: "provider3/model" },
        d: { model: "provider4/model" },
        e: { model: "provider5/model" },
        f: { model: "provider6/model" },
      },
    }
    const manager = new ConcurrencyManager(undefined, omoConfig as any)

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(6)
    expect(manager.getGlobalLimit()).toBe(5)  // capped at 5
  })

  test("should return 1 when no providers configured", () => {
    // #given - empty config
    const manager = new ConcurrencyManager()

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(0)
    expect(manager.getGlobalLimit()).toBe(1)  // fallback to 1
  })

  test("should include providers from providerConcurrency config", () => {
    // #given - provider explicitly configured
    const config: BackgroundTaskConfig = {
      providerConcurrency: { "custom-provider": 2 },
    }
    const manager = new ConcurrencyManager(config)

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(1)
    expect(manager.getGlobalLimit()).toBe(1)
  })

  test("should combine providers from all sources without duplicates", () => {
    // #given - same provider appears in multiple places
    const config: BackgroundTaskConfig = {
      providerConcurrency: { anthropic: 2 },
    }
    const omoConfig = {
      agents: {
        a: { model: "anthropic/claude" },  // same provider
        b: { model: "google/gemini" },
      },
      categories: {
        c: { model: "anthropic/claude-haiku" },  // same provider again
      },
    }
    const manager = new ConcurrencyManager(config, omoConfig as any)

    // #then
    expect(manager.getConfiguredProviderCount()).toBe(2)  // only anthropic and google
    expect(manager.getGlobalLimit()).toBe(2)
  })
})
