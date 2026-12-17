import { useEffect, useState } from 'react'
import {
  CheckIcon,
  ChevronRightIcon,
  FolderCogIcon,
  FolderIcon,
  FolderPlusIcon,
  FolderSearchIcon,
  FolderXIcon,
  LinkIcon,
} from 'lucide-react'
import { currentFolder } from '@shared/command-context'
import { browsePath, folderAbove, folderName, inHiddenFolder, looksLikePath, shortPath } from '@shared/folders'
import { pickKey } from '@shared/frecency'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { projectOf } from '@shared/projects'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { makeProject } from '@/lib/projects'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

/**
 * How many recent folders it lists: the few you go back to, not every one you've used. Three in the
 * small window, so the folder you're in shows below them without scrolling.
 */
const RECENT = { small: 3, expanded: 5 }
/**
 * Its rows are a line each, closer together than ⌘K's (Liam's list: T3 Code's are). Important, as
 * the dialog sets every row's padding itself (ui/command.tsx).
 */
const ROW = 'py-1.5!'

/**
 * Link folder… (8.1), as a folder browser (Liam's list, after T3 Code's). The search holds a path,
 * from the chat's folder's parent or `~/`, and lists the folders in it, picked by what's typed
 * after the last `/`. ↩ goes into one, ⌘↩ links it, ⌫ at a `/` goes up, and the top row links the
 * folder you're in. Before you type, your recent folders come first, leaving out those in hidden
 * folders (Claude Code's and T3 Code's worktrees). Without a path, what's typed searches them.
 */
export function FolderPage({ query, setQuery, close }: PageProps) {
  const home = useStore((s) => s.home)
  const expanded = useStore((s) => s.expanded)
  const linked = useStore(currentFolder)
  const project = useStore((s) => projectOf(linked, s.projects))
  const editProject = useStore((s) => s.editProject)
  const setFolder = useStore((s) => s.setFolder)
  const addPick = useStore((s) => s.addPick)
  const rank = usePickRank()
  const [start] = useState(() => (linked ? `${shortPath(folderAbove(linked, home), home)}` : '~/'))
  // Null until main has answered, so the first row highlighted is a real one (below).
  const [recent, setRecent] = useState<string[] | null>(null)
  useEffect(() => {
    void api.folders.recent().then(
      (all) => setRecent(all.filter((path) => !inHiddenFolder(path))),
      () => setRecent([]),
    )
  }, [])
  // It opens where you'd browse from, unless something was typed to open it.
  useEffect(() => {
    if (!query) setQuery(start)
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const browsing = looksLikePath(query)
  const { dir, filter } = browsePath(query)
  const here = useBrowse(browsing ? dir : null, linked)

  const link = (path: string): void =>
    close(() => {
      addPick(pickKey.folder(path))
      reportErrors(setFolder(path))
    })
  const into = (name: string): void => setQuery(`${dir}${name}/`)
  const choose = (): void =>
    close(() => reportErrors(api.folders.pick().then((path) => (path ? setFolder(path) : undefined))))

  // ⌘↩ links the highlighted folder rather than going into it; ⌫ at a `/` goes up a folder.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const highlighted = document.querySelector('[cmdk-item][data-selected="true"]')?.getAttribute('data-value')
      const folder = highlighted?.match(/^folder-(?:into|recent):(.*)$/)?.[1]
      if (e.key === 'Enter' && e.metaKey && folder) {
        e.preventDefault()
        e.stopPropagation()
        link(folder)
      } else if (e.key === 'Backspace' && browsing && !filter && query !== '/' && !e.metaKey && !e.altKey) {
        const field = e.target instanceof HTMLInputElement ? e.target : null
        if (!field || field.selectionStart !== field.value.length || field.selectionEnd !== field.value.length) return
        e.preventDefault()
        e.stopPropagation()
        setQuery(folderAbove(dir, home))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  const showRecent = !browsing || (query === start && !filter)
  // Nothing until the recent folders and the folder you're in have come: ⌘K highlights the first row
  // that shows, and it would stay on Choose in Finder… as the rest came in.
  if (recent === null || (browsing && here === undefined)) return null
  const recentShown = fuzzySort(
    recent,
    browsing ? '' : query,
    (path) => `${folderName(path)}\n${shortPath(path, home)}`,
    !browsing && query.trim() ? (path) => rank(pickKey.folder(path)) : undefined,
  ).slice(0, expanded ? RECENT.expanded : RECENT.small)
  // Hidden folders only once you type a `.`.
  const inside = here
    ? fuzzySort(
        here.folders.filter((name) => filter.startsWith('.') || !name.startsWith('.')),
        filter,
        (name) => name,
      )
    : []
  const untouched = browsing && !filter
  const where = here && (here.path === home ? 'In your home folder' : `In ${folderName(here.path)}`)

  return (
    <>
      {/* Where you are, for VoiceOver, as ↩ and ⌫ move you (the list changes all at once). */}
      <div aria-live="polite" className="sr-only">
        {where && `${where}, ${inside.length} folder${inside.length === 1 ? '' : 's'}`}
      </div>
      {showRecent && recentShown.length > 0 && (
        <CommandGroup heading="Recent">
          {/* ↩ goes into a recent folder too, and ⌘↩ links it, as everywhere on the page. */}
          {recentShown.map((path) => (
            <CommandItem
              key={path}
              value={`folder-recent:${path}`}
              onSelect={() => setQuery(`${shortPath(path, home)}/`)}
              className={ROW}
            >
              <FolderIcon />
              <span className="shrink-0">{folderName(path)}</span>
              <span className="ml-auto min-w-0 truncate pl-3 text-xs text-muted-foreground">
                {shortPath(path.replace(/\/[^/]+\/?$/, ''), home)}
              </span>
              {path === linked ? (
                <CheckIcon className="text-foreground" />
              ) : (
                <ChevronRightIcon className="text-muted-foreground" />
              )}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {browsing && here && (
        <CommandGroup heading={where}>
          {untouched && (
            <CommandItem value={`folder-here:${here.path}`} onSelect={() => link(here.path)} className={ROW}>
              <LinkIcon />
              <span className="truncate">
                {here.path === linked ? 'Linked: ' : 'Link this folder: '}
                {shortPath(here.path, home)}
              </span>
              {here.path === linked && <CheckIcon className="text-foreground" />}
            </CommandItem>
          )}
          {inside.map((name) => (
            <CommandItem
              key={name}
              value={`folder-into:${joinPath(here.path, name)}`}
              onSelect={() => into(name)}
              className={ROW}
            >
              <FolderIcon />
              <span className="truncate">{name}</span>
              <ChevronRightIcon className="ml-auto text-muted-foreground" />
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {browsing && here === null && (
        <CommandGroup heading="Go to">
          <CommandItem value="folder-typed:none" disabled>
            <FolderXIcon />
            <span className="truncate">No folder at {dir}</span>
          </CommandItem>
        </CommandGroup>
      )}
      <CommandGroup>
        {fuzzyScore(browsing ? '' : query, 'Choose in Finder… browse') !== null && (
          <CommandItem value="folder-choose" onSelect={choose}>
            <FolderSearchIcon />
            Choose in Finder…
          </CommandItem>
        )}
        {untouched || !browsing ? (
          <>
            {linked && project?.folder !== linked && fuzzyScore(browsing ? '' : query, 'Make folder a project') !== null && (
              <CommandItem value="folder-project" onSelect={() => close(() => reportErrors(makeProject(linked)))}>
                <FolderPlusIcon />
                Make {folderName(linked)} a project…
              </CommandItem>
            )}
            {project && fuzzyScore(browsing ? '' : query, 'Project settings') !== null && (
              <CommandItem value="folder-project-settings" onSelect={() => close(() => editProject(project.id))}>
                <FolderCogIcon />
                Project settings: {project.name}…
              </CommandItem>
            )}
            {linked && fuzzyScore(browsing ? '' : query, 'Unlink folder') !== null && (
              <CommandItem value="folder-unlink" onSelect={() => close(() => reportErrors(setFolder(null)))}>
                <FolderXIcon />
                Unlink {folderName(linked)}
              </CommandItem>
            )}
          </>
        ) : null}
      </CommandGroup>
    </>
  )
}

const joinPath = (dir: string, name: string): string => `${dir.replace(/\/+$/, '')}/${name}`

/**
 * The folder `dir` names, from the chat's folder (`from`), and the folders in it: undefined until
 * main has looked, null when there's no folder there. The last answer stays while the next comes,
 * so the list doesn't flicker as you type.
 */
function useBrowse(
  dir: string | null,
  from: string | null,
): { path: string; folders: string[] } | null | undefined {
  const [found, setFound] = useState<{ dir: string; at: { path: string; folders: string[] } | null } | null>(null)
  useEffect(() => {
    if (dir === null) return
    let current = true
    void api.folders.browse(dir || '~/', from).then(
      (at) => current && setFound({ dir, at }),
      () => current && setFound({ dir, at: null }),
    )
    return () => {
      current = false
    }
  }, [dir, from])
  if (dir === null || !found) return undefined
  return found.at
}
