import { HourglassIcon, TriangleAlertIcon } from 'lucide-react'
import { useState } from 'react'
import { DONE_MS, isBusy, needsYou, STATUS_LABELS, statusLabel, type ChatStatus } from '@shared/chat-status'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

/**
 * A turning ring while replying or summarising, then a green dot with a ring that pulses for unread, so a
 * finished reply catches your eye (Liam: "it needs to get my attention"), and a red warning sign
 * for failed. An amber dot while a tool waits for your answer (9.1), since nothing moves until you do.
 * A reply you watched finish shows the green dot too, fading out after a few seconds. One waiting
 * for commands it left running in the background gets Waiting's hourglass: nothing runs but them.
 */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  if (needsYou(status)) {
    return <span title={statusLabel(status)} className="size-2 shrink-0 rounded-full bg-amber-500" />
  }
  if (status.type === 'replying' && status.activity?.type === 'waiting') {
    return <HourglassIcon aria-label={statusLabel(status)} className="size-3 shrink-0 text-sky-600 dark:text-sky-400" />
  }
  if (isBusy(status)) {
    return <Spinner variant="ring" label={STATUS_LABELS[status.type]} className="size-3 text-muted-foreground" />
  }
  if (status.type !== 'unread' && status.type !== 'done') {
    return (
      <span title={STATUS_LABELS[status.type]} className="shrink-0 text-destructive">
        <TriangleAlertIcon className="size-3" />
      </span>
    )
  }
  return <GreenDot status={status} />
}

/**
 * Unread's dot, or done's: done fades on the clock of when the reply finished, so one drawn later
 * (⌘K opened a moment after) is part way through, not starting again.
 */
function GreenDot({ status }: { status: Extract<ChatStatus, { type: 'unread' | 'done' }> }) {
  const [drawn] = useState(Date.now)
  const done = status.type === 'done'
  return (
    <span
      title={STATUS_LABELS[status.type]}
      className={cn('relative flex size-2.5 shrink-0', done && 'done-fade')}
      style={done ? { animationDuration: `${DONE_MS}ms`, animationDelay: `${status.at - drawn}ms` } : undefined}
    >
      <span aria-hidden className="done-ping absolute inset-0 rounded-full bg-emerald-500" />
      <span className="relative size-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
    </span>
  )
}
