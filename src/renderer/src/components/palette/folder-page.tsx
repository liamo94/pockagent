import { useEffect, useState } from 'react'
import { CheckIcon, FolderCogIcon, FolderIcon, FolderPlusIcon, FolderSearchIcon, FolderXIcon } from 'lucide-react'
import { currentFolder } from '@shared/command-context'
import { folderName, looksLikePath, shortPath } from '@shared/folders'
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
 * Link folder… (8.1): the chat's working folder, from the folders you and Claude Code and Codex
 * used lately, a path typed the way `cd` takes one (`~/dev/x`, `../mangle`, from the chat's folder),
 * or macOS's folder dialog.
 */
export function FolderPage({ query, close }: PageProps) {
  const home = useStore((s) => s.home)
  const linked = useStore(currentFolder)
  const project = useStore((s) => projectOf(linked, s.projects))
  const editProject = useStore((s) => s.editProject)
  const setFolder = useStore((s) => s.setFolder)
  const addPick = useStore((s) => s.addPick)
  const rank = usePickRank()
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    void api.folders.recent().then(setRecent, () => setRecent([]))
  }, [])
  const typed = looksLikePath(query) ? query.trim() : null
  const found = useFoundFolder(typed, linked)

  const link = (path: string): void =>
    close(() => {
      addPick(pickKey.folder(path))
      reportErrors(setFolder(path))
    })
  const choose = (): void =>
    close(() => reportErrors(api.folders.pick().then((path) => (path ? setFolder(path) : undefined))))
  const words = (path: string): string => `${folderName(path)}\n${shortPath(path, home)}`
  const folders = fuzzySort(
    [...(linked ? [linked] : []), ...recent.filter((path) => path !== linked)],
    query,
    words,
    // The linked folder stays first before you type; picks only break ties once you do.
    query.trim() ? (path) => rank(pickKey.folder(path)) : undefined,
  )

  return (
    <>
      {typed && found !== undefined && (
        <CommandGroup heading="Go to">
          {found ? (
            <CommandItem value={`folder-typed:${found}`} onSelect={() => link(found)}>
              <FolderIcon />
              <span className="truncate">Link {shortPath(found, home)}</span>
            </CommandItem>
          ) : (
            <CommandItem value="folder-typed:none" disabled>
              <FolderXIcon />
              <span className="truncate">No folder at {typed}</span>
            </CommandItem>
          )}
        </CommandGroup>
      )}
      {folders.length > 0 && (
        <CommandGroup heading="Recent folders">
          {folders.map((path) => (
            <CommandItem
              key={path}
              value={`folder:${path}`}
              onSelect={() => (path === linked ? close(() => {}) : link(path))}
            >
              <FolderIcon />
              <div className="min-w-0 flex-1">
                <div className="truncate">{folderName(path)}</div>
                <div className="truncate text-xs text-muted-foreground">{shortPath(path, home)}</div>
              </div>
              {path === linked && <CheckIcon className="text-brand" />}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      <CommandGroup heading="Folder">
        {fuzzyScore(query, 'Choose a folder… Finder browse') !== null && (
          <CommandItem value="folder-choose" onSelect={choose}>
            <FolderSearchIcon />
            Choose a folder…
          </CommandItem>
        )}
        {linked && project?.folder !== linked && fuzzyScore(query, 'Make folder a project') !== null && (
          <CommandItem value="folder-project" onSelect={() => close(() => reportErrors(makeProject(linked)))}>
            <FolderPlusIcon />
            Make {folderName(linked)} a project…
          </CommandItem>
        )}
        {project && fuzzyScore(query, 'Project settings') !== null && (
          <CommandItem value="folder-project-settings" onSelect={() => close(() => editProject(project.id))}>
            <FolderCogIcon />
            Project settings: {project.name}…
          </CommandItem>
        )}
        {linked && fuzzyScore(query, 'Unlink folder') !== null && (
          <CommandItem value="folder-unlink" onSelect={() => close(() => reportErrors(setFolder(null)))}>
            <FolderXIcon />
            Unlink {folderName(linked)}
          </CommandItem>
        )}
      </CommandGroup>
    </>
  )
}

/**
 * The folder a typed path names, from the chat's folder (`from`): its full path, null when there's
 * no folder there, or undefined until main has looked.
 */
function useFoundFolder(typed: string | null, from: string | null): string | null | undefined {
  const [found, setFound] = useState<{ typed: string; path: string | null } | null>(null)
  useEffect(() => {
    if (!typed) return
    let current = true
    void api.folders.find(typed, from).then(
      (path) => current && setFound({ typed, path }),
      () => current && setFound({ typed, path: null }),
    )
    return () => {
      current = false
    }
  }, [typed, from])
  return typed && found?.typed === typed ? found.path : undefined
}
