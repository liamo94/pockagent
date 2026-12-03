import { LoaderCircleIcon } from 'lucide-react'
import type { ChatStatus } from '@shared/types'
import { cn } from '@/lib/utils'

/** A spinner while replying, then like the menu bar icon: teal for unread, red for failed. */
export function StatusDot({ status }: { status: ChatStatus | undefined }) {
  if (!status) return null
  if (status === 'streaming') {
    return <LoaderCircleIcon aria-label="Replying…" className="size-3 shrink-0 animate-spin text-muted-foreground" />
  }
  return (
    <span
      title={status === 'unread' ? 'New reply' : 'Failed'}
      className={cn('size-2 shrink-0 rounded-full', status === 'unread' ? 'bg-teal' : 'bg-destructive')}
    />
  )
}
