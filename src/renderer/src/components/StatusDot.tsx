import { TriangleAlertIcon } from 'lucide-react'
import { isBusy, needsYou, STATUS_LABELS, statusLabel, type ChatStatus } from '@shared/chat-status'
import { Spinner } from '@/components/ui/spinner'

/**
 * A spinner while replying or summarising, then a dot in the theme's colour for unread and a red
 * warning sign for failed, told apart by shape now both can be red (12.7). An amber dot while a
 * tool waits for your answer (9.1), since nothing moves until you do.
 */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  if (needsYou(status)) {
    return <span title={statusLabel(status)} className="size-2 shrink-0 rounded-full bg-amber-500" />
  }
  if (isBusy(status)) {
    return <Spinner label={STATUS_LABELS[status.type]} className="size-3 text-muted-foreground" />
  }
  if (status.type !== 'unread') {
    return (
      <span title={STATUS_LABELS[status.type]} className="shrink-0 text-destructive">
        <TriangleAlertIcon className="size-3" />
      </span>
    )
  }
  return <span title={STATUS_LABELS[status.type]} className="size-2 shrink-0 rounded-full bg-brand" />
}
