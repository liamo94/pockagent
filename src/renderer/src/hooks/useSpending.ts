import { useEffect, useState } from 'react'
import { periodStart, spendingOf, type Spending, type SpendingLimit } from '@shared/spending'
import type { ProviderId, UsageEntry } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'

/**
 * This day's or month's spending against your limit (shared/spending.ts), kept up as calls are
 * logged: the overall limit's, or with `providerId`, that key's own (8.16a), counting only its
 * calls. Null with no limit, or until it's loaded.
 */
export function useSpending(providerId?: ProviderId): Spending | null {
  const limit = useStore(
    (s): SpendingLimit | null =>
      (providerId ? s.settings?.accounts[providerId]?.limit : s.settings?.spendingLimit) ?? null,
  )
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
  if (!limit || entries?.per !== limit.per) return null
  return spendingOf(
    providerId ? entries.entries.filter((e) => e.model.providerId === providerId) : entries.entries,
    limit,
  )
}
