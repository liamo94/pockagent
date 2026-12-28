import { useEffect, useState } from 'react'
import {
  CircleDotIcon,
  FolderGit2Icon,
  FolderIcon,
  GitBranchIcon,
  GitPullRequestCreateIcon,
  GitPullRequestIcon,
  LoaderCircleIcon,
  PlayIcon,
  type LucideIcon,
} from 'lucide-react'
import { currentFilesFolder } from '@shared/command-context'
import { folderName } from '@shared/folders'
import { fuzzySort } from '@shared/fuzzy'
import {
  githubLinks,
  onPushedBranch,
  type GitHubLinkKind,
  type GitHubPlace,
  type PullRequestInfo,
} from '@shared/github'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { Matched } from './matched'
import type { PageProps } from './pages'

const ICONS: Record<GitHubLinkKind, LucideIcon> = {
  repo: FolderGit2Icon,
  folder: FolderIcon,
  branch: GitBranchIcon,
  'pull-request': GitPullRequestIcon,
  'new-pull-request': GitPullRequestCreateIcon,
  pulls: GitPullRequestIcon,
  issues: CircleDotIcon,
  actions: PlayIcon,
}

/** What's known: undefined while git is asked, null outside a repo on GitHub. */
type Found = { folder: string; place: GitHubPlace | null; pr?: PullRequestInfo | null }

/**
 * ⌘K's "Open on GitHub…": the linked folder's repo, its branch and the branch's pull request (or a
 * new one), and the repo's pull requests, issues and Actions. git answers at once; the pull request
 * waits on `gh`, so its row comes in after.
 */
export function GitHubPage({ query, close }: PageProps) {
  const folder = useStore(currentFilesFolder)
  const [found, setFound] = useState<Found | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    void (async () => {
      const place = await api.folders.github(folder).catch(() => null)
      if (!current) return
      setFound({ folder, place })
      if (!place || !onPushedBranch(place)) return
      const pr = (await api.folders.pullRequest(folder).catch(() => null))?.pr ?? null
      if (current) setFound({ folder, place, pr })
    })()
    return () => {
      current = false
    }
  }, [folder])
  if (!folder) return null
  const heading = `${folderName(folder)} on GitHub`
  if (found?.folder !== folder)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="github:loading" disabled>
          <LoaderCircleIcon className="animate-spin" /> Reading the repo…
        </CommandItem>
      </CommandGroup>
    )
  if (!found.place)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="github:none" disabled>
          <FolderGit2Icon />
          <span className="truncate">{folderName(folder)} isn’t in a git repo with a GitHub remote.</span>
        </CommandItem>
      </CommandGroup>
    )
  const waiting = found.pr === undefined && onPushedBranch(found.place)
  // A branch only here: its page and a pull request for it aren't on GitHub yet.
  const unpushed = !found.place.pushed && !!found.place.branch && found.place.branch !== found.place.base
  // Until `gh` has said, there's no knowing whether the branch has a pull request or needs one.
  const links = githubLinks(found.place, found.pr ?? null).filter((l) => !(waiting && l.kind === 'new-pull-request'))
  const shown = fuzzySort(links, query, (l) => l.label)
  return (
    <CommandGroup heading={heading}>
      {shown.map((link) => {
        const Icon = ICONS[link.kind]
        return (
          <CommandItem
            key={link.kind}
            value={`github:${link.kind}`}
            onSelect={() => close(() => reportErrors(api.window.openLink(link.url)))}
          >
            <Icon />
            <span className="min-w-0 truncate">
              <Matched text={link.label} query={query} />
            </span>
          </CommandItem>
        )
      })}
      {unpushed && !query && (
        <CommandItem value="github:unpushed" disabled>
          <GitBranchIcon />
          <span className="truncate">
            {found.place.branch} isn’t on GitHub yet: push it for its page and a pull request.
          </span>
        </CommandItem>
      )}
      {waiting && !query && (
        <CommandItem value="github:pr-loading" disabled>
          <LoaderCircleIcon className="animate-spin" /> Looking for {found.place.branch}’s pull request…
        </CommandItem>
      )}
    </CommandGroup>
  )
}
