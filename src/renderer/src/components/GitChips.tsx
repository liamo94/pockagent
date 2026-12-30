import {
  CheckIcon,
  CircleDotIcon,
  CircleSlashIcon,
  ClockIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestArrowIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  MinusIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { currentChat, currentFilesFolder } from '@shared/command-context'
import { isBusy } from '@shared/chat-status'
import {
  aheadBehind,
  branchLabel,
  checksLine,
  checksSummary,
  pullRequestStatus,
  type BranchPullRequests,
} from '@shared/git'
import type { CheckBucket, PullRequestCheck, PullRequestInfo } from '@shared/github'
import { mergeActive, mergeHeadline, namesList, type MergeRequest } from '@shared/merges'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, reportErrors } from '@/lib/api'
import { Fit, useFit } from '@/lib/bar-fit'
import { useFixIt } from '@/lib/fix-it'
import { runCommand } from '@/lib/commands'
import { updateFolderBranch, useGit, useGitWatch } from '@/lib/git'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

const chip =
  'ml-1.5 flex shrink-0 items-center gap-1 rounded-full border border-foreground/20 px-2 py-0.5 text-2xs text-muted-foreground [app-region:no-drag] hover:bg-muted active:bg-pressed hover:text-foreground'

/**
 * The linked folder's branch, and its pull request when it has one (Liam): beside the folder chip,
 * as Claude Code and T3 Code show them. The branch opens ⌘K's Switch branch…; the pull request
 * opens a menu: Open on GitHub, its stack, its checks.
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
      {prs && <PullRequestChip pr={prs.pr} stack={prs.stack} restack={prs.restack} />}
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

function Checks({ checks }: { checks: PullRequestInfo['checks'] }) {
  if (!checks) return null
  return (
    <span
      aria-hidden
      className={cn('size-1.5 shrink-0 rounded-full', checks === 'pending' && 'animate-pulse')}
      style={{ background: CHECK_COLOURS[checks] }}
    />
  )
}

/** Each bucket's icon and colour in the checks list: GitHub's, as its checks tab shows them. */
const BUCKET_LOOK: Record<CheckBucket, { Icon: LucideIcon; color: string; said: string }> = {
  fail: { Icon: XIcon, color: 'var(--tag-0)', said: 'failed' },
  pending: { Icon: CircleDotIcon, color: 'var(--tag-3)', said: 'running' },
  cancel: { Icon: CircleSlashIcon, color: 'currentColor', said: 'cancelled' },
  pass: { Icon: CheckIcon, color: 'var(--tag-2)', said: 'passed' },
  skipping: { Icon: MinusIcon, color: 'currentColor', said: 'skipped' },
}
const BUCKET_ORDER: CheckBucket[] = ['fail', 'pending', 'cancel', 'pass', 'skipping']

/** Required ones first, then what needs looking at: failed, running, cancelled, passed, skipped. */
const sortedChecks = (list: PullRequestCheck[]): PullRequestCheck[] =>
  [...list].sort(
    (a, b) =>
      Number(b.required) - Number(a.required) || BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket),
  )

const open = (url: string): void => reportErrors(api.window.openLink(url))

/**
 * The merge waiting for `pr`, from any chat: its own, or a stack's above it that takes it along
 * (15.6c). Matched by the repo in its link, as numbers repeat across repos.
 */
const mergeOf = (merges: MergeRequest[], pr: PullRequestInfo): MergeRequest | undefined =>
  merges.find(
    (r) =>
      mergeActive(r) &&
      pr.url.toLowerCase().includes(`/${r.repo.toLowerCase()}/pull/`) &&
      (r.pr === pr.number || r.stack?.below.some((layer) => layer.pr === pr.number)),
  )

/**
 * "Merge when green", naming what merges with it: in a stack or a chain, the open ones below it
 * merge first or with it, so "Merge #3 and #4 when green".
 */
function mergeLabel(pr: PullRequestInfo, stack: PullRequestInfo[]): string {
  const below = openBelow(pr, stack)
  return below.length ? `Merge ${namesList([...below, pr].map((p) => `#${p.number}`))} when green` : 'Merge when green'
}

/**
 * The open ones below `pr` in its stack, bottom first: what its label names, and all that may merge
 * with it (the watcher refuses any other, group B review).
 */
function openBelow(pr: PullRequestInfo, stack: PullRequestInfo[]): PullRequestInfo[] {
  const at = stack.findIndex((p) => p.number === pr.number)
  return at > 0 ? stack.slice(0, at).filter((p) => p.state === 'OPEN') : []
}

/** Merge when green, or Cancel merge while one waits: the chip's menu and each row of its stack. */
function MergeItem({ pr, stack, merge }: { pr: PullRequestInfo; stack: PullRequestInfo[]; merge?: MergeRequest }) {
  const folder = useStore(currentFilesFolder)
  const chatId = useStore((s) => s.currentChatId)
  if (merge)
    return (
      <DropdownMenuItem onSelect={() => reportErrors(api.merges.cancel(merge.id))}>
        <CircleSlashIcon className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">Cancel merge</span>
      </DropdownMenuItem>
    )
  if (pr.state !== 'OPEN' || pr.fork || !chatId || !folder) return null
  return (
    <DropdownMenuItem
      onSelect={() =>
        reportErrors(
          api.merges.request(
            chatId,
            folder,
            pr.number,
            openBelow(pr, stack).map((p) => p.number),
          ),
        )
      }
    >
      <GitMergeIcon className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{mergeLabel(pr, stack)}</span>
    </DropdownMenuItem>
  )
}

/**
 * The pull request chip (15.5): its number and a dot for its checks, red only when one that counts
 * failed (`checksSummary`). Clicking it opens a menu: Open on GitHub first, so ↩ does what a click
 * did before, then Merge when green (15.6), Fix it when a check failed (15.7) and Update from
 * main (15.8, Fix conflicts with main when it conflicts), then the stack
 * it's in, each other open one with a menu to open or merge it, then its checks, each opening its
 * run.
 */
function PullRequestChip({
  pr,
  stack,
  restack,
}: {
  pr: PullRequestInfo
  stack: PullRequestInfo[]
  restack?: BranchPullRequests['restack']
}) {
  // Built on one that merged by squash or rebase (15.10a): Update restacks it, and says so.
  const below = restack && 'below' in restack ? restack.below : null
  const { Icon, color } = look(pr)
  const folder = useStore(currentFilesFolder)
  const chatId = useStore((s) => s.currentChatId)
  const { fixing, sent, fix } = useFixIt(chatId ? { chatId, pr: pr.number } : undefined)
  const busy = useStore((s) => isBusy(s.currentChatId ? s.statuses[s.currentChatId] : null))
  const expanded = useStore((s) => s.expanded)
  const cramped = useFit(Fit.icons)
  // Merge when green (15.6): the one waiting for this pull request, from any chat.
  const merges = useStore((s) => s.merges)
  const merge = mergeOf(merges, pr)
  // The stack's other pull requests' checks, asked for when the menu opens: one `gh` call each, so
  // not every minute for a stack nobody's looking at.
  const [stackChecks, setStackChecks] = useState<Record<number, PullRequestInfo['checks']>>({})
  const place = stack.length > 1 ? ` ${stack.findIndex((p) => p.number === pr.number) + 1}/${stack.length}` : ''
  const status = pullRequestStatus(pr)
  const said = `Pull request #${pr.number}, ${status}${place ? `, ${place.trim()} in a stack` : ''}`
  const line = pr.state === 'OPEN' ? checksLine(pr.checkList) : ''
  const tip = [
    `#${pr.number} ${pr.title}`,
    place ? `${status}, ${place.trim()} in a stack of pull requests` : status,
    line,
    merge && mergeHeadline(merge),
    'Click to open it, merge it or see its checks',
  ]
    .filter(Boolean)
    .join('\n')
  const opened = (now: boolean): void => {
    if (!now || !folder) return
    for (const p of stack)
      if (p.number !== pr.number && p.state === 'OPEN')
        void api.folders
          .pullRequestChecks(folder, p.number)
          .then((list) => setStackChecks((was) => ({ ...was, [p.number]: checksSummary(list) })))
          .catch(() => {})
  }
  // The top of the stack first, down to the one into the default branch, as Graphite lists them.
  const listed = [...stack].reverse()
  const checks = pr.state === 'OPEN' && pr.checkList?.length ? sortedChecks(pr.checkList) : []
  return (
    <DropdownMenu onOpenChange={opened}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={said} title={tip} className={chip}>
          <Icon className="size-3 shrink-0" style={{ color }} />
          <span className={cn('tabular-nums', cramped && 'sr-only')}>#{pr.number}</span>
          {/* Only where there's room: the small window says it in the tooltip and the stack's list. */}
          {place && expanded && <span className="tabular-nums opacity-70">{place.trim()}</span>}
          {/* Conflicts with its base: red, whatever the checks say (Review 3). */}
          {pr.state === 'OPEN' && <Checks checks={pr.conflicts ? 'failing' : pr.checks} />}
          {merge && <ClockIcon aria-label="Merges when green" className="size-3 shrink-0" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        <DropdownMenuItem onSelect={() => open(pr.url)}>
          <ExternalLinkIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">Open #{pr.number} on GitHub</span>
        </DropdownMenuItem>
        <MergeItem pr={pr} stack={stack} merge={merge} />
        {/* Fix it (15.7): the failing lines go into this chat, which fixes and pushes. */}
        {pr.state === 'OPEN' && !pr.fork && pr.checks === 'failing' && chatId && folder && (
          <DropdownMenuItem disabled={fixing || sent} onSelect={() => fix(chatId, folder, pr.number)}>
            <WrenchIcon className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{sent ? 'Fix sent to this chat' : 'Fix it'}</span>
          </DropdownMenuItem>
        )}
        {/* Update branch (15.8): its commits replayed on the base's latest, and pushed; past the old
            commits of the one below it when that merged (a restack, 15.10a). */}
        {pr.state === 'OPEN' && !pr.fork && folder && (
          <DropdownMenuItem
            disabled={busy}
            title={
              busy
                ? 'Once the reply is done'
                : below
                  ? `#${below}, below it, merged into ${pr.base}, so this replays only its own commits on ${pr.base}’s latest, leaving #${below}’s old ones out, and pushes them over the old ones. Undo puts them back.`
                  : pr.conflicts
                    ? `It conflicts with ${pr.base}: this replays its commits on ${pr.base}’s latest, this chat’s agent fixes the conflicts, and pockagent pushes. Undo puts them back.`
                    : `Replays its commits on ${pr.base}’s latest and pushes them over the old ones. Undo puts them back.`
            }
            onSelect={() => void updateFolderBranch(folder)}
          >
            <GitPullRequestArrowIcon className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">
              {below ? 'Restack onto' : pr.conflicts ? 'Fix conflicts with' : 'Update from'} {pr.base}
            </span>
          </DropdownMenuItem>
        )}
        {stack.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">
              Stack into {stack[0]!.base}
            </DropdownMenuLabel>
            {listed.map((p) => {
              const { Icon: ItemIcon, color: itemColor } = look(p)
              const itemChecks = p.number === pr.number ? pr.checks : stackChecks[p.number]
              const itemMerge = mergeOf(merges, p)
              const label = `#${p.number} ${p.title}, ${pullRequestStatus({ ...p, checks: itemChecks ?? null })}${itemMerge ? ', merges when green' : ''}`
              const row = (
                <>
                  <ItemIcon className="size-3.5 shrink-0" style={{ color: itemColor }} />
                  <span className="shrink-0 tabular-nums text-muted-foreground">#{p.number}</span>
                  <span className={cn('min-w-0 truncate', p.number === pr.number && 'font-medium')}>{p.title}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1">
                    {itemMerge && <ClockIcon aria-hidden className="size-3 shrink-0" />}
                    {p.state === 'OPEN' && <Checks checks={itemChecks ?? null} />}
                    {p.number === pr.number && <CheckIcon className="size-3.5" aria-label="This branch" />}
                  </span>
                </>
              )
              // Another open one: a menu of its own, to open it or merge it (and the ones below).
              if (p.number !== pr.number && p.state === 'OPEN')
                return (
                  <DropdownMenuSub key={p.number}>
                    <DropdownMenuSubTrigger aria-label={label}>{row}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-w-80">
                      <DropdownMenuItem onSelect={() => open(p.url)}>
                        <ExternalLinkIcon className="size-3.5 shrink-0" />
                        <span className="min-w-0 truncate">Open #{p.number} on GitHub</span>
                      </DropdownMenuItem>
                      <MergeItem pr={p} stack={stack} merge={itemMerge} />
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )
              return (
                <DropdownMenuItem key={p.number} onSelect={() => open(p.url)} aria-label={label}>
                  {row}
                </DropdownMenuItem>
              )
            })}
          </>
        )}
        {checks.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">
              Checks on #{pr.number}
            </DropdownMenuLabel>
            {checks.map((check) => {
              const { Icon: CheckLook, color: checkColor, said: checkSaid } = BUCKET_LOOK[check.bucket]
              return (
                <DropdownMenuItem
                  key={`${check.workflow}/${check.name}`}
                  disabled={!check.link}
                  onSelect={() => check.link && open(check.link)}
                  aria-label={`${check.name}, ${checkSaid}${check.required ? ', required' : ''}`}
                >
                  <CheckLook
                    className={cn('size-3.5 shrink-0', check.bucket === 'pending' && 'animate-pulse')}
                    style={{ color: checkColor }}
                  />
                  <span className="min-w-0 truncate">{check.name}</span>
                  {check.required && (
                    <span className="ml-auto shrink-0 pl-2 text-2xs text-muted-foreground">Required</span>
                  )}
                </DropdownMenuItem>
              )
            })}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
