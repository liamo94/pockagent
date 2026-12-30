import { useEffect } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { currentFilesFolder } from '@shared/command-context'
import { isBusy } from '@shared/chat-status'
import { timeAgo } from '@shared/format'
import {
  pullOfferText,
  updatedText,
  type BranchPullRequests,
  type BranchRef,
  type BranchStatus,
  type KeptStash,
  type PullOffer,
  type SwitchResult,
} from '@shared/git'
import { namesList, type MergeRequest } from '@shared/merges'
import { api } from './api'
import { useStore } from './store'

/**
 * The linked folder's branch and its pull request (Liam), for the header's chips and ⌘K's Switch
 * branch…. git is asked when the folder changes, when the window shows or gets focus, when a reply
 * finishes (a harness may have switched or committed), and every so often while it shows. `gh` is
 * slower and talks to GitHub, so its pull request is asked for less often.
 */
interface GitState {
  /** The folder these are for: a chip shows nothing for another. */
  folder: string | null
  status: BranchStatus | null
  /** The branch `prs` is for. */
  prBranch: string | null
  prs: BranchPullRequests | null
}

export const useGit = create<GitState>(() => ({ folder: null, status: null, prBranch: null, prs: null }))

/** git again after this long while the window shows. */
const POLL_MS = 15_000
/** `gh` again after this long, unless the branch changed. */
const PR_MS = 60_000
/** Branches with no pull request of their own, so not worth asking `gh` about. */
const TRUNKS = new Set(['main', 'master'])

let prAskedAt = 0
let asking: Promise<void> | null = null

/** Asks git about `folder` again, and `gh` when the branch changed, it's been a while, or `pr`. */
export function refreshGit(folder: string | null, { pr = false }: { pr?: boolean } = {}): Promise<void> {
  if (!folder) {
    useGit.setState({ folder: null, status: null, prBranch: null, prs: null })
    return Promise.resolve()
  }
  // git one at a time, as focus and the poll can land together. `gh` waits for none of it: a
  // slow GitHub mustn't hold up the chip after a switch, and an answer for a branch since left
  // is dropped.
  const read = async (): Promise<string | null | undefined> => {
    const status = await api.folders.branch(folder).catch(() => null)
    // Another chat, in another folder, since.
    if (currentFilesFolder(useStore.getState()) !== folder) return undefined
    const before = useGit.getState()
    const branch = status?.branch ?? null
    const moved = before.folder !== folder || before.prBranch !== branch
    useGit.setState({ folder, status, ...(moved && { prBranch: branch, prs: null }) })
    if (!branch || TRUNKS.has(branch)) return undefined
    if (!moved && !pr && Date.now() - prAskedAt < PR_MS) return undefined
    return branch
  }
  const step = (asking ?? Promise.resolve()).then(read, read)
  asking = step.then(
    () => {},
    () => {},
  )
  return step.then(async (branch) => {
    if (!branch) return
    prAskedAt = Date.now()
    const prs = await api.folders.pullRequest(folder).catch(() => null)
    const now = useGit.getState()
    if (now.folder === folder && now.prBranch === branch) useGit.setState({ prs })
  })
}

/** Keeps `useGit` up to date with the chat's folder. Mounted once, by the header. */
export function useGitWatch(): void {
  const folder = useStore(currentFilesFolder)
  useEffect(() => {
    void refreshGit(folder, { pr: true })
    if (!folder) return
    const again = (): void => {
      if (document.visibilityState === 'visible') void refreshGit(folder)
    }
    const timer = setInterval(again, POLL_MS)
    window.addEventListener('focus', again)
    const stopEvents = api.onEvent((event) => {
      if (event.type === 'window-shown') again()
    })
    // A reply finishing in this chat: its harness may have committed, pushed or switched. A merge
    // when green that ended (15.6): its pull request merged, or was closed, just now. Its card
    // hearing something new from GitHub: the chip catches up.
    let busy = false
    let ended = endedMerges(useStore.getState().merges)
    let heard = mergesHeard(useStore.getState().merges)
    const stopStore = useStore.subscribe((s) => {
      const now = isBusy(s.currentChatId ? s.statuses[s.currentChatId] : null)
      const endedNow = endedMerges(s.merges)
      const heardNow = mergesHeard(s.merges)
      if ((busy && !now) || endedNow > ended || heardNow !== heard) void refreshGit(folder, { pr: true })
      busy = now
      ended = endedNow
      heard = heardNow
    })
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', again)
      stopEvents()
      stopStore()
    }
  }, [folder])
}

/**
 * Pulls the folder's branch, saying what came in. When both it and its upstream moved on (15.10c),
 * nothing changed: the toast says what a rebase would replay and offers Rebase, or Abort.
 */
export async function pullFolder(folder: string): Promise<void> {
  const id = toast.loading('Pulling…')
  try {
    const result = await api.folders.pull(folder)
    if (result.state === 'diverged') offerRebase(folder, result.offer, id)
    else
      toast.success(
        result.commits
          ? `Pulled ${result.commits} commit${result.commits === 1 ? '' : 's'} into ${result.branch}.`
          : `${result.branch} is up to date with ${result.upstream}.`,
        { id },
      )
  } catch (error) {
    toast.error((error as Error).message, { id })
  } finally {
    void refreshGit(folder, { pr: true })
  }
}

/** Pull's offer (15.10c): Rebase, or Abort, which changes nothing. Stays till you pick. */
function offerRebase(folder: string, offer: PullOffer, id: string | number): void {
  const text = pullOfferText(offer, useStore.getState().currentChatId)
  if (offer.merges || offer.uncommitted.length) {
    toast.error(text, { id, duration: 10_000 })
    return
  }
  toast.info(text, {
    id,
    duration: Infinity,
    action: { label: 'Rebase', onClick: () => void rebaseAfterPull(folder, offer) },
    cancel: { label: 'Abort', onClick: () => {} },
  })
}

/**
 * Rebase, from Pull's offer: Abort stops the agent fixing its conflicts. Only with an agent to stop
 * (Review 3): with none, a conflict stops it by itself. Pressed before any conflict, a rebase that
 * has none still goes through, and says so.
 */
async function rebaseAfterPull(folder: string, offer: PullOffer): Promise<void> {
  let aborting = false
  const id = toast.loading(`Rebasing ${offer.branch} onto ${offer.upstream}…`, {
    duration: Infinity,
    ...(offer.fixer && {
      action: {
        label: 'Abort',
        onClick: (event: { preventDefault(): void }) => {
          event.preventDefault()
          void api.folders.abortRebase(folder).then((stopping) => {
            if (!stopping) return
            aborting = true
            toast.loading('Aborting: a conflict fix stops, and everything goes back as it was…', {
              id,
              action: undefined,
            })
          })
        },
      },
    }),
  })
  try {
    const result = await api.folders.pullRebase(offer.id)
    if (result.state === 'conflicts' && result.stopped)
      toast.error(`Stopped rebasing ${result.branch}: ${result.stopped} ${result.branch} is back as it was.`, {
        id,
        duration: 6000,
        action: undefined,
      })
    else if (result.state === 'conflicts')
      toast.error(
        `Rebasing ${result.branch} onto ${result.base} conflicts in ${namesList(result.files.slice(0, 3))}${result.files.length > 3 ? ` and ${result.files.length - 3} more` : ''}. Nothing changed: rebase or merge it in a terminal.`,
        { id, duration: 6000, action: undefined },
      )
    else if (result.state === 'updated') {
      const { done } = result
      const undo = (): void => {
        const back = toast.loading(`Putting ${done.branch} back…`)
        void api.folders
          .undoUpdate(done.id)
          .then(
            () => toast.success(`Put ${done.branch} back as it was.`, { id: back }),
            (error: Error) => toast.error(error.message, { id: back }),
          )
          .finally(() => void refreshGit(folder, { pr: true }))
      }
      const late = aborting ? 'It had no conflicts, so it finished before Abort could stop it. ' : ''
      toast.success(`${late}${updatedText(done)}`, {
        id,
        duration: 15_000,
        action: { label: 'Undo', onClick: undo },
      })
    }
  } catch (error) {
    toast.error((error as Error).message, { id, duration: 6000, action: undefined })
  } finally {
    void refreshGit(folder, { pr: true })
  }
}

const files = (n: number): string => `${n} file${n === 1 ? '' : 's'}`

/**
 * Switch branch (Liam; 15.10b): your changes come along as git carries them. When they'd be lost,
 * the toast says which and offers Stash and switch; an ignored file the branch would write over
 * (a `.env`) it only names. Back on a branch with changes stashed there, it offers them back.
 */
export function switchFolderBranch(folder: string, branch: Pick<BranchRef, 'name' | 'remote'>): void {
  const id = toast.loading(`Switching to ${branch.name}…`)
  void api.folders
    .switchBranch(folder, branch)
    .then(
      (result) => switched(folder, branch, result, id),
      (error: Error) => toast.error(error.message, { id }),
    )
    .finally(() => void refreshGit(folder, { pr: true }))
}

function switched(
  folder: string,
  branch: Pick<BranchRef, 'name' | 'remote'>,
  result: SwitchResult,
  id: string | number,
): void {
  if (result.state === 'in-the-way') {
    const names =
      namesList(result.files.slice(0, 3)) + (result.files.length > 3 ? ` and ${result.files.length - 3} more` : '')
    if (result.ignored.length) {
      const ignored = namesList(result.ignored.slice(0, 3))
      const one = result.ignored.length === 1
      toast.error(
        `${ignored} ${one ? 'is' : 'are'} ignored here but tracked on ${result.branch}, so switching would write over ${one ? 'it' : 'them'}. Move ${one ? 'it' : 'them'} somewhere else first.`,
        { id },
      )
      return
    }
    toast.error(`Your changes to ${names} would be lost switching to ${result.branch}. Nothing changed.`, {
      id,
      duration: 15_000,
      action: {
        label: 'Stash and switch',
        onClick: () => {
          const again = toast.loading(`Stashing your changes and switching to ${result.branch}…`)
          void api.folders
            .stashAndSwitch(folder, branch)
            .then(
              (next) => switched(folder, branch, next, again),
              (error: Error) => toast.error(error.message, { id: again }),
            )
            .finally(() => void refreshGit(folder, { pr: true }))
        },
      },
    })
    return
  }
  const stashed = result.stashed
    ? ` Your changes (${files(result.stashed.files)}) are stashed on ${result.stashed.from}: switch back to bring them back.`
    : ''
  const kept = result.kept
  if (!kept) {
    toast.success(`Switched to ${result.branch}.${stashed}`, { id, ...(stashed && { duration: 8000 }) })
    return
  }
  toast.success(
    `Switched to ${result.branch}.${stashed} You stashed changes here ${timeAgo(kept.at).toLowerCase()} (${files(kept.files)}).`,
    { id, duration: 15_000, action: { label: 'Bring them back', onClick: () => bringBackStash(folder, kept) } },
  )
}

/** Puts a stash of ours back (15.10b), only if it applies cleanly; else says why, changing nothing. */
export function bringBackStash(folder: string, kept: KeptStash): void {
  const id = toast.loading('Bringing your changes back…')
  void api.folders
    .bringBack(folder, kept.sha)
    .then(
      ({ files: count, unstaged }) =>
        toast.success(
          `Brought back your changes to ${files(count)} on ${kept.branch}${unstaged ? ', none of them staged' : ''}.`,
          { id },
        ),
      (error: Error) => toast.error(error.message, { id }),
    )
    .finally(() => void refreshGit(folder, { pr: true }))
}

/**
 * Update branch (15.8): the folder's branch replayed on its base's latest and pushed, saying what
 * happened, with Undo, which puts it back here and on GitHub. Conflicts are named; nothing changed.
 */
export async function updateFolderBranch(folder: string): Promise<void> {
  // A restack says so from the start (Review 3), as the chip's menu did.
  const known = useGit.getState()
  const pr = known.folder === folder && known.prs?.pr.state === 'OPEN' ? known.prs : null
  const restack = !!pr?.restack && 'below' in pr.restack
  const id = toast.loading(
    pr ? `${restack ? 'Restacking onto' : 'Updating from'} ${pr.pr.base}…` : 'Updating the branch…',
  )
  try {
    const result = await api.folders.updateBranch(folder)
    if (result.state === 'current') toast.success(`${result.branch} already has ${result.base}’s latest.`, { id })
    // The chat's agent tried (15.9) and stopped: why, and that nothing changed.
    else if (result.state === 'conflicts' && result.stopped)
      toast.error(
        `Stopped fixing ${result.branch}’s conflicts: ${result.stopped} ${result.branch} is back as it was.`,
        {
          id,
        },
      )
    else if (result.state === 'conflicts')
      toast.error(
        `${result.branch} conflicts with ${result.base} in ${namesList(result.files.slice(0, 3))}${result.files.length > 3 ? ` and ${result.files.length - 3} more` : ''}. Nothing changed: fix them in a terminal, or ask the chat to.`,
        { id },
      )
    else {
      const { done } = result
      const undo = (): void => {
        const back = toast.loading(`Putting ${done.branch} back…`)
        void api.folders
          .undoUpdate(done.id)
          .then(
            ({ pushed }) =>
              toast.success(`Put ${done.branch} back as it was${pushed ? `, here and on ${done.remote}` : ''}.`, {
                id: back,
              }),
            (error: Error) => toast.error(error.message, { id: back }),
          )
          .finally(() => void refreshGit(folder, { pr: true }))
      }
      const said = updatedText(done)
      // Long enough to read and change your mind: Undo pushes the old commits back. As long when the
      // push failed: the branch is rebased here and not there, and Undo puts it back (15.8 review).
      const keep = { id, duration: 15_000, action: { label: 'Undo', onClick: undo } }
      if (done.pushError) toast.error(said, keep)
      else toast.success(said, keep)
    }
  } catch (error) {
    toast.error((error as Error).message, { id })
  } finally {
    void refreshGit(folder, { pr: true })
  }
}

/** How many merges when green have ended (15.6): one more means a pull request just changed. */
const endedMerges = (merges: { finishedAt?: number }[]): number => merges.filter((r) => r.finishedAt).length

/**
 * What the merge cards have heard from GitHub, in a word: when it changes (a check failed, a push
 * seen, an update), the chip asks too, rather than saying otherwise for up to a minute (Review 3).
 */
const mergesHeard = (merges: MergeRequest[]): string =>
  merges.map((r) => `${r.id}:${r.status}:${r.head}:${r.failed?.join(',') ?? ''}`).join('|')
