import { useState } from 'react'
import { parseSpendingAmount, spendingLabel, type SpendingLimit, type SpendingPeriod } from '@shared/spending'
import type { ProviderId } from '@shared/types'
import { Input } from '@/components/ui/input'
import { useSpending } from '@/hooks/useSpending'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/**
 * A daily or monthly amount that warns as you near it and pass it (shared/spending.ts). Empty is
 * none. It says where this day or month stands, amber from 80% and red past it. With `providerId`,
 * it's that key's own limit (8.16a), under its row in Settings → Providers.
 */
export function SpendingLimitRow({ providerId }: { providerId?: ProviderId }) {
  const limit = useStore(
    (s): SpendingLimit | null =>
      (providerId ? s.settings?.accounts[providerId]?.limit : s.settings?.spendingLimit) ?? null,
  )
  const spending = useSpending(providerId)
  const [amount, setAmount] = useState(limit ? String(limit.amount) : '')
  // Kept here too, so "a day" picked before an amount is typed isn't lost.
  const [chosenPer, setChosenPer] = useState<SpendingPeriod>(limit?.per ?? 'month')
  const per = limit?.per ?? chosenPer
  const save = (next: { amount: string; per: SpendingPeriod }): void => {
    setChosenPer(next.per)
    const value = parseSpendingAmount(next.amount)
    // A typo goes back to the limit you had, rather than turning it off.
    if (value === undefined) return setAmount(limit ? String(limit.amount) : '')
    setAmount(value === null ? '' : String(value))
    const chosen = value === null ? null : { amount: value, per: next.per }
    void (providerId ? api.providers.setKeyLimit(providerId, chosen) : api.settings.update({ spendingLimit: chosen }))
  }
  return (
    <div
      data-setting={providerId ? undefined : 'Spending limit'}
      className={cn('flex items-center justify-between gap-4', providerId ? 'pt-2' : 'px-3.5 py-2.5')}
    >
      <div className="min-w-0">
        <div className={cn(providerId && 'text-xs')}>{providerId ? 'This key’s limit' : 'Spending limit'}</div>
        <div
          className={cn(
            'text-xs text-muted-foreground',
            spending?.level === 'near' && 'text-amber-700 dark:text-amber-400',
            spending?.level === 'over' && 'text-destructive',
          )}
        >
          {spending
            ? `${spendingLabel(spending)}. It warns at 80% and past it; calls still go.`
            : providerId
              ? 'None. Warns about this key’s spending alone, beside the overall limit.'
              : 'None. Set one to be warned as you near it; it never stops a call.'}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <span className="text-muted-foreground">$</span>
        <Input
          aria-label={providerId ? 'This key’s spending limit in dollars' : 'Spending limit in dollars'}
          inputMode="decimal"
          placeholder="None"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onBlur={() => save({ amount, per })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-control-sm w-20 text-right tabular-nums"
        />
        <div className="flex gap-0.5 rounded-lg bg-muted p-0.5">
          {(['day', 'month'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => save({ amount, per: p })}
              className={cn(
                'rounded-md px-2.5 py-0.5 text-xs text-muted-foreground',
                per === p && 'bg-card text-foreground shadow-sm',
              )}
            >
              a {p}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
