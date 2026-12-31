import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  CheckIcon,
  ChevronRightIcon,
  FolderCogIcon,
  FolderIcon,
  FolderPlusIcon,
  FolderSearchIcon,
  FolderXIcon,
  LinkIcon,
  XIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { chatPlace } from '@shared/chat-filter'
import { currentFolder } from '@shared/command-context'
import {
  browsePath,
  earlierFolders,
  folderAbove,
  folderName,
  forgetsWithKeys,
  inHiddenFolder,
  looksLikePath,
  pastedFolderPath,
  shortPath,
} from '@shared/folders'
import { pickKey } from '@shared/frecency'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { canBeProject, projectOf } from '@shared/projects'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { makeProject, openProjectSettings } from '@/lib/projects'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

/**
 * How many recent folders it lists: the few you go back to, not every one you've used. Three in the
 * small window, so the folder you're in shows below them without scrolling.
 */
const RECENT = { small: 3, expanded: 5 }
/** How many folders you've used it lists once you type: what you typed searches all of them. */
const FOUND = 8
/**
 * Its rows are a line each, closer together than ⌘K's (Liam's list: T3 Code's are). Important, as
 * the dialog sets every row's padding itself (ui/command.tsx).
 */
const ROW = 'py-1.5!'

/**
 * Link folder… (8.1), as a folder browser (Liam's list, after T3 Code's). The search holds a path,
 * from the chat's folder's parent or `~/`, and lists the folders in it, picked by what's typed
 * after the last `/`. ↩ or → goes into one, ⌘↩ links it, ⌫ at a `/` goes up, and the top row
 * links the folder you're in. Before you type, your recent folders come first, leaving out those in
 * hidden folders (Claude Code's and T3 Code's worktrees), and one click or ↩ links one: you've been
 * there, so there's nothing to browse (Liam's list), though → still goes in. What's typed, after
 * the path or without one, searches every folder you've used, not just the few shown before you
 * type (Liam: liamo.co, not in the top three, took typing its whole path). A whole path to a folder,
 * typed or pasted, puts Link <folder> on top, so ↩ links it rather than going a level deeper.
 * Below Choose in Finder…, Earlier lists every other folder you've used (Liam's list), so an old
 * project is a scroll away without typing.
 */
export function FolderPage({ query, setQuery, close, select }: PageProps) {
  const home = useStore((s) => s.home)
  const expanded = useStore((s) => s.expanded)
  const linked = useStore(currentFolder)
  const projects = useStore((s) => s.projects)
  const project = projectOf(linked, projects)
  const setFolder = useStore((s) => s.setFolder)
  const addPick = useStore((s) => s.addPick)
  const rank = usePickRank()
  const [start] = useState(() => (linked ? `${shortPath(folderAbove(linked, home), home)}` : '~/'))
  // Null until main has answered, so the first row highlighted is a real one (below).
  const [recent, setRecent] = useState<string[] | null>(null)
  useEffect(() => {
    // A worktree comes as its repo, but the chat's own folder stays, worktree or hidden or not.
    void api.folders.recent(linked).then(
      (all) => setRecent(all.filter((path) => path === linked || !inHiddenFolder(path))),
      () => setRecent([]),
    )
  }, [linked])
  // It opens where you'd browse from, unless something was typed to open it.
  useEffect(() => {
    if (!query) setQuery(start)
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A whole path pasted into the search takes its place, cleaned of Terminal's quotes or escapes or
  // file://, so it needn't be cleared first. Only a paste: typing is never rewritten under you.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      if (!(e.target instanceof HTMLInputElement) || !e.target.matches('[cmdk-input]')) return
      const path = pastedFolderPath(e.clipboardData?.getData('text/plain') ?? '')
      if (path === null) return
      e.preventDefault()
      setQuery(path)
    }
    window.addEventListener('paste', onPaste, true)
    return () => window.removeEventListener('paste', onPaste, true)
  }, [setQuery])

  const browsing = looksLikePath(query)
  const { dir, filter } = browsePath(query)
  const { here, loading } = useBrowse(browsing ? dir : null, linked)
  // Once a folder you've gone to has come, its first row is highlighted. While it was coming, the
  // last folder's rows, filtered by what's typed, were often none, so the highlight fell to Choose
  // in Finder… and stayed there: a path typed and ↩ opened Finder.
  const settled = browsing && !loading && here !== undefined ? (here?.path ?? null) : undefined
  // The folder a whole typed path names (`~/dev/app`, no `/` after it), when it's there: its Link
  // row comes first and is highlighted, so ↩ links what you typed rather than going into it (Liam:
  // ↩ "can accidentally go a level deeper than intended"). → or its row below still go in.
  const named =
    browsing && filter && !loading && here
      ? (here.folders.find((name) => name === filter) ??
        here.folders.find((name) => name.toLowerCase() === filter.toLowerCase()))
      : undefined
  const exact = named !== undefined && here ? joinPath(here.path, named) : null
  useEffect(() => {
    if (!exact) return
    const frame = requestAnimationFrame(() => select?.(`folder-here:${exact}`))
    return () => cancelAnimationFrame(frame)
  }, [exact, select])
  useEffect(() => {
    if (settled === undefined) return
    const frame = requestAnimationFrame(() => {
      const first = document.querySelector('[cmdk-list] [cmdk-item]:not([data-disabled="true"])')
      const value = first?.getAttribute('data-value')
      if (value) select?.(value)
    })
    return () => cancelAnimationFrame(frame)
  }, [settled, select])

  const link = (path: string): void =>
    close(() => {
      addPick(pickKey.folder(path))
      reportErrors(setFolder(path))
    })
  // From the folder whose rows you see: while the next folder's are on their way, the last ones stay.
  const into = (path: string): void => setQuery(`${shortPath(path, home)}/`)
  // Out of Recent and Earlier until it's used again (Liam's list: a folder linked by mistake), with an Undo.
  const forget = (path: string): void => {
    // The highlight stays where it was, on the folder that takes its place.
    const rows = (): string[] =>
      [...document.querySelectorAll('[cmdk-item][data-value^="folder-recent:"]')].map(
        (row) => row.getAttribute('data-value') ?? '',
      )
    const at = rows().indexOf(`folder-recent:${path}`)
    setRecent((all) => all && all.filter((p) => p !== path))
    requestAnimationFrame(() => {
      const now = rows()
      const next = at < 0 ? undefined : now[Math.min(at, now.length - 1)]
      if (next) select?.(next)
    })
    reportErrors(
      api.folders.forget(path).then(() =>
        toast(`Forgot ${folderName(path)}`, {
          description: 'It comes back when you use it again.',
          action: {
            label: 'Undo',
            onClick: () =>
              reportErrors(
                api.folders
                  .forget(path, false)
                  .then(() => api.folders.recent())
                  .then((all) => setRecent(all.filter((p) => !inHiddenFolder(p)))),
              ),
          },
        }),
      ),
    )
  }
  const choose = (): void =>
    close(() => reportErrors(api.folders.pick().then((path) => (path ? setFolder(path) : undefined))))

  // ⌘↩ links the highlighted folder rather than going into it, → at the end of the search goes into
  // it (a recent one too), ⌘⌫ forgets a recent one, and ⌫ at a `/` goes up a folder.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const highlighted = document.querySelector('[cmdk-item][data-selected="true"]')?.getAttribute('data-value')
      // A Link row too, for →: a whole path typed puts one on top (`exact`), and → goes in, as on its folder's row.
      const [, kind, folder] = highlighted?.match(/^folder-(into|recent|here):(.*)$/) ?? []
      const field = e.target instanceof HTMLInputElement ? e.target : null
      const atEnd = !field || (field.selectionStart === field.value.length && field.selectionEnd === field.value.length)
      if (e.key === 'Enter' && e.metaKey && kind === 'into' && folder) {
        e.preventDefault()
        e.stopPropagation()
        link(folder)
      } else if (e.key === 'Backspace' && e.metaKey && kind === 'recent' && folder && forgetsWithKeys(query)) {
        e.preventDefault()
        e.stopPropagation()
        forget(folder)
      } else if (e.key === 'ArrowRight' && folder && atEnd && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
        into(folder)
      } else if (e.key === 'Backspace' && browsing && !filter && query !== '/' && !e.metaKey && !e.altKey) {
        if (!field || !atEnd) return
        e.preventDefault()
        e.stopPropagation()
        setQuery(folderAbove(dir, home))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  // After a path, what's typed matches a used folder's name, so typing a path doesn't list every
  // folder under it; without one, its path too.
  const search = browsing ? filter : query.trim()
  const showRecent = !browsing || (query === start && !filter) || filter !== ''
  // Nothing until the recent folders and the folder you're in have come: ⌘K highlights the first row
  // that shows, and it would stay on Choose in Finder… as the rest came in.
  if (recent === null || (browsing && here === undefined)) return null
  const parent = (path: string): string => path.replace(/\/[^/]+\/?$/, '')
  const recentShown = fuzzySort(
    // One in the folder you're browsing is in its list already.
    browsing && filter ? recent.filter((path) => parent(path) !== here?.path) : recent,
    search,
    browsing ? folderName : (path) => `${folderName(path)}\n${shortPath(path, home)}`,
    search ? (path) => rank(pickKey.folder(path)) : undefined,
  ).slice(0, search ? FOUND : expanded ? RECENT.expanded : RECENT.small)
  const earlier = showRecent
    ? earlierFolders(recent, recentShown, search !== '', browsing ? here?.path : undefined)
    : []
  // Hidden folders only once you type a `.`.
  const inside = here
    ? fuzzySort(
        here.folders.filter((name) => filter.startsWith('.') || !name.startsWith('.')),
        filter,
        (name) => name,
      )
    : []
  const untouched = browsing && !filter
  // A typed name no folder here has, but one you've used has, shows that one rather than "No folder
  // in ~ matches"; when a folder here matches too, the folder you're browsing comes first.
  const noMatch = filter !== '' && !loading && inside.length === 0
  const foundElsewhere = showRecent && recentShown.length > 0
  const recentFirst = !(filter && (inside.length > 0 || exact))
  const where = here && (here.path === home ? 'In your home folder' : `In ${folderName(here.path)}`)
  // A folder you've used has its colour, as in the sidebar, ⌘K's chats and the header (Liam's list);
  // one you haven't stays grey.
  const used = new Set(recent)
  const colored = (path: string): CSSProperties | undefined => {
    const color = used.has(path) || path === linked ? chatPlace({ folder: path }, projects)?.color : undefined
    return color === undefined ? undefined : { color: `var(--tag-${color})` }
  }

  // Earlier's rows are Recent's: one click links, → goes in, ⌘⌫ or × forgets.
  const usedRow = (path: string): ReactNode => (
    <CommandItem key={path} value={`folder-recent:${path}`} onSelect={() => link(path)} className={`group ${ROW}`}>
      <FolderIcon style={colored(path)} />
      <span className="shrink-0">{folderName(path)}</span>
      <span className="ml-auto min-w-0 truncate pl-3 text-xs text-muted-foreground">
        {shortPath(parent(path), home)}
      </span>
      {path === linked && <CheckIcon className="text-foreground" />}
      {/* ⌘⌫ from the keyboard; this for the pointer, on the row it's over or the highlighted one. */}
      <button
        type="button"
        // Return here would link the row (cmdk takes it), so Tab skips it: ⌘⌫ is the keyboard's way.
        tabIndex={-1}
        aria-label={`Forget ${folderName(path)}`}
        title="Forget, until you use it again (⌘⌫)"
        onClick={(e) => {
          e.stopPropagation()
          forget(path)
        }}
        className="-mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover:opacity-100 group-data-[selected=true]:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
      >
        <XIcon className="size-3.5" />
      </button>
    </CommandItem>
  )
  const recentGroup = foundElsewhere && <CommandGroup heading="Recent">{recentShown.map(usedRow)}</CommandGroup>

  return (
    <>
      {/* Where you are, for VoiceOver, as ↩ and ⌫ move you (the list changes all at once). */}
      <div aria-live="polite" className="sr-only">
        {where && `${where}, ${inside.length} folder${inside.length === 1 ? '' : 's'}`}
      </div>
      {recentFirst && recentGroup}
      {browsing && here && (untouched || exact || inside.length > 0 || (noMatch && !foundElsewhere)) && (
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
          {exact && (
            <CommandItem value={`folder-here:${exact}`} onSelect={() => link(exact)} className={ROW}>
              <LinkIcon />
              <span className="truncate">
                {exact === linked ? 'Linked: ' : 'Link '}
                {shortPath(exact, home)}
              </span>
              {exact === linked && <CheckIcon className="text-foreground" />}
            </CommandItem>
          )}
          {inside.map((name) => {
            const path = joinPath(here.path, name)
            return (
              <CommandItem key={name} value={`folder-into:${path}`} onSelect={() => into(path)} className={ROW}>
                <FolderIcon style={colored(path)} />
                <span className="truncate">{name}</span>
                {/* The chat's folder, as in Recent, so you can see where you are on the way back to it. */}
                {path === linked && <CheckIcon className="ml-auto text-foreground" />}
                <ChevronRightIcon
                  className={path === linked ? 'text-muted-foreground' : 'ml-auto text-muted-foreground'}
                />
              </CommandItem>
            )
          })}
          {/* Not just the heading over nothing, when what's typed matches none of its folders. */}
          {noMatch && !foundElsewhere && (
            <CommandItem value="folder-typed:no-match" disabled className={ROW}>
              <FolderXIcon />
              <span className="truncate">
                No folder in {folderName(here.path)} matches “{filter}”
              </span>
            </CommandItem>
          )}
        </CommandGroup>
      )}
      {!recentFirst && recentGroup}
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
            {linked &&
              (project || canBeProject(linked, home)) &&
              fuzzyScore(browsing ? '' : query, 'Project settings') !== null && (
                <CommandItem
                  value="folder-project-settings"
                  onSelect={() => close(() => reportErrors(openProjectSettings(linked, project)))}
                >
                  <FolderCogIcon />
                  Project settings: {project?.name ?? folderName(linked)}…
                </CommandItem>
              )}
            {/* A folder inside a project is in it, unless it's made a project of its own. */}
            {linked &&
              project &&
              project.folder !== linked &&
              fuzzyScore(browsing ? '' : query, 'Make its own project') !== null && (
                <CommandItem value="folder-project" onSelect={() => close(() => reportErrors(makeProject(linked)))}>
                  <FolderPlusIcon />
                  Make {folderName(linked)} its own project…
                </CommandItem>
              )}
            {linked && fuzzyScore(browsing ? '' : query, 'Unlink project') !== null && (
              <CommandItem value="folder-unlink" onSelect={() => close(() => reportErrors(setFolder(null)))}>
                <FolderXIcon />
                Unlink {folderName(linked)}
              </CommandItem>
            )}
          </>
        ) : null}
      </CommandGroup>
      {earlier.length > 0 && <CommandGroup heading="Earlier">{earlier.map(usedRow)}</CommandGroup>}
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
): {
  here: { path: string; folders: string[] } | null | undefined
  /** The answer shown is for another folder than `dir`: the next one is on its way. */
  loading: boolean
} {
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
  if (dir === null || !found) return { here: undefined, loading: dir !== null }
  return { here: found.at, loading: found.dir !== dir }
}
