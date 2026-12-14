import { AppWindowIcon, FolderIcon, GlobeIcon, PlusIcon, UserRoundIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { appText, type CameFrom } from '@shared/came-from'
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
import { addAudio, addLink, addVideo } from '@/lib/attach'
import { attachPath } from '@/lib/folders'
import { addToDraft, draftAttachment, useStore } from '@/lib/store'

/**
 * Where you came from (10.1): a chip beside the clipboard's offering what the app you opened
 * pockagent from has. A browser's tab attaches as its page, Finder's selection as its files, any
 * other app as a line telling the model you're in it. Until macOS has let pockagent read a browser
 * or Finder, the chip offers to, and clicking lets macOS ask.
 */
export function CameFromChip({ chatId }: { chatId: string | null }) {
  const cameFrom = useStore((s) => s.cameFrom)
  const on = useStore((s) => s.settings?.cameFromChip ?? 'show') === 'show'
  const setCameFrom = useStore((s) => s.setCameFrom)
  const focusComposer = useStore((s) => s.focusComposer)
  if (!cameFrom || !on) return null
  const offer = describe(cameFrom)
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
      if (!now || now.tab === 'ask' || now.files === 'ask' || (!now.tab && !now.files))
        toast(`pockagent can’t read ${app.name}`, {
          description: `Allow it in System Settings → Privacy & Security → Automation → pockagent → ${app.name}.`,
        })
      return
    }
    done()
    if (tab) {
      void addLink(tab.url, chatId)
      return
    }
    if (files) {
      for (const path of files) {
        try {
          const found = await attachPath(path, chatId)
          if (found && 'audio' in found) void addAudio(found.audio, chatId)
          else if (found && 'video' in found) void addVideo(found.video, chatId)
        } catch (error) {
          toast.error((error as Error).message)
        }
      }
      return
    }
    addToDraft(
      chatId,
      draftAttachment({
        kind: 'app',
        name: app.name,
        mediaType: 'text/plain',
        data: new TextEncoder().encode(app.bundleId),
      }),
    )
  }
  const Icon = offer.icon
  return (
    <div className="mx-auto mb-2 flex max-w-3xl items-center gap-1.5">
      <button
        type="button"
        onClick={() => void take()}
        title={offer.title}
        className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-teal"
      >
        <Icon className="size-3.5 shrink-0 text-teal" />
        <span className="shrink-0">{cameFrom.app.name}</span>
        <span className="truncate text-muted-foreground">{offer.label}</span>
        <PlusIcon className="size-3.5 shrink-0" />
      </button>
      <AppPersona app={cameFrom.app} />
      <button
        type="button"
        aria-label={`Dismiss ${cameFrom.app.name}`}
        className="rounded-full p-1 text-muted-foreground hover:bg-muted"
        onClick={done}
      >
        <XIcon className="size-3" />
      </button>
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
          className="rounded-full p-1 text-muted-foreground hover:bg-muted"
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

/** What the chip says and does, in words. */
function describe({ app, tab, files }: CameFrom): { icon: typeof GlobeIcon; label: string; title: string } {
  if (tab === 'ask')
    return { icon: GlobeIcon, label: 'Show its tab', title: `macOS asks whether pockagent may read ${app.name}’s tab` }
  if (tab) return { icon: GlobeIcon, label: tab.title || siteOf(tab.url), title: `Attach ${tab.url}` }
  if (files === 'ask')
    return {
      icon: FolderIcon,
      label: 'Show selected files',
      title: 'macOS asks whether pockagent may read Finder’s selection',
    }
  if (files) {
    const name = files[0]!.split('/').pop() ?? files[0]!
    return {
      icon: FolderIcon,
      label: files.length === 1 ? name : `${files.length} items`,
      title: files.join('\n'),
    }
  }
  return { icon: AppWindowIcon, label: 'Tell the model', title: `Adds “${appText(app.name)}” to your message` }
}
