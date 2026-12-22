import { useEffect, useState } from 'react'
import { FolderIcon, LoaderCircleIcon } from 'lucide-react'
import { currentFolder } from '@shared/command-context'
import { folderName } from '@shared/folders'
import type { MentionItem } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { addAudio, addVideo } from '@/lib/attach'
import { attachPath } from '@/lib/folders'
import { useStore } from '@/lib/store'
import { FileIcon } from '../FileIcon'
import type { PageProps } from './pages'

/** A row's value: what it is, then its path as the `@` menu gives it. */
const FILE = 'file:'
const DIR = 'file-dir:'

/** The highlighted row's file, when it's a file. */
const highlightedFile = (): string | null => {
  // Not a row from the last search, which can't be picked (below).
  const value =
    document
      .querySelector('[cmdk-item][data-selected="true"]:not([data-disabled="true"])')
      ?.getAttribute('data-value') ?? ''
  return value.startsWith(FILE) ? value.slice(FILE.length) : null
}

/** Attaches a file to the chat's draft, as `@path` would. Audio and video go through their own steps. */
async function attach(path: string): Promise<void> {
  const { currentChatId: to, focusComposer } = useStore.getState()
  const found = await attachPath(path, to)
  if (!found) throw new Error(`${path} isn’t there any more.`)
  if ('audio' in found) await addAudio(found.audio, to)
  else if ('video' in found) await addVideo(found.video, to)
  focusComposer()
}

/**
 * ⌘K's "Find file in folder…" (⌘P, as in an editor): the linked folder's files, searched as the
 * `@` menu searches them (core/folders/mention-search.ts), following .gitignore. ↩ opens one in the
 * editor Settings picks (main/editor.ts: never run), ⌘↩ attaches it, ⌘Y shows it in Quick Look; ↩
 * on a folder goes into it.
 */
export function FilesPage({ query, setQuery, close, select }: PageProps) {
  const folder = useStore(currentFolder)
  const [found, setFound] = useState<{ query: string; items: MentionItem[] } | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    void api.folders.mentions(query, folder).then(
      (items) => current && setFound({ query, items: items.filter((i) => !i.chat) }),
      () => current && setFound({ query, items: [] }),
    )
    return () => {
      current = false
    }
  }, [query, folder])
  // A new search's best match is highlighted, not a row the last one had highlighted that's still
  // listed further down: ↩ opens what you just searched for.
  useEffect(() => {
    const first = found?.items[0]
    if (first) select?.(`${first.dir ? DIR : FILE}${first.path}`)
    // Only as results come in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const path = highlightedFile()
      if (!path) return
      if (e.key === 'Enter' && e.metaKey) {
        e.preventDefault()
        e.stopPropagation()
        close(() => reportErrors(attach(path)))
      } else if (e.code === 'KeyY' && e.metaKey) {
        // Quick Look over the window; ⌘K stays, so you can look at the next one.
        e.preventDefault()
        e.stopPropagation()
        reportErrors(api.folders.openFile(path, folder, 'look'))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  if (!folder) return null
  if (!found)
    return (
      <CommandGroup heading={`Files in ${folderName(folder)}`}>
        <CommandItem value="file-loading" disabled>
          <LoaderCircleIcon className="animate-spin" /> Searching {folderName(folder)}…
        </CommandItem>
      </CommandGroup>
    )
  // The last search's rows stay while the next one runs, so the list doesn't flash, but can't be
  // picked: ↩ straight after typing would open what the old search found.
  const stale = found.query !== query
  return (
    <CommandGroup heading={`Files in ${folderName(folder)}`}>
      {found.items.map((item) =>
        item.dir ? (
          <CommandItem
            key={item.path}
            disabled={stale}
            value={`${DIR}${item.path}`}
            onSelect={() => setQuery(`${item.path.replace(/\/$/, '')}/`)}
          >
            <FolderIcon className="text-muted-foreground" />
            <span className="truncate">{item.name}</span>
            <span className="ml-auto truncate text-xs text-muted-foreground">{item.where}</span>
          </CommandItem>
        ) : (
          <CommandItem
            key={item.path}
            disabled={stale}
            value={`${FILE}${item.path}`}
            onSelect={() => close(() => reportErrors(api.folders.openFile(item.path, folder, 'editor')))}
          >
            <FileIcon path={item.path} />
            <span className="truncate">{item.name}</span>
            <span className="ml-auto truncate text-xs text-muted-foreground">{item.where}</span>
          </CommandItem>
        ),
      )}
    </CommandGroup>
  )
}
