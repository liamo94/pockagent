import { HourglassIcon } from 'lucide-react'
import type { ChatWait } from '@shared/waiting'
import { cn } from '@/lib/utils'
import { RunningTime } from './RunningTime'

/**
 * Waiting's mark in the chat list and ⌘K, where a status's dot goes: an hourglass, neither the
 * running spinner nor Needs you's amber, since nothing runs and nothing's asked of you. One that
 * waits on you (a failed check, a review) gets Needs you's amber dot.
 */
export function WaitDot({ wait }: { wait: ChatWait }) {
  if (wait.needsYou) return <span title={wait.label} className="size-2 shrink-0 rounded-full bg-amber-500" />
  return <HourglassIcon aria-label={wait.label} className="size-3 shrink-0 text-sky-600 dark:text-sky-400" />
}

/**
 * The second line of a waiting chat's row, in place of its model and project as a running one's
 * is: "Waiting on #606’s checks · 12m", amber when it waits on you. The card's sentence on hover.
 */
export function WaitLine({ wait, id }: { wait: ChatWait; id?: string }) {
  return (
    <div id={id} title={wait.detail} className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
      <WaitLabel wait={wait} />
    </div>
  )
}

/** The words and how long, for the row's second line and ⌘K's. */
export function WaitLabel({ wait, className }: { wait: ChatWait; className?: string }) {
  return (
    <>
      <span className={cn('truncate', wait.needsYou && 'text-amber-700 dark:text-amber-400', className)}>
        {wait.label}
      </span>
      <span aria-hidden>·</span>
      <RunningTime since={wait.since} />
    </>
  )
}
