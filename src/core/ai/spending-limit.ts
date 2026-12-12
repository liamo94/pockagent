import { periodKey, periodStart, spendingOf, type Spending, type SpendingLimit } from '@shared/spending'
import type { ProviderId, UsageEntry } from '@shared/types'

/**
 * Watches spending against your limit (shared/spending.ts): after each model call is logged, it adds
 * up this day's or month's spend and warns once as it passes 80%, and once as it passes the limit.
 * What it has warned about is saved, so a restart doesn't warn again. It only warns; calls still go.
 * A key can have a limit of its own too (8.16a), which counts only that key's calls.
 * See docs/concepts/tokens-and-cost.md.
 */

/** The last warning: for which limit and period (periodKey), and how far. */
export interface SpendingWarned {
  key: string
  level: 'near' | 'over'
}

/** One key's own limit: the provider it is, and its name for the warning ("Anthropic · Work"). */
export interface KeyLimit {
  providerId: ProviderId
  name: string
  limit: SpendingLimit
}

export class SpendingWatcher {
  /** Checks one at a time, so calls logged together can't both warn. */
  private checking: Promise<void> = Promise.resolve()

  constructor(
    private deps: {
      limit: () => SpendingLimit | null
      /** The keys with limits of their own. */
      keyLimits?: () => KeyLimit[]
      listUsage: (since: number) => Promise<UsageEntry[]>
      /** The last warning for the overall limit, or for a key's. */
      warned: (providerId?: ProviderId) => SpendingWarned | null
      setWarned: (warned: SpendingWarned, providerId?: ProviderId) => void
      warn: (spending: Spending) => void
      now?: () => number
    },
  ) {}

  /** Call after a model call's usage is logged. */
  check(): Promise<void> {
    this.checking = this.checking.then(
      () => this.checkNow(),
      () => this.checkNow(),
    )
    return this.checking
  }

  private async checkNow(): Promise<void> {
    const overall = this.deps.limit()
    const limits = [...(overall ? [{ limit: overall }] : []), ...(this.deps.keyLimits?.() ?? [])]
    if (limits.length === 0) return
    const now = (this.deps.now ?? Date.now)()
    const entries = await this.deps.listUsage(Math.min(...limits.map((l) => periodStart(l.limit.per, now))))
    for (const watched of limits) {
      const key = 'providerId' in watched ? watched : null
      const counted = key ? entries.filter((e) => e.model.providerId === key.providerId) : entries
      const spending = spendingOf(counted, watched.limit, now)
      if (spending.level === 'ok') continue
      const period = periodKey(watched.limit, now)
      const last = key ? this.deps.warned(key.providerId) : this.deps.warned()
      // Each level once a period; nearing it after passing it says nothing new.
      if (last?.key === period && (last.level === 'over' || last.level === spending.level)) continue
      const warned = { key: period, level: spending.level }
      if (key) this.deps.setWarned(warned, key.providerId)
      else this.deps.setWarned(warned)
      this.deps.warn(key ? { ...spending, key: key.name } : spending)
    }
  }
}
