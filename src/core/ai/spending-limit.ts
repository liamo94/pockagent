import { periodKey, periodStart, spendingOf, type Spending, type SpendingLimit } from '@shared/spending'
import type { ProviderId, UsageEntry } from '@shared/types'

/**
 * Watches spending against your limit (shared/spending.ts): after each model call is logged, it adds
 * up this day's or month's spend and warns once as it passes 80%, and once as it passes the limit.
 * What it has warned about is saved, so a restart doesn't warn again. Stopping what costs money past
 * the limit is SpendingGate's (14.4), below.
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

/**
 * Stops what costs money once you're past a limit (14.4): a send asks first, and a background task
 * or scheduled prompt doesn't go, until you keep going (for the rest of that day or month) or the
 * limit goes up. Only a model that charges per token counts: calls on a plan or a local model cost
 * nothing extra. Your overall limit counts every such call; a key's own, only that key's.
 */
export class SpendingGate {
  constructor(
    private deps: {
      limit: () => SpendingLimit | null
      keyLimits: () => KeyLimit[]
      listUsage: (since: number) => Promise<UsageEntry[]>
      /** Whether the provider's calls are charged per token. */
      charges: (providerId: ProviderId) => boolean
      /** The period (periodKey) you said to keep going past the overall limit, or a key's. */
      keptGoing: (providerId?: ProviderId) => string | null
      setKeptGoing: (period: string, providerId?: ProviderId) => void
      now?: () => number
    },
  ) {}

  /**
   * The limit a call on `providerId` is past and you haven't kept going past, or null when it can
   * go. Your overall limit first, then the key's own.
   */
  async stops(providerId: ProviderId): Promise<Spending | null> {
    for (const past of await this.past(providerId)) {
      if (this.deps.keptGoing(past.providerId) !== past.period) return past.spending
    }
    return null
  }

  /** Keeps going past every limit `providerId` is past, until its day or month ends. */
  async keepGoing(providerId: ProviderId): Promise<void> {
    for (const past of await this.past(providerId)) this.deps.setKeptGoing(past.period, past.providerId)
  }

  private async past(
    providerId: ProviderId,
  ): Promise<{ spending: Spending; period: string; providerId?: ProviderId }[]> {
    if (!this.deps.charges(providerId)) return []
    const overall = this.deps.limit()
    const own = this.deps.keyLimits().find((k) => k.providerId === providerId)
    const limits = [...(overall ? [{ limit: overall }] : []), ...(own ? [own] : [])]
    if (limits.length === 0) return []
    const now = (this.deps.now ?? Date.now)()
    const entries = await this.deps.listUsage(Math.min(...limits.map((l) => periodStart(l.limit.per, now))))
    return limits.flatMap((watched) => {
      const key = 'providerId' in watched ? watched : null
      const counted = key ? entries.filter((e) => e.model.providerId === key.providerId) : entries
      const spending = spendingOf(counted, watched.limit, now)
      if (spending.level !== 'over') return []
      const period = periodKey(watched.limit, now)
      return key ? [{ spending: { ...spending, key: key.name }, period, providerId }] : [{ spending, period }]
    })
  }
}
