import { useEffect, useState } from 'react'
import { BotIcon, MessageCircleIcon, SquareTerminalIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { handoffApp, type HandoffAppId } from '@shared/handoff'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { continueOn } from '@/lib/handoff'
import { ActionsHint } from './actions'
import type { PageProps } from './pages'

const ICONS: Record<HandoffAppId, typeof BotIcon> = {
  'claude-code': BotIcon,
  codex: BotIcon,
  'claude-ai': MessageCircleIcon,
  chatgpt: MessageCircleIcon,
  't3-code': BotIcon,
  'ghostty-claude': SquareTerminalIcon,
  'ghostty-codex': SquareTerminalIcon,
}

/**
 * ⌘K's "Continue on…" (8.8): the apps on this Mac the chat can go to, the last one used first. ↩
 * hands on a summary; ⌘↩ offers the whole chat.
 */
export function HandoffPage({ query, close }: PageProps) {
  const [apps, setApps] = useState<HandoffAppId[] | null>(null)
  useEffect(() => {
    void api.handoff.apps().then(setApps, () => setApps([]))
  }, [])
  if (!apps) return null
  const shown = fuzzySort(
    apps.flatMap((id) => handoffApp(id) ?? []),
    query,
    (a) => a.name,
  )
  return (
    <CommandGroup heading="Continue on">
      {shown.map((app) => {
        const Icon = ICONS[app.id]
        return (
          <CommandItem
            key={app.id}
            value={`handoff:${app.id}`}
            onSelect={() => close(() => reportErrors(continueOn(app.id, false)))}
          >
            <Icon />
            <span className="flex-1 truncate">{app.name}</span>
            <ActionsHint />
            <span className="text-xs text-muted-foreground">{app.takesFolder ? 'in its folder' : 'summary'}</span>
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}
