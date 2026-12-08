import { periodKey, periodStart, spendingOf, type Spending, type SpendingLimit } from '@shared/spending'
import type { UsageEntry } from '@shared/types'

/**
 * Watches spending against your limit (shared/spending.ts): after each model call is logged, it adds
 * up this day's or month's spend and warns once as it passes 80%, and once as it passes the limit.
 * What it has warned about is saved, so a restart doesn't warn again. It only warns; calls still go.
 * See docs/concepts/tokens-and-cost.md.
 */

/** The last warning: for which limit and period (periodKey), and how far. */
export interface SpendingWarned {
  key: string
  level: 'near' | 'over'
}

export class SpendingWatcher {
  /** Checks one at a time, so calls logged together can't both warn. */
  private checking: Promise<void> = Promise.resolve()

  constructor(
    private deps: {
      limit: () => SpendingLimit | null
      listUsage: (since: number) => Promise<UsageEntry[]>
      warned: () => SpendingWarned | null
      setWarned: (warned: SpendingWarned) => void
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
    const limit = this.deps.limit()
    if (!limit) return
    const now = (this.deps.now ?? Date.now)()
    const spending = spendingOf(await this.deps.listUsage(periodStart(limit.per, now)), limit, now)
    if (spending.level === 'ok') return
    const key = periodKey(limit, now)
    const last = this.deps.warned()
    // Each level once a period; nearing it after passing it says nothing new.
    if (last?.key === key && (last.level === 'over' || last.level === spending.level)) return
    this.deps.setWarned({ key, level: spending.level })
    this.deps.warn(spending)
  }
}
