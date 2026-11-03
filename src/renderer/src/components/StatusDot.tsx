import type { ChatStatus } from '@shared/types'
import { cn } from '@/lib/utils'

/** Matches the menu bar icon: grey pulse while replying, teal for unread, red for failed. */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  return (
    <span
      title={{ streaming: 'Replying…', unread: 'New reply', error: 'Failed' }[status]}
      className={cn(
        'size-2 shrink-0 rounded-full',
        status === 'streaming' && 'animate-pulse bg-muted-foreground',
        status === 'unread' && 'bg-teal',
        status === 'error' && 'bg-destructive',
      )}
    />
  )
}
