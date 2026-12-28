import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowDownToLineIcon,
  CheckIcon,
  CloudIcon,
  GitBranchIcon,
  GitBranchPlusIcon,
  LoaderCircleIcon,
} from 'lucide-react'
import { currentFilesFolder } from '@shared/command-context'
import { folderName, shortPath } from '@shared/folders'
import { shortAgo } from '@shared/format'
import { fuzzySort } from '@shared/fuzzy'
import { branchNameProblem, type BranchRef } from '@shared/git'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api } from '@/lib/api'
import { pullFolder, refreshGit, useGit } from '@/lib/git'
import { useStore } from '@/lib/store'
import { Matched } from './matched'
import type { PageProps } from './pages'

/**
 * ⌘K's Switch branch… (Liam): the linked folder's branches, the current one first, then ones only
 * on the remote, which switching to makes a local branch of. Pull is at the top when the branch has
 * an upstream, and what you type that isn't a branch can be made one. Opening it fetches, so "to
 * pull" is up to date by the time you've read the list.
 */
export function BranchPage({ query, close }: PageProps) {
  const folder = useStore(currentFilesFolder)
  const home = useStore((s) => s.home)
  const status = useGit((s) => (s.folder === folder ? s.status : null))
  // `error`: git couldn't list them, which isn't the same as there being no repo.
  const [branches, setBranches] = useState<{ folder: string; list: BranchRef[]; error?: string } | null>(null)
  // The folder fetched for: until then, "Fetching…".
  const [fetched, setFetched] = useState<string | null>(null)
  const fetching = fetched !== folder
  useEffect(() => {
    if (!folder) return
    let current = true
    const load = async (): Promise<void> => {
      const found = await api.folders.branches(folder).then(
        (list) => ({ list }),
        (error: Error) => ({ list: [], error: error.message }),
      )
      if (current) setBranches({ folder, ...found })
    }
    void load()
    // Quietly: offline, or a remote that wants a password, leaves the list as it was.
    void api.folders
      .fetch(folder)
      .then(
        () => Promise.all([load(), refreshGit(folder)]),
        () => {},
      )
      .finally(() => current && setFetched(folder))
    return () => {
      current = false
    }
  }, [folder])
  if (!folder) return null
  const heading = `Branches in ${folderName(folder)}`
  if (branches?.folder !== folder)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="branch-loading:" disabled>
          <LoaderCircleIcon className="animate-spin" /> Reading the repo…
        </CommandItem>
      </CommandGroup>
    )
  if (!branches.list.length)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="branch-none:" disabled>
          <GitBranchIcon />
          <span className="truncate">{branches.error ?? `${folderName(folder)} isn’t in a git repo.`}</span>
        </CommandItem>
      </CommandGroup>
    )

  const typed = query.trim()
  const shown = fuzzySort(branches.list, typed, (b) => b.name)
  const local = shown.filter((b) => !b.remote)
  const remote = shown.filter((b) => b.remote)
  // A remote's branch is the same name without its remote: `origin/team/x` is `team/x`, not `x`.
  const exists = branches.list.some((b) => (b.remote ? b.name.slice(b.name.indexOf('/') + 1) : b.name) === typed)
  const canMake = typed && !exists && !branchNameProblem(typed)
  const pull = status?.branch && status.upstream ? status : null
  const pullMatches = pull && (!typed || 'pull'.startsWith(typed.toLowerCase()))

  const switchTo = (branch: BranchRef): void =>
    close(() => {
      const id = toast.loading(`Switching to ${branch.name}…`)
      void api.folders
        .switchBranch(folder, branch)
        .then(
          () =>
            toast.success(
              `Switched to ${branch.remote ? branch.name.slice(branch.name.indexOf('/') + 1) : branch.name}.`,
              { id },
            ),
          (error: Error) => toast.error(error.message, { id }),
        )
        .finally(() => void refreshGit(folder, { pr: true }))
    })

  const make = (): void =>
    close(() => {
      void api.folders
        .newBranch(folder, typed)
        .then(
          () => toast.success(`Made ${typed} and switched to it.`),
          (error: Error) => toast.error(error.message),
        )
        .finally(() => void refreshGit(folder, { pr: true }))
    })

  const row = (branch: BranchRef) => (
    <CommandItem
      key={branch.name}
      value={`branch:${branch.name}`}
      disabled={branch.current || !!branch.elsewhere}
      onSelect={() => switchTo(branch)}
    >
      {branch.current ? <CheckIcon /> : branch.remote ? <CloudIcon /> : <GitBranchIcon />}
      <span className="min-w-0 truncate">
        <Matched text={branch.name} query={typed} />
      </span>
      <span className="ml-auto shrink-0 pl-2 text-2xs text-muted-foreground">
        {branch.elsewhere
          ? `open in ${shortPath(branch.elsewhere, home)}`
          : branch.current
            ? 'current'
            : shortAgo(branch.at)}
      </span>
    </CommandItem>
  )

  return (
    <>
      {(pullMatches || canMake) && (
        <CommandGroup heading={heading}>
          {pullMatches && (
            <CommandItem value="branch-pull:" onSelect={() => close(() => void pullFolder(folder))}>
              <ArrowDownToLineIcon />
              <span className="min-w-0 truncate">
                Pull from {pull.upstream}
                {pull.behind ? ` (${pull.behind} new commit${pull.behind === 1 ? '' : 's'})` : ''}
              </span>
            </CommandItem>
          )}
          {canMake && (
            <CommandItem value={`branch-new:${typed}`} onSelect={make}>
              <GitBranchPlusIcon />
              <span className="min-w-0 truncate">New branch “{typed}”</span>
            </CommandItem>
          )}
        </CommandGroup>
      )}
      {local.length > 0 && (
        <CommandGroup heading={pullMatches || canMake ? 'Branches' : heading}>{local.map(row)}</CommandGroup>
      )}
      {remote.length > 0 && <CommandGroup heading="Only on the remote">{remote.map(row)}</CommandGroup>}
      {fetching && !typed && (
        <CommandGroup>
          <CommandItem value="branch-fetching:" disabled>
            <LoaderCircleIcon className="animate-spin" /> Fetching…
          </CommandItem>
        </CommandGroup>
      )}
    </>
  )
}
