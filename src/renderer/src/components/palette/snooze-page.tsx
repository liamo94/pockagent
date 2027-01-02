import { AlarmClockIcon, AlarmClockOffIcon } from 'lucide-react'
import { useState } from 'react'
import { fuzzySort } from '@shared/fuzzy'
import { DEFAULT_SNOOZE_TIMES, snoozeAt, snoozeChoices, snoozeLabel } from '@shared/snooze'
import type { Chat } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useCurrentChat, useStore } from '@/lib/store'
import type { PageProps } from './pages'
import { unlisted } from '@shared/hand-offs'

/**
 * Snooze chat…: your snooze times (Settings → Chat), each saying when it is, and any time you type
 * ("friday 3pm", "in 2 hours", "12 jan"), read as you type. For a row's or a selection's chats when
 * one opened it (`snoozing`), else the chat on screen. A snoozed chat can be unsnoozed here too.
 */
export function SnoozePage({ query, close }: PageProps) {
  const current = useCurrentChat()
  const chats = useStore((s) => s.chats)
  const snoozing = useStore((s) => s.snoozing)
  const times = useStore((s) => s.settings?.snoozeTimes ?? DEFAULT_SNOOZE_TIMES)
  // When the page opened: the times are worked out from then.
  const [now] = useState(Date.now)
  const targets: Chat[] = (snoozing ? chats.filter((c) => snoozing.includes(c.id)) : current ? [current] : []).filter(
    (c) => !unlisted(c),
  )
  if (targets.length === 0) return null
  const snooze = (until: number | null): void => close(() => useStore.getState().snoozeChats(targets, until))
  const typed = query.trim() ? snoozeAt(query, now) : null
  const choices = snoozeChoices(times, now)
  const shown = query.trim() ? fuzzySort(choices, query, (c) => c.name) : choices
  const snoozed = targets.filter((c) => c.snoozedUntil !== null)
  const heading = targets.length === 1 ? `Snooze “${targets[0]!.title}” until` : `Snooze ${targets.length} chats until`
  return (
    <>
      {typed !== null && (
        <CommandGroup heading={heading}>
          <CommandItem value={`snooze-typed:${query}`} onSelect={() => snooze(typed)}>
            <AlarmClockIcon />
            <span className="truncate">{snoozeLabel(typed, now)}</span>
          </CommandItem>
        </CommandGroup>
      )}
      {shown.length > 0 && (
        <CommandGroup heading={typed === null ? heading : undefined}>
          {shown.map((c) => (
            <CommandItem key={c.name + c.when} value={`snooze:${c.name}:${c.when}`} onSelect={() => snooze(c.at)}>
              <AlarmClockIcon />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="text-xs text-muted-foreground">{snoozeLabel(c.at, now)}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {snoozed.length > 0 && !query.trim() && (
        <CommandGroup>
          <CommandItem value="unsnooze" onSelect={() => snooze(null)}>
            <AlarmClockOffIcon />
            <span className="min-w-0 flex-1 truncate">Unsnooze</span>
            {snoozed.length === 1 && (
              <span className="text-xs text-muted-foreground">
                Snoozed until {snoozeLabel(snoozed[0]!.snoozedUntil!, now)}
              </span>
            )}
          </CommandItem>
        </CommandGroup>
      )}
    </>
  )
}
