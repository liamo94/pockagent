import { FolderIcon, GlobeIcon, PlusIcon, UserRoundIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { CameFrom } from '@shared/came-from'
import { siteOf } from '@shared/pages'
import { personaForApp } from '@shared/personas'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { attachFromApp } from '@/lib/came-from'
import { useStore } from '@/lib/store'

/**
 * Where you came from (10.1): a chip beside the clipboard's offering what the app you opened
 * pockagent from has. A browser's tab attaches as its page, Finder's selection as its files. Until
 * macOS has let pockagent read a browser or Finder, the chip offers to, and clicking lets macOS ask.
 * Any other app offers only its name, so it has no chip: ⌘K's "Tell the model you came from …"
 * adds it (Liam: little use for a chip every time).
 */
export function CameFromChip({ chatId }: { chatId: string | null }) {
  const cameFrom = useStore((s) => s.cameFrom)
  const on = useStore((s) => s.settings?.cameFromChip ?? 'show') === 'show'
  const setCameFrom = useStore((s) => s.setCameFrom)
  const focusComposer = useStore((s) => s.focusComposer)
  if (!cameFrom || !on) return null
  const offer = describe(cameFrom)
  if (!offer) return null
  const done = (): void => {
    setCameFrom(null)
    focusComposer()
  }
  const take = async (): Promise<void> => {
    const { app, tab, files } = cameFrom
    if (tab === 'ask' || files === 'ask') {
      // macOS asks now, the first time; what it says comes back as what's offered.
      const now = await api.cameFrom.allow().catch(() => null)
      setCameFrom(now)
      // Turned down, the read fails and nothing's offered. A browser with no window just offers its name.
      if (!now || now.tab === 'ask' || now.files === 'ask')
        toast(`pockagent can’t read ${app.name}`, {
          description: `Allow it in System Settings → Privacy & Security → Automation → pockagent → ${app.name}.`,
        })
      return
    }
    done()
    await attachFromApp(cameFrom, chatId)
  }
  const Icon = offer.icon
  return (
    // One pill, its persona and × inside it rather than loose beside it, grey under the pointer as
    // buttons are, not red (the review of Liam's UI changes).
    <div className="mx-auto mb-2 flex max-w-reading">
      <div className="flex min-w-0 items-center gap-0.5 rounded-full border bg-card pr-1 has-[[data-take]:hover]:bg-muted">
        <button
          type="button"
          data-take
          onClick={() => void take()}
          title={offer.title}
          className="flex min-w-0 items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2.5 text-xs"
        >
          <Icon className="size-3.5 shrink-0 text-brand" />
          <span className="shrink-0">{cameFrom.app.name}</span>
          <span className="truncate text-muted-foreground">{offer.label}</span>
          <PlusIcon className="size-3.5 shrink-0" />
        </button>
        <AppPersona app={cameFrom.app} />
        <button
          type="button"
          aria-label={`Dismiss ${cameFrom.app.name}`}
          title={`Dismiss ${cameFrom.app.name}`}
          className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
          onClick={done}
        >
          <XIcon className="size-3" />
        </button>
      </div>
    </div>
  )
}

/**
 * Which persona new chats from this app start with (10.2): set here as on the persona in Settings,
 * where an app is one persona's at most.
 */
function AppPersona({ app }: { app: CameFrom['app'] }) {
  const personas = useStore((s) => s.personas)
  if (personas.length === 0) return null
  const current = personaForApp(personas, app.bundleId)
  const choose = (id: string): void => {
    const next = personas.find((p) => p.id === id)
    // Giving it to a persona takes it from the one it had (the store sees to that).
    if (next)
      reportErrors(api.personas.update(next.id, { apps: [...next.apps, { bundleId: app.bundleId, name: app.name }] }))
    else if (current)
      reportErrors(api.personas.update(current.id, { apps: current.apps.filter((a) => a.bundleId !== app.bundleId) }))
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Persona for ${app.name}`}
          title={current ? `New chats from ${app.name} start as ${current.name}` : `Pick a persona for ${app.name}`}
          className="rounded-full p-1 text-muted-foreground hover:bg-muted active:bg-pressed"
        >
          <UserRoundIcon className="size-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>New chats from {app.name}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current?.id ?? ''} onValueChange={choose}>
          <DropdownMenuRadioItem value="">Settings’ persona</DropdownMenuRadioItem>
          {personas.map((persona) => (
            <DropdownMenuRadioItem key={persona.id} value={persona.id}>
              Always {persona.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What the chip says and does, in words, or null for an app that offers only its name. */
function describe({ app, tab, files }: CameFrom): { icon: typeof GlobeIcon; label: string; title: string } | null {
  if (tab === 'ask')
    return { icon: GlobeIcon, label: 'Show its tab', title: `macOS asks whether pockagent may read ${app.name}’s tab` }
  if (tab) return { icon: GlobeIcon, label: tab.title || siteOf(tab.url), title: `Attach ${tab.url}` }
  if (files === 'ask')
    return {
      icon: FolderIcon,
      label: 'Show selected files',
      title: 'macOS asks whether pockagent may read Finder’s selection',
    }
  if (!files) return null
  const name = files[0]!.split('/').pop() ?? files[0]!
  return {
    icon: FolderIcon,
    label: files.length === 1 ? name : `${files.length} items`,
    title: files.join('\n'),
  }
}
