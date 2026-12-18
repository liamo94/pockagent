import { TriangleAlertIcon } from 'lucide-react'
import { DONE_MS, isBusy, needsYou, STATUS_LABELS, statusLabel, type ChatStatus } from '@shared/chat-status'
import { cn } from '@/lib/utils'

/**
 * A turning ring while replying or summarising, then a green dot with a ring that pulses for unread, so a
 * finished reply catches your eye (Liam: "it needs to get my attention"), and a red warning sign
 * for failed. An amber dot while a tool waits for your answer (9.1), since nothing moves until you do.
 * A reply you watched finish shows the green dot too, fading out after a few seconds.
 */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  if (needsYou(status)) {
    return <span title={statusLabel(status)} className="size-2 shrink-0 rounded-full bg-amber-500" />
  }
  if (isBusy(status)) {
    // A thin ring turning smoothly, not the spokes (Liam: "i still don't like the spinner").
    return (
      <span
        role="img"
        aria-label={STATUS_LABELS[status.type]}
        className="ring-spinner size-3 shrink-0 text-muted-foreground"
      />
    )
  }
  if (status.type !== 'unread' && status.type !== 'done') {
    return (
      <span title={STATUS_LABELS[status.type]} className="shrink-0 text-destructive">
        <TriangleAlertIcon className="size-3" />
      </span>
    )
  }
  return (
    <span
      title={STATUS_LABELS[status.type]}
      className={cn('relative flex size-2.5 shrink-0', status.type === 'done' && 'done-fade')}
      style={status.type === 'done' ? { animationDuration: `${DONE_MS}ms` } : undefined}
    >
      <span aria-hidden className="done-ping absolute inset-0 rounded-full bg-emerald-500" />
      <span className="relative size-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
    </span>
  )
}
