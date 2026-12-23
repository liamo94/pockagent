import { WalletIcon } from 'lucide-react'
import { spendingToast, type Spending } from '@shared/spending'
import { Button } from '@/components/ui/button'
import { runCommand } from '@/lib/commands'
import { cn } from '@/lib/utils'

/**
 * Past a spending limit (14.4), the first ↩ says so rather than sending. ↩ again, or Send anyway,
 * keeps going until the day or month ends, and background tasks and scheduled prompts run again
 * too. Open usage shows where it went, and where to raise the limit.
 */
export function SpendingBar({
  spending,
  onSendAnyway,
  className,
}: {
  spending: Spending
  onSendAnyway: () => void
  className?: string
}) {
  const until = spending.limit.per === 'day' ? 'today' : 'this month'
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300',
        className,
      )}
    >
      <WalletIcon className="size-3.5 shrink-0" />
      <span className="min-w-48 flex-1">
        {spendingToast(spending)}. Background tasks and scheduled prompts wait until you keep going.
      </span>
      <div className="ml-auto flex items-center gap-1.5">
        <Button size="xs" variant="ghost" onClick={() => runCommand('open-usage')}>
          Open usage
        </Button>
        <Button size="xs" onClick={onSendAnyway} title={`Keeps going past it ${until}`}>
          Send anyway
          <kbd className="font-sans opacity-70">↩</kbd>
        </Button>
      </div>
    </div>
  )
}
