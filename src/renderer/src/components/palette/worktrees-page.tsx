import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  BrushCleaningIcon,
  ClipboardCopyIcon,
  FolderInputIcon,
  FolderOutputIcon,
  FolderTreeIcon,
  GitBranchIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  SquarePenIcon,
  SquareIcon,
  SquareCheckIcon,
  Trash2Icon,
} from 'lucide-react'
import { currentFolder } from '@shared/command-context'
import { folderName, shortPath } from '@shared/folders'
import { shortAgo } from '@shared/format'
import { fuzzySort } from '@shared/fuzzy'
import { keptLines, whatGoes } from '@shared/settled'
import { cleanUpList, WORKTREE_MAKERS, worktreeState, type WorktreeEntry } from '@shared/worktree-list'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { copyText } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { Matched } from './matched'
import { AppRow, useRanked } from './open-in-page'
import type { PageProps } from './pages'

/**
 * ⌘K's Worktrees… (15.4): every worktree of the linked folder's repo, whoever made it (pockagent,
 * Claude Code, Codex, T3 Code, you), with who, its branch, its last commit and when, how far from
 * the default branch, and 15.2's answer. Picking one lists what can be done with it; Clean up
 * merged shows what it would take, least sure first, before it takes anything.
 */
export function WorktreesPage({ query, close, setQuery, setStep }: PageProps) {
  const folder = useStore(currentFolder)
  const home = useStore((s) => s.home)
  const chats = useStore((s) => s.chats)
  const openChat = useStore((s) => s.openChat)
  const newChatInFolder = useStore((s) => s.newChatInFolder)
  const setFolder = useStore((s) => s.setFolder)
  // Open in…'s apps, for the picked worktree (15.4b): every app that opens a folder, not just Finder.
  const [openIn, setOpenIn] = useState(false)
  const apps = useRanked(openIn ? query : '')
  const [list, setList] = useState<{ folder: string; entries: WorktreeEntry[] | null } | null>(null)
  const [picked, setPicked] = useState<WorktreeEntry | 'clean-up' | null>(null)
  const [others, setOthers] = useState(false)
  useEffect(() => {
    if (!folder) return
    let current = true
    void api.folders.worktrees(folder).then(
      (entries) => current && setList({ folder, entries }),
      () => current && setList({ folder, entries: null }),
    )
    return () => {
      current = false
    }
  }, [folder])
  useEffect(() => {
    const back = (): void => (openIn ? setOpenIn(false) : setPicked(null))
    if (picked === 'clean-up') setStep?.({ placeholder: 'Clean up merged worktrees…', back })
    else if (picked && openIn) setStep?.({ placeholder: `Open ${folderName(picked.path)} in…`, back })
    else if (picked) setStep?.({ placeholder: `${picked.branch ?? 'This worktree'}: what to do…`, back })
    else setStep?.(null)
  }, [picked, openIn, setStep])
  if (!folder) return null
  const heading = `Worktrees of ${folderName(folder)}`
  if (list?.folder !== folder)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="worktrees-loading:" disabled>
          <LoaderCircleIcon className="animate-spin" /> Reading the repo and asking GitHub…
        </CommandItem>
      </CommandGroup>
    )
  if (!list.entries)
    return (
      <CommandGroup heading={heading}>
        <CommandItem value="worktrees-none:" disabled>
          <FolderTreeIcon /> {folderName(folder)} isn’t in a git repo.
        </CommandItem>
      </CommandGroup>
    )
  const entries = list.entries
  const reload = (): void => void api.folders.worktrees(folder).then((next) => setList({ folder, entries: next }))
  const failed = (error: Error): void => void toast.error(error.message)

  if (picked === 'clean-up') {
    const going = cleanUpList(entries, others)
    const otherCount = cleanUpList(entries, true).length - cleanUpList(entries, false).length
    const branches = going.filter((e) => e.settled?.branchDeletable && e.branchJudged).length
    const run = (): void =>
      close(() => {
        const id = toast.loading('Cleaning up…')
        api.folders
          .cleanUpMerged(
            folder,
            going.map((e) => e.path),
          )
          .then(
            ({ removed, branches, skipped }) =>
              toast.success(
                `Removed ${count(removed, 'worktree')}${branches ? ` and ${count(branches, 'branch', 'branches')}` : ''}.`,
                { id, description: skipped ? `${count(skipped, 'one')} changed since, so it stayed.` : undefined },
              ),
            (error: Error) => toast.error(error.message, { id }),
          )
      })
    return (
      <>
        <CommandGroup heading="Clean up merged">
          <CommandItem value="clean-up:go" disabled={!going.length} onSelect={run}>
            <BrushCleaningIcon />
            <span className="truncate">
              {going.length
                ? `Remove ${count(going.length, 'worktree')}${branches ? ` and ${count(branches, 'merged branch', 'merged branches')}` : ''}`
                : 'Nothing merged to clean up'}
            </span>
          </CommandItem>
          {otherCount > 0 && (
            <CommandItem value="clean-up:others" onSelect={() => setOthers(!others)}>
              {others ? <SquareCheckIcon /> : <SquareIcon />}
              <span className="truncate">Other tools’ too ({otherCount}): they may have an agent working there</span>
            </CommandItem>
          )}
        </CommandGroup>
        {going.length > 0 && (
          <CommandGroup heading="What goes, least sure first">{going.map((e) => row(e, false))}</CommandGroup>
        )}
      </>
    )
  }

  if (picked && openIn) {
    return (
      <CommandGroup heading={`Open ${folderName(picked.path)} in`}>
        {apps?.map((app) => (
          <AppRow key={app.id} app={app} folder={picked.path} label={app.name} query={query} close={close} />
        ))}
      </CommandGroup>
    )
  }

  if (picked) {
    const s = picked.settled
    const chat = picked.chatId ? chats.find((c) => c.id === picked.chatId) : null
    const remove = (force: boolean): void =>
      close(() => {
        // Remove anyway says what goes: main removes nothing more than that.
        api.folders.removeWorktree(folder, picked.path, force, s ? keptLines(s) : undefined).then(
          ({ branchDeleted }) =>
            toast.success(`Removed ${shortPath(picked.path, home)}`, {
              description: branchDeleted
                ? `${picked.branchJudged} was merged, so it went too.`
                : picked.branchJudged && s?.at.branch
                  ? `${picked.branchJudged} stays, with every commit on it.`
                  : undefined,
            }),
          failed,
        )
      })
    const goes = s && !s.removable && !picked.usedBy ? whatGoes(s.kept) : null
    const offered: (Action | false | null | undefined | '')[] = [
      chat && {
        id: 'chat',
        name: `Open its chat, “${chat.title}”`,
        icon: <MessageSquareIcon />,
        run: () => close(() => void openChat(chat.id)),
      },
      !s?.gone && {
        id: 'new',
        name: 'New chat there',
        icon: <SquarePenIcon />,
        run: () => close(() => reportErrors(newChatInFolder(picked.path))),
      },
      !s?.gone &&
        folder !== picked.path && {
          id: 'link',
          name: 'Link this chat to it',
          icon: <FolderInputIcon />,
          run: () => close(() => reportErrors(setFolder(picked.path))),
        },
      !s?.gone && {
        id: 'open-in',
        name: 'Open in…',
        icon: <FolderOutputIcon />,
        run: () => {
          setOpenIn(true)
          setQuery('')
        },
      },
      {
        id: 'copy',
        name: 'Copy path',
        icon: <ClipboardCopyIcon />,
        run: () => close(() => copyText(picked.path, 'Copied its path.')),
      },
      !picked.main &&
        picked.usedBy && {
          id: 'remove-no',
          name: `Can’t remove: ${picked.usedBy}`,
          icon: <Trash2Icon />,
          off: true,
        },
      !picked.main &&
        !picked.usedBy &&
        s?.removable && {
          id: 'remove',
          name: s.gone
            ? 'Forget it (its folder was deleted)'
            : s.branchDeletable && picked.branchJudged
              ? `Remove it and ${picked.branchJudged}, merged`
              : 'Remove it: nothing is only there',
          icon: <Trash2Icon />,
          run: () => remove(false),
        },
      !picked.main &&
        goes && {
          id: 'remove-anyway',
          // As the done chat's note words it (15.3a): what stays is the branch's or the repo's.
          name: ['Remove anyway', goes.goes && `Goes: ${goes.goes}`, goes.stays && `Stays: ${goes.stays}`]
            .filter(Boolean)
            .join('. '),
          icon: <Trash2Icon className="text-destructive" />,
          run: () => remove(true),
        },
    ]
    const actions = offered.filter((a): a is Action => !!a)
    return (
      <CommandGroup
        heading={
          picked.main
            ? folderName(picked.path)
            : [
                `${folderName(picked.path)}, made by ${WORKTREE_MAKERS[picked.maker]}`,
                // An agent switched branches in it: what's judged, and goes once merged, is the chat's.
                picked.branchJudged &&
                  picked.branchJudged !== picked.branch &&
                  `its chat’s branch ${picked.branchJudged}`,
              ]
                .filter(Boolean)
                .join(', ')
        }
      >
        {fuzzySort(actions, query, (a) => a.name).map((a) => (
          <CommandItem key={a.id} value={`worktree-do:${a.id}`} disabled={a.off} onSelect={a.run}>
            {a.icon}
            <span className="truncate">
              <Matched text={a.name} query={query} />
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    )
  }

  function row(entry: WorktreeEntry, pickable = true) {
    const name = entry.branch ?? `${entry.commit?.hash ?? 'no commit'} (detached)`
    const state = worktreeState(entry)
    const counts = [entry.ahead ? `↑${entry.ahead}` : '', entry.behind ? `↓${entry.behind}` : '']
      .filter(Boolean)
      .join(' ')
    const kept = entry.settled && !entry.settled.removable && entry.settled.kept.length
    return (
      <CommandItem
        key={entry.path}
        value={`worktree:${entry.path}`}
        disabled={!pickable}
        onSelect={() => {
          setPicked(entry)
          setQuery('')
        }}
      >
        {entry.main ? <FolderTreeIcon /> : <GitBranchIcon />}
        <span className="flex min-w-0 flex-col">
          <span className="truncate">
            <Matched text={name} query={query} />
          </span>
          <span className="truncate text-2xs text-muted-foreground">
            {entry.main ? shortPath(entry.path, home) : WORKTREE_MAKERS[entry.maker]}
            {entry.commit && ` · ${entry.commit.subject} · ${shortAgo(entry.commit.at)}`}
          </span>
        </span>
        <span
          className={`ml-auto shrink-0 pl-2 text-2xs ${kept ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
        >
          {[state, counts, entry.busy || entry.usedBy ? 'in use' : ''].filter(Boolean).join(' · ')}
        </span>
      </CommandItem>
    )
  }

  const shown = fuzzySort(entries, query, (e) => `${e.branch ?? ''} ${e.path} ${WORKTREE_MAKERS[e.maker]}`)
  const mergedCount = cleanUpList(entries, true).length
  const ownMerged = cleanUpList(entries, false).length
  const gone = entries.filter((e) => e.settled?.gone).length
  return (
    <>
      {!query && (mergedCount > 0 || gone > 0) && (
        <CommandGroup heading={heading}>
          {mergedCount > 0 && (
            <CommandItem value="worktrees:clean-up" onSelect={() => setPicked('clean-up')}>
              <BrushCleaningIcon />
              <span className="truncate">
                Clean up merged… ({ownMerged}
                {mergedCount > ownMerged && `, and ${mergedCount - ownMerged} of other tools’`})
              </span>
            </CommandItem>
          )}
          {gone > 0 && (
            <CommandItem
              value="worktrees:prune"
              onSelect={() =>
                void api.folders.pruneWorktrees(folder).then((n) => {
                  toast.success(`Forgot ${count(n, 'worktree')} whose folder was deleted.`)
                  reload()
                }, failed)
              }
            >
              <Trash2Icon />
              <span className="truncate">Forget {count(gone, 'worktree')} whose folder was deleted</span>
            </CommandItem>
          )}
        </CommandGroup>
      )}
      <CommandGroup heading={!query && (mergedCount > 0 || gone > 0) ? 'Worktrees' : heading}>
        {shown.map((e) => row(e))}
      </CommandGroup>
    </>
  )
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** One thing to do with a worktree; `off` for one it can't, which says why. */
interface Action {
  id: string
  name: string
  icon: React.ReactElement
  run?: () => void
  off?: boolean
}
