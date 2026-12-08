import { useEffect, useState } from 'react'
import { periodStart, spendingOf, type Spending } from '@shared/spending'
import type { UsageEntry } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'

/**
 * This day's or month's spending against your limit (shared/spending.ts), kept up as calls are
 * logged. Null with no limit, or until it's loaded.
 */
export function useSpending(): Spending | null {
  const limit = useStore((s) => s.settings?.spendingLimit ?? null)
  const per = limit?.per
  const [entries, setEntries] = useState<{ per: string; entries: UsageEntry[] } | null>(null)
  useEffect(() => {
    if (!per) return
    let current = true
    const load = (): void => {
      void api.usage.list(periodStart(per)).then((loaded) => current && setEntries({ per, entries: loaded }))
    }
    load()
    const stop = api.onEvent((event) => {
      if (event.type === 'usage-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [per])
  return limit && entries?.per === limit.per ? spendingOf(entries.entries, limit) : null
}
