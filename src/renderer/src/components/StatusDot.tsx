import { LoaderCircleIcon } from 'lucide-react'
import { isBusy, STATUS_LABELS, type ChatStatus } from '@shared/chat-status'
import { cn } from '@/lib/utils'

/** A spinner while replying or summarising, then like the menu bar icon: teal for unread, red for failed. */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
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
