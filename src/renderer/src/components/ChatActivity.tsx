import { useEffect, useState } from 'react'
import { needsYou, statusLabel, type ChatStatus } from '@shared/chat-status'
import { cn } from '@/lib/utils'

/**
 * A running chat's second line in the chat list, in place of its model and folder until the reply
 * ends: what it's doing (statusLabel). Thinking and writing shimmer, a tool is said plainly, and a
 * wait for you or to retry is amber, its seconds counting down. A wait for commands it left
 * running in the background is said plainly too, as Waiting's line is.
 */
export function ChatActivity({ status, id }: { status: ChatStatus; id?: string }) {
  const waits = needsYou(status) || (status.type === 'replying' && !!status.retry)
  const activity = status.type === 'replying' ? status.activity?.type : undefined
  return (
    <div id={id} className="flex min-w-0 text-2xs text-muted-foreground">
      <StatusLabel
        status={status}
        className={
          waits
            ? 'text-amber-700 dark:text-amber-400'
            : activity === 'tool'
              ? 'text-foreground/80'
              : activity === 'waiting'
                ? undefined
                : 'shimmer'
        }
      />
    </div>
  )
}

/** A status's words (statusLabel), a wait to retry counting down each second: ⌘K's label too. */
export function StatusLabel({ status, className }: { status: ChatStatus; className?: string }) {
  const retry = status.type === 'replying' ? status.retry : undefined
  // A new wait starts a new count.
  return <Label key={retry?.at} status={status} ticks={!!retry} className={className} />
}

function Label({ status, ticks = false, className }: { status: ChatStatus; ticks?: boolean; className?: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticks) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticks])
  return <span className={cn('truncate', className)}>{statusLabel(status, now)}</span>
}
