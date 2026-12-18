import { useEffect, useState } from 'react'
import { needsYou, statusLabel, type ChatStatus } from '@shared/chat-status'
import { cn } from '@/lib/utils'

/**
 * A running chat's second line in the chat list, in place of its model and folder until the reply
 * ends: what it's doing (statusLabel). Thinking and writing shimmer, a tool is said plainly, and a
 * wait for you or to retry is amber, its seconds counting down.
 */
export function ChatActivity({ status, id }: { status: ChatStatus; id?: string }) {
  const retry = status.type === 'replying' ? status.retry : undefined
  const tool = status.type === 'replying' && status.activity?.type === 'tool'
  return (
    <div id={id} className="flex min-w-0 text-2xs text-muted-foreground">
      {retry ? (
        // A new wait starts a new count.
        <Label key={retry.at} status={status} ticks className="text-amber-700 dark:text-amber-400" />
      ) : (
        <Label
          status={status}
          className={needsYou(status) ? 'text-amber-700 dark:text-amber-400' : tool ? 'text-foreground/80' : 'shimmer'}
        />
      )}
    </div>
  )
}

function Label({ status, ticks = false, className }: { status: ChatStatus; ticks?: boolean; className: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticks) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticks])
  return <span className={cn('truncate', className)}>{statusLabel(status, now)}</span>
}
