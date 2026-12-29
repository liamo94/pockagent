import {
  CheckIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  type LucideIcon,
} from 'lucide-react'
import { currentChat, currentFilesFolder } from '@shared/command-context'
import { aheadBehind, branchLabel, pullRequestStatus } from '@shared/git'
import type { PullRequestInfo } from '@shared/github'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { Fit, useFit } from '@/lib/bar-fit'
import { runCommand } from '@/lib/commands'
import { useGit, useGitWatch } from '@/lib/git'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

const chip =
  'ml-1.5 flex shrink-0 items-center gap-1 rounded-full border border-foreground/20 px-2 py-0.5 text-2xs text-muted-foreground [app-region:no-drag] hover:bg-muted active:bg-pressed hover:text-foreground'

/**
 * The linked folder's branch, and its pull request when it has one (Liam): beside the folder chip,
 * as Claude Code and T3 Code show them. The branch opens ⌘K's Switch branch…; the pull request
 * opens on GitHub, or, in a stack, lists the stack.
 */
export function GitChips() {
  useGitWatch()
  const folder = useStore(currentFilesFolder)
  const status = useGit((s) => (s.folder === folder ? s.status : null))
  const prs = useGit((s) => (s.folder === folder && s.prBranch === status?.branch ? s.prs : null))
  // A done chat's worktree that was removed (15.3) has no branch checked out to show: the folder's
  // would look like the chat's.
  const removed = useStore((s) => {
    const tree = currentChat(s)?.worktree
    return !!tree && tree !== 'new' && !!tree.removedAt
  })
  if (!folder || !status || removed) return null
  return (
    <>
      <BranchChip />
      {prs && <PullRequestChip pr={prs.pr} stack={prs.stack} />}
    </>
  )
}

function BranchChip() {
  const status = useGit((s) => s.status)!
  const label = branchLabel(status)
  const counts = aheadBehind(status)
  const changed = status.changed ? `\n${status.changed} changed file${status.changed === 1 ? '' : 's'}` : ''
  const tracking = status.upstream ? ` tracking ${status.upstream}` : ''
  const tip = `On ${label}${tracking}${counts ? `: ${counts}` : ''}${changed}\nClick to switch branch or pull`
  // Its name gives way in steps (Fit), with the title gone, then with the other chips' words.
  const short = useFit(Fit.shortBranch)
  const shorter = useFit(Fit.shorterBranch)
  const icon = useFit(Fit.branchIcon)
  return (
    <button
      type="button"
      aria-label={`Branch: ${label}${counts ? `, ${counts}` : ''}`}
      title={tip}
      onClick={() => runCommand('switch-branch')}
      // A short name like `main` keeps its own width: a floor on it was empty space (Liam: "why is
      // the chip so long?").
      className={cn(
        chip,
        !icon && short && label.length > 8 && 'shrink overflow-hidden',
        !icon && short && !shorter && label.length > 8 && 'min-w-24',
      )}
    >
      <GitBranchIcon className="size-3 shrink-0" />
      {/* Hidden, not left out, at the icon step: useBarFit counts the words to see what changed. */}
      <span
        data-fit-min={shorter && !icon ? 28 : undefined}
        className={cn('min-w-0 max-w-28 truncate', icon && 'sr-only')}
      >
        {label}
      </span>
      {status.behind > 0 && <span className={cn('shrink-0 tabular-nums', icon && 'sr-only')}>↓{status.behind}</span>}
      {status.ahead > 0 && <span className={cn('shrink-0 tabular-nums', icon && 'sr-only')}>↑{status.ahead}</span>}
    </button>
  )
}

/** GitHub's icons and colours for a pull request: green open, grey draft, purple merged, red closed. */
function look(pr: PullRequestInfo): { Icon: LucideIcon; color: string } {
  if (pr.state === 'MERGED') return { Icon: GitMergeIcon, color: 'var(--tag-4)' }
  if (pr.state === 'CLOSED') return { Icon: GitPullRequestClosedIcon, color: 'var(--tag-0)' }
  if (pr.draft) return { Icon: GitPullRequestDraftIcon, color: 'currentColor' }
  return { Icon: GitPullRequestIcon, color: 'var(--tag-2)' }
}

const CHECK_COLOURS = { passing: 'var(--tag-2)', failing: 'var(--tag-0)', pending: 'var(--tag-3)' } as const

function Checks({ pr }: { pr: PullRequestInfo }) {
  if (pr.state !== 'OPEN' || !pr.checks) return null
  return (
    <span
      aria-hidden
      className={cn('size-1.5 shrink-0 rounded-full', pr.checks === 'pending' && 'animate-pulse')}
      style={{ background: CHECK_COLOURS[pr.checks] }}
    />
  )
}

const open = (url: string): void => reportErrors(api.window.openLink(url))

function PullRequestChip({ pr, stack }: { pr: PullRequestInfo; stack: PullRequestInfo[] }) {
  const { Icon, color } = look(pr)
  const expanded = useStore((s) => s.expanded)
  const cramped = useFit(Fit.icons)
  const place = stack.length > 1 ? ` ${stack.findIndex((p) => p.number === pr.number) + 1}/${stack.length}` : ''
  const said = `Pull request #${pr.number}, ${pullRequestStatus(pr)}${place ? `, ${place.trim()} in a stack` : ''}`
  const face = (
    <>
      <Icon className="size-3 shrink-0" style={{ color }} />
      <span className={cn('tabular-nums', cramped && 'sr-only')}>#{pr.number}</span>
      {/* Only where there's room: the small window says it in the tooltip and the stack's list. */}
      {place && expanded && <span className="tabular-nums opacity-70">{place.trim()}</span>}
      <Checks pr={pr} />
    </>
  )
  if (stack.length === 1)
    return (
      <button
        type="button"
        aria-label={said}
        title={`#${pr.number} ${pr.title}\n${pullRequestStatus(pr)}\nClick to open it on GitHub`}
        onClick={() => open(pr.url)}
        className={chip}
      >
        {face}
      </button>
    )
  // The top of the stack first, down to the one into the default branch, as Graphite lists them.
  const listed = [...stack].reverse()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={said}
          title={`#${pr.number} ${pr.title}\n${place.trim()} in a stack of pull requests\nClick to list the stack`}
          className={chip}
        >
          {face}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">
          Stack into {stack[0]!.base}
        </DropdownMenuLabel>
        {listed.map((p) => {
          const { Icon: ItemIcon, color: itemColor } = look(p)
          return (
            <DropdownMenuItem
              key={p.number}
              onSelect={() => open(p.url)}
              aria-label={`#${p.number} ${p.title}, ${pullRequestStatus(p)}`}
            >
              <ItemIcon className="size-3.5 shrink-0" style={{ color: itemColor }} />
              <span className="shrink-0 tabular-nums text-muted-foreground">#{p.number}</span>
              <span className={cn('min-w-0 truncate', p.number === pr.number && 'font-medium')}>{p.title}</span>
              {p.number === pr.number && <CheckIcon className="ml-auto size-3.5 shrink-0" aria-label="This branch" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
