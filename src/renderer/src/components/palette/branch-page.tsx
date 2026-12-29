import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowDownToLineIcon,
  CheckIcon,
  ClipboardCopyIcon,
  CloudIcon,
  CloudOffIcon,
  GitBranchIcon,
  GitBranchMinusIcon,
  GitBranchPlusIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  LoaderCircleIcon,
  SquarePenIcon,
} from 'lucide-react'
import {
  aheadBehindDefault,
  branchState,
  deleteVerdict,
  remoteDeletable,
  type BranchDetails,
  type BranchDetailsList,
} from '@shared/branch-list'
import { currentFilesFolder } from '@shared/command-context'
import { folderName, shortPath } from '@shared/folders'
import { shortAgo } from '@shared/format'
import { fuzzySort } from '@shared/fuzzy'
import { branchNameProblem, type BranchRef } from '@shared/git'
import { WORKTREE_MAKERS } from '@shared/worktree-list'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { copyText } from '@/lib/commands'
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
export function BranchPage({ query, close, setQuery, setStep, manage = false }: PageProps & { manage?: boolean }) {
  const folder = useStore(currentFilesFolder)
  const home = useStore((s) => s.home)
  const newChatInFolder = useStore((s) => s.newChatInFolder)
  // Who made each, its last commit, pull request and the rest (15.4b): after the list, as it asks GitHub.
  const [details, setDetails] = useState<{ folder: string; list: BranchDetailsList | null } | null>(null)
  // Branches…: the branch picked, then, for one with commits nothing else has, those commits.
  const [picked, setPicked] = useState<BranchRef | null>(null)
  const [confirm, setConfirm] = useState<Awaited<ReturnType<typeof api.folders.commitsOnlyOn>> | 'loading' | null>(null)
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
    const loadDetails = async (): Promise<void> => {
      const list = await api.folders.branchDetails(folder).catch(() => null)
      if (current) setDetails({ folder, list })
    }
    void load()
    void loadDetails()
    // Quietly: offline, or a remote that wants a password, leaves the list as it was.
    void api.folders
      .fetch(folder)
      .then(
        () => Promise.all([load(), loadDetails(), refreshGit(folder)]),
        () => {},
      )
      .finally(() => current && setFetched(folder))
    return () => {
      current = false
    }
  }, [folder])
  // The repo's pull requests cut short (`cut`): a branch picked with none listed may have an older
  // one, so it's asked about alone before what can be done with it shows (Review 1).
  const [asked, setAsked] = useState<{ key: string; d: BranchDetails | null } | null>(null)
  const listed =
    manage && picked && details?.folder === folder
      ? details.list?.details.find((d) => d.name === picked.name)
      : undefined
  const ask =
    folder && picked && details?.list?.cut && listed && !listed.pr && !listed.trunk
      ? `${folder}\n${picked.name}\n${listed.tip}`
      : null
  useEffect(() => {
    if (!ask || !folder || !picked) return
    let current = true
    const answer = (d: BranchDetails | null): void => void (current && setAsked({ key: ask, d }))
    api.folders.branchDetail(folder, picked.name).then(answer, () => answer(null))
    return () => {
      current = false
    }
  }, [ask, folder, picked])
  useEffect(() => {
    if (!picked) return setStep?.(null)
    const back = (): void => (confirm ? setConfirm(null) : setPicked(null))
    setStep?.({ placeholder: confirm ? `Delete ${picked.name}?` : `${picked.name}: what to do…`, back })
  }, [picked, confirm, setStep])
  if (!folder) return null
  const heading = `Branches in ${folderName(folder)}`
  const about = new Map(
    details?.folder === folder ? (details.list?.details ?? []).map((d) => [d.name, d] as const) : [],
  )
  // What GitHub said about one branch on its own, while it's still the branch listed.
  if (asked?.d && about.get(asked.d.name)?.tip === asked.d.tip) about.set(asked.d.name, asked.d)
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

  const row = (branch: BranchRef) => {
    const d = about.get(branch.name)
    const state = d ? branchState(d) : ''
    const counts = d ? aheadBehindDefault(d) : ''
    const where = branch.elsewhere ? `open in ${shortPath(branch.elsewhere, home)}` : branch.current ? 'current' : ''
    const by = d?.maker ? WORKTREE_MAKERS[d.maker] : ''
    return (
      <CommandItem
        key={branch.name}
        value={`branch:${branch.name}`}
        // Branches… lists what can be done with any of them; Switch branch… only switches.
        disabled={!manage && (branch.current || !!branch.elsewhere)}
        onSelect={() => {
          if (!manage) return switchTo(branch)
          setPicked(branch)
          setQuery('')
        }}
      >
        {branch.current ? <CheckIcon /> : branch.remote ? <CloudIcon /> : <GitBranchIcon />}
        <span className="flex min-w-[35%] flex-col">
          <span className="truncate">
            <Matched text={branch.name} query={typed} />
          </span>
          {d && (
            <span className="truncate text-2xs text-muted-foreground">
              {[by, d.commit.subject].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
        <span
          className={`ml-auto min-w-0 truncate pl-2 text-2xs ${d && !d.merged && d.only ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
        >
          {[where, state, counts, where ? '' : shortAgo(branch.at)].filter(Boolean).join(' · ')}
        </span>
      </CommandItem>
    )
  }

  if (manage && picked) {
    // Until GitHub answers about it, it shows as loading, so Delete isn't offered on half the story.
    const d = ask && asked?.key !== ask ? undefined : about.get(picked.name)
    const local = picked.remote ? picked.name.slice(picked.name.indexOf('/') + 1) : picked.name
    const done = (message: string, id?: string | number) => toast.success(message, { id })
    const failed = (id?: string | number) => (error: Error) => toast.error(error.message, { id })
    const deleteIt = (anyway: boolean): void =>
      close(() => {
        if (!d) return
        api.folders
          .deleteBranch(folder, picked.name, d.tip, anyway)
          .then(() => done(`Deleted ${picked.name}.`), failed())
          .finally(() => void refreshGit(folder))
      })
    if (confirm) {
      const n = confirm === 'loading' ? 0 : confirm.total
      return (
        <>
          <CommandGroup heading={`Delete ${picked.name}?`}>
            <CommandItem
              value="branch-do:delete-anyway"
              disabled={confirm === 'loading'}
              onSelect={() => deleteIt(true)}
            >
              <GitBranchMinusIcon className="text-destructive" />
              <span className="truncate">
                {confirm === 'loading'
                  ? 'Finding the commits only on it…'
                  : `Delete it and ${n === 1 ? 'the commit' : `the ${n} commits`} only on it`}
              </span>
            </CommandItem>
          </CommandGroup>
          {confirm !== 'loading' && (
            <CommandGroup
              heading={
                confirm.total > confirm.commits.length
                  ? `What goes, the newest ${confirm.commits.length} of ${confirm.total}`
                  : 'What goes'
              }
            >
              {confirm.commits.map((c) => (
                <CommandItem key={c.hash} value={`branch-commit:${c.hash}`} disabled>
                  <GitCommitHorizontalIcon />
                  <span className="min-w-0 truncate">{c.subject}</span>
                  <span className="ml-auto shrink-0 pl-2 text-2xs text-muted-foreground">
                    {c.hash} · {shortAgo(c.at)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </>
      )
    }
    const verdict = d && deleteVerdict(d, picked.current, (path) => shortPath(path, home))
    const offered: (Action | false | null | undefined | '' | 0)[] = [
      !picked.current &&
        !picked.elsewhere && {
          id: 'switch',
          name: picked.remote ? `Check out as ${local}` : 'Check out',
          icon: <GitBranchIcon />,
          run: () => switchTo(picked),
        },
      picked.elsewhere && {
        id: 'chat',
        name: `New chat in its worktree, ${shortPath(picked.elsewhere, home)}`,
        icon: <SquarePenIcon />,
        run: () => close(() => reportErrors(newChatInFolder(picked.elsewhere!))),
      },
      d?.pr && {
        id: 'pr',
        name: `Open #${d.pr.number} on GitHub`,
        icon: <GitPullRequestIcon />,
        run: () => close(() => reportErrors(api.window.openLink(d.pr!.url))),
      },
      verdict?.kind === 'safe' && {
        id: 'delete',
        name: `Delete branch: ${verdict.why}`,
        icon: <GitBranchMinusIcon />,
        run: () => deleteIt(false),
      },
      verdict?.kind === 'loses' && {
        id: 'delete-loses',
        name: `Delete branch… (${verdict.commits === 1 ? 'a commit' : `${verdict.commits} commits`} only on it)`,
        icon: <GitBranchMinusIcon className="text-destructive" />,
        run: () => {
          setConfirm('loading')
          setQuery('')
          api.folders.commitsOnlyOn(folder, picked.name).then(setConfirm, (error: Error) => {
            setConfirm(null)
            toast.error(error.message)
          })
        },
      },
      verdict?.kind === 'no' &&
        !picked.remote && {
          id: 'delete-no',
          name: `Can’t delete: ${verdict.why}`,
          icon: <GitBranchMinusIcon />,
          off: true,
        },
      d &&
        remoteDeletable(d) && {
          id: 'delete-remote',
          name: `Delete ${d.onRemote} on GitHub: ${typeof d.merged === 'object' && d.merged ? `merged #${d.merged.pr}` : 'merged'}`,
          icon: <CloudOffIcon />,
          run: () =>
            close(() => {
              const id = toast.loading(`Deleting ${d.onRemote}…`)
              api.folders
                .deleteRemoteBranch(folder, picked.name)
                .then(
                  (which) => done(`Deleted ${which}.${picked.remote ? '' : ` ${local} stays here.`}`, id),
                  failed(id),
                )
            }),
        },
      d?.onRemote &&
        d.merged &&
        !d.trunk &&
        d.under.length > 0 && {
          id: 'delete-remote-no',
          name: `Can’t delete on GitHub: #${d.under.join(', #')} go${d.under.length === 1 ? 'es' : ''} into it`,
          icon: <CloudOffIcon />,
          off: true,
        },
      {
        id: 'copy',
        name: 'Copy name',
        icon: <ClipboardCopyIcon />,
        run: () => close(() => copyText(local, `Copied ${local}.`)),
      },
    ]
    const actions = offered.filter((a): a is Action => !!a)
    const facts = d
      ? [
          d.maker ? `made by ${WORKTREE_MAKERS[d.maker]}` : '',
          aheadBehindDefault(d),
          branchState(d),
          `last commit ${shortAgo(d.commit.at)}`,
        ].filter(Boolean)
      : []
    return (
      <CommandGroup heading={[picked.name, ...facts].join(', ')}>
        {!d && (
          <CommandItem value="branch-do:loading" disabled>
            <LoaderCircleIcon className="animate-spin" /> Asking git and GitHub about it…
          </CommandItem>
        )}
        {fuzzySort(actions, query, (a) => a.name).map((a) => (
          <CommandItem key={a.id} value={`branch-do:${a.id}`} disabled={a.off} onSelect={a.run}>
            {a.icon}
            <span className="truncate">
              <Matched text={a.name} query={query} />
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    )
  }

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

/** One thing Branches… can do with a branch; `off` for one it can't, which says why. */
interface Action {
  id: string
  name: string
  icon: React.ReactElement
  run?: () => void
  off?: boolean
}

/** ⌘K's Branches… (15.4b): Switch branch…'s list, where picking one lists what can be done with it. */
export function AllBranchesPage(props: PageProps) {
  return <BranchPage {...props} manage />
}
