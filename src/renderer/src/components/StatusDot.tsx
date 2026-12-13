import { LoaderCircleIcon } from 'lucide-react'
import { isBusy, needsYou, STATUS_LABELS, statusLabel, type ChatStatus } from '@shared/chat-status'
import { cn } from '@/lib/utils'

/**
 * A spinner while replying or summarising, then like the menu bar icon: teal for unread, red for
 * failed. An amber dot while a tool waits for your answer (9.1), since nothing moves until you do.
 */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  if (needsYou(status)) {
    return <span title={statusLabel(status)} className="size-2 shrink-0 rounded-full bg-amber-500" />
  }
  if (isBusy(status)) {
    return (
      <LoaderCircleIcon
        aria-label={STATUS_LABELS[status.type]}
        className="size-3 shrink-0 animate-spin text-muted-foreground"
      />
    )
  }
  return (
    <span
      title={STATUS_LABELS[status.type]}
      className={cn('size-2 shrink-0 rounded-full', status.type === 'unread' ? 'bg-teal' : 'bg-destructive')}
    />
  )
}
