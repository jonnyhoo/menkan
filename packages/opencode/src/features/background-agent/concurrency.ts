import type { BackgroundTaskConfig } from "../../config/schema"
import type { OhMyOpenCodeConfig } from "../../config/schema"

/** Default values for concurrency limits */
const MAX_GLOBAL_CONCURRENCY = 5  // Hard cap to prevent API 429 errors
const DEFAULT_PER_PROVIDER_CONCURRENCY = 1  // 1 task per provider by default

export class ConcurrencyManager {
  private config?: BackgroundTaskConfig
  private omoConfig?: OhMyOpenCodeConfig
  private counts: Map<string, number> = new Map()
  private queues: Map<string, Array<() => void>> = new Map()
  private globalCount: number = 0
  private globalQueue: Array<() => void> = []
  private uniqueProviders: Set<string> = new Set()

  constructor(config?: BackgroundTaskConfig, omoConfig?: OhMyOpenCodeConfig) {
    this.config = config
    this.omoConfig = omoConfig
    this.computeUniqueProviders()
  }

  /** Extract unique providers from agents and categories config */
  private computeUniqueProviders(): void {
    // From agents config
    if (this.omoConfig?.agents) {
      for (const agent of Object.values(this.omoConfig.agents)) {
        if (agent && typeof agent === 'object' && 'model' in agent && agent.model) {
          const provider = String(agent.model).split('/')[0]
          if (provider) this.uniqueProviders.add(provider)
        }
      }
    }
    // From categories config
    if (this.omoConfig?.categories) {
      for (const category of Object.values(this.omoConfig.categories)) {
        if (category && typeof category === 'object' && 'model' in category && category.model) {
          const provider = String(category.model).split('/')[0]
          if (provider) this.uniqueProviders.add(provider)
        }
      }
    }
    // From providerConcurrency keys (explicit provider config)
    if (this.config?.providerConcurrency) {
      for (const provider of Object.keys(this.config.providerConcurrency)) {
        this.uniqueProviders.add(provider)
      }
    }
  }

  /** Get configured provider count */
  getConfiguredProviderCount(): number {
    return this.uniqueProviders.size
  }

  /** Get the global maximum concurrent tasks limit = min(unique providers, 5) */
  getGlobalLimit(): number {
    const providerCount = this.uniqueProviders.size
    // If no providers configured, allow 1; otherwise min(providers, 5)
    return providerCount === 0 ? 1 : Math.min(providerCount, MAX_GLOBAL_CONCURRENCY)
  }

  /** Get current global task count */
  getGlobalCount(): number {
    return this.globalCount
  }

  /** Get per-provider concurrency limit (default: 1 task per provider) */
  getConcurrencyLimit(model: string): number {
    const modelLimit = this.config?.modelConcurrency?.[model]
    if (modelLimit !== undefined) {
      return modelLimit === 0 ? Infinity : modelLimit
    }
    const provider = model.split('/')[0]
    const providerLimit = this.config?.providerConcurrency?.[provider]
    if (providerLimit !== undefined) {
      return providerLimit === 0 ? Infinity : providerLimit
    }
    // Default: 1 task per provider
    return DEFAULT_PER_PROVIDER_CONCURRENCY
  }

  async acquire(model: string): Promise<void> {
    // First check global limit
    const globalLimit = this.getGlobalLimit()
    if (this.globalCount >= globalLimit) {
      // Wait in global queue
      await new Promise<void>((resolve) => {
        this.globalQueue.push(resolve)
      })
    }

    // Then check per-model limit
    const limit = this.getConcurrencyLimit(model)
    if (limit === Infinity) {
      this.globalCount++
      return
    }

    const current = this.counts.get(model) ?? 0
    if (current < limit) {
      this.counts.set(model, current + 1)
      this.globalCount++
      return
    }

    return new Promise<void>((resolve) => {
      const queue = this.queues.get(model) ?? []
      queue.push(() => {
        this.globalCount++
        resolve()
      })
      this.queues.set(model, queue)
    })
  }

  release(model: string): void {
    // Release global count first
    if (this.globalCount > 0) {
      this.globalCount--
    }

    // Process global queue if anyone waiting
    if (this.globalQueue.length > 0) {
      const next = this.globalQueue.shift()!
      next()
    }

    const limit = this.getConcurrencyLimit(model)
    if (limit === Infinity) {
      return
    }

    const queue = this.queues.get(model)
    if (queue && queue.length > 0) {
      const next = queue.shift()!
      this.counts.set(model, this.counts.get(model) ?? 0)
      next()
    } else {
      const current = this.counts.get(model) ?? 0
      if (current > 0) {
        this.counts.set(model, current - 1)
      }
    }
  }
}
