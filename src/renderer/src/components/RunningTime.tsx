import { formatClock } from '@shared/format'
import { cn } from '@/lib/utils'
import { useElapsed } from './Waiting'

/**
 * "1:12", how long a chat's reply has been running (12.19), from its status's `since`: beside the
 * sidebar's spinner and in ⌘K's Running chats. Ticks each second, so it isn't read out.
 */
export function RunningTime({ since, className }: { since: number; className?: string }) {
  const seconds = useElapsed(since, 1)
  if (seconds === null) return null
  return (
    <span aria-hidden className={cn('shrink-0 text-2xs text-muted-foreground tabular-nums', className)}>
      {formatClock(seconds * 1000)}
    </span>
  )
}
