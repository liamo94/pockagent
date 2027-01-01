import { useEffect, useState } from 'react'
import { FolderOutputIcon } from 'lucide-react'
import { currentFolder } from '@shared/command-context'
import { folderName } from '@shared/folders'
import { pickKey } from '@shared/frecency'
import { fuzzySort } from '@shared/fuzzy'
import { openInLabel, openInMatches, openInApp, type OpenInChoice } from '@shared/open-in'
import { yourTerminalFirst } from '@shared/terminals'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { useCommandContext } from '@/lib/commands'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'
import { usePickRank } from './picks'
import { Matched } from './matched'

/** How many apps the top level shows for a search. */
const TOP_LEVEL_APPS = 3

/** The last list main gave, so ⌘K shows it straight away while it asks again. */
let known: OpenInChoice[] | null = null

/** The apps on this Mac that can open a folder, or null until main has said. */
function useOpenInApps(): OpenInChoice[] | null {
  const [apps, setApps] = useState(known)
  useEffect(() => {
    let current = true
    void api.folders.openInApps().then(
      (found) => {
        known = found
        if (current) setApps(found)
      },
      () => current && setApps([]),
    )
    return () => {
      current = false
    }
  }, [])
  return apps
}

/** One app's row: its own icon, and the folder opens in it. */
export function AppRow({
  app,
  folder,
  label,
  query,
  close,
}: Pick<PageProps, 'query' | 'close'> & {
  app: OpenInChoice
  folder: string
  label: string
}) {
  const addPick = useStore((s) => s.addPick)
  return (
    <CommandItem
      value={`open-in:${app.id}`}
      onSelect={() =>
        close(() => {
          addPick(pickKey.openIn(app.id))
          reportErrors(api.folders.openIn(folder, app.id))
        })
      }
    >
      {/* As big as the other rows' tiles (styles.css, `.palette`): an app icon is its own tile. */}
      {app.icon ? (
        <img src={app.icon} alt="" className="size-[1.625rem] shrink-0" draggable={false} />
      ) : (
        <FolderOutputIcon />
      )}
      <Matched text={label} query={query} />
    </CommandItem>
  )
}

/**
 * The apps, those you've opened folders in lately first, then editors, Finder and terminals, yours
 * (Settings → Terminal) first of those.
 */
export function useRanked(query: string): OpenInChoice[] | null {
  const apps = useOpenInApps()
  const terminal = useStore((s) => s.settings?.terminal ?? null)
  const rank = usePickRank()
  if (!apps) return null
  const text = (app: OpenInChoice) => `${app.name}\n${openInApp(app.id)?.keywords ?? ''}`
  return fuzzySort(yourTerminalFirst(apps, terminal), query, text, (app) => rank(pickKey.openIn(app.id)))
}

/** ⌘K's "Open folder in…": the chat's folder in an editor, Finder or a terminal on this Mac. */
export function OpenInPage({ query, close }: PageProps) {
  const folder = useStore(currentFolder)
  const apps = useRanked(query)
  if (!folder || !apps) return null
  return (
    <CommandGroup heading={`Open ${folderName(folder)} in`}>
      {apps.map((app) => (
        <AppRow key={app.id} app={app} folder={folder} label={app.name} query={query} close={close} />
      ))}
    </CommandGroup>
  )
}

/**
 * At ⌘K's top level, "Open in VS Code" and the like once the search names an app ("open in vs",
 * "zed", "terminal"), while the chat has a folder: no need to go through Open folder in….
 */
export function OpenInResults({ query, close }: PageProps) {
  // The command's own folder: none while Settings or another view covers the chat.
  const { folder } = useCommandContext()
  const apps = useRanked('')
  if (!folder || !apps) return null
  const shown = apps
    .filter((app) => openInMatches(query, { name: app.name, keywords: openInApp(app.id)?.keywords }))
    .slice(0, TOP_LEVEL_APPS)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading={`Open ${folderName(folder)} in`}>
      {shown.map((app) => (
        <AppRow key={app.id} app={app} folder={folder} label={openInLabel(app)} query={query} close={close} />
      ))}
    </CommandGroup>
  )
}
