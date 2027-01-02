import { lstat, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { keptLines, type GhAnswer, type Kept, type Settled } from '@shared/settled'
import type { Chat, ChatWorktree } from '@shared/types'
import { chatUsing } from '@shared/worktrees'
import type { BranchPullRequest } from './github'
import { settled, touchedSince } from './settled'
import { runGit, worktreeGitDir } from './run-git'
import { removeJudged, type Worktrees } from './worktrees'

/**
 * Tidying up when a chat is done (15.3): its own worktree goes once nothing in it is only there,
 * and its branch once merged, as `settled` (15.2) says. One that can't go stays, saying why
 * (`kept`). It waits until Undo has gone (`UNDO_GRACE_MS` after it was marked done), so Undo never
 * has to make anything again; one marked not done after that is made again on its next use
 * (`Worktrees.ensure`). Worktrees no chat has any more, the purge having erased theirs, are tidied
 * the same way.
 */

/** How long after a chat is marked done its worktree is left: the Undo toast, and some. */
export const UNDO_GRACE_MS = 30_000
/** How often the worktrees no chat has are looked for. */
const SWEEP_EVERY_MS = 60 * 60_000
/**
 * A worktree no chat has, with a file changed this recently, is left: one being made (its setup
 * running, or a fork's changes going in) has no chat saved with it yet.
 */
const SWEEP_QUIET_MS = 60 * 60_000
/**
 * A kept worktree is judged again only when something in it moved (`lookOf`), or after this long
 * at the latest: judging takes a dozen git processes and a `gh` call, and every ten minutes for
 * every kept one added up (end-of-phase review of Phase 15).
 */
export const KEPT_AGAIN_MS = 6 * 60 * 60_000

export interface TidyDeps {
  worktrees: Worktrees
  listChats(): Promise<Chat[]>
  /** One chat, read again just before its worktree goes. */
  getChat(chatId: string): Promise<Chat | null>
  /** Every chat's worktree top, deleted chats' too (`ChatStore.worktreeTops`). */
  worktreeTops(): Promise<string[]>
  saveWorktree(chatId: string, worktree: ChatWorktree): Promise<unknown>
  /** The branch's pull requests (`branchPullRequests`), or null without `gh`. */
  pullRequests(tree: ChatWorktree): Promise<GhAnswer<BranchPullRequest[]> | null>
  /** Whether a chat is on screen or replying: its worktree waits until it isn't. */
  busy(chatId: string): boolean
  /** Whether a chat is replying: Remove… on its kept worktree waits for that alone. */
  replying(chatId: string): boolean
  /** Settings → Tools → Tidy worktrees when done. */
  enabled(): boolean
  /** The pull request a merge waiting for green works in `top` for (15.6): it stays till that ends. */
  merging?(top: string): number | null
  now?(): number
}

export type TidyOutcome = 'removed' | 'kept' | 'waiting'

export class WorktreeTidy {
  private timer: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  private again = false
  private sweptAt = 0
  /** How each kept worktree looked when it was judged, and when, by its top. */
  private readonly keptLook = new Map<string, { look: string; at: number }>()

  constructor(private readonly deps: TidyDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /** Runs once Undo has gone for a chat marked done now. */
  soon(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run().catch(() => {})
    }, UNDO_GRACE_MS + 1_000)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** Tidies every done chat's worktree that's waiting, one at a time; asked again meanwhile, again after. */
  async run(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        await this.pass()
      } while (this.again)
    })().finally(() => (this.running = null))
    return this.running
  }

  private async pass(): Promise<void> {
    if (!this.deps.enabled()) return
    const chats = await this.deps.listChats()
    const now = this.now()
    for (const chat of chats) {
      const doneAt = doneWhen(chat, chats)
      if (!doneAt || now - doneAt < UNDO_GRACE_MS) continue
      if (!chat.worktree || chat.worktree === 'new') continue
      if (chat.worktree.removedAt) await this.tidyBranch(chat).catch(() => {})
      else await this.tidy(chat, chats).catch(() => {})
    }
    if (now - this.sweptAt >= SWEEP_EVERY_MS) {
      this.sweptAt = now
      await this.sweep().catch(() => {})
    }
  }

  /** Tidies one done chat's worktree: removed, kept (saying why), or waiting while it replies. */
  async tidy(chat: Chat, chats: Chat[]): Promise<TidyOutcome> {
    const tree = chat.worktree as ChatWorktree
    // A copy sharing it (none should), a chat linked to a folder in it, or this one replying keep it.
    if (chatUsing(tree.top, chats, chat.id) || this.deps.busy(chat.id) || this.merging(tree.top)) return 'waiting'
    // Kept, and nothing in it moved since: what kept it still does.
    const look = await lookOf(tree)
    const last = this.keptLook.get(tree.top)
    if (tree.kept?.length && last?.look === look && this.now() - last.at < KEPT_AGAIN_MS) return 'kept'
    const answer = keepBranchOnly(chat, await this.judge(tree))
    if (!answer.removable) {
      if (!sameKept(tree.kept, answer.kept)) await this.save(chat.id, tree, (now) => ({ ...now, kept: answer.kept }))
      this.keptLook.set(tree.top, { look, at: this.now() })
      return 'kept'
    }
    this.keptLook.delete(tree.top)
    return this.deps.worktrees.whileRemoving(tree.top, async (): Promise<TidyOutcome> => {
      // Asking GitHub took seconds: brought back from Done, replying, or linked to since, it stays.
      const [now, all] = [await this.deps.getChat(chat.id), await this.deps.listChats()]
      const still = now?.worktree
      if (!doneWhen(now, all) || !still || still === 'new' || still.removedAt || still.top !== tree.top)
        return 'waiting'
      if (this.deps.busy(chat.id) || chatUsing(tree.top, all, chat.id) || this.merging(tree.top)) return 'waiting'
      const { branchDeleted } = await removeJudged(tree, answer)
      await this.deps.saveWorktree(chat.id, {
        ...still,
        kept: undefined,
        removedAt: this.now(),
        ...(branchDeleted && { branchDeleted: true }),
      })
      return 'removed'
    })
  }

  /**
   * A done chat whose worktree was already removed (from Worktrees…) and whose pull request the
   * merged watch saw merge: its branch goes on its own, judged as the worktree's would be, merged at
   * its tip and not moved since (Review 1b). Once: a branch that stays is marked `branchKept`, and
   * only GitHub not answering leaves it to ask again.
   */
  async tidyBranch(chat: Chat): Promise<boolean> {
    const tree = chat.worktree as ChatWorktree
    if (!tree.removedAt || tree.branchDeleted || tree.branchKept || !tree.pr?.merged) return false
    const answer = await this.judge(tree)
    if (answer.github) return false
    return this.deps.worktrees.whileRemoving(tree.top, async () => {
      // Asking GitHub took seconds: brought back from Done, or its worktree made again, it's left.
      const now = await this.deps.getChat(chat.id)
      const still = now?.worktree
      if (!doneWhen(now, await this.deps.listChats()) || !still || still === 'new' || !still.removedAt) return false
      if (still.top !== tree.top) return false
      if (still.branchDeleted || still.branchKept) return false
      const { branchDeleted } =
        answer.gone && answer.branchDeletable ? await removeJudged(tree, answer) : { branchDeleted: false }
      await this.deps.saveWorktree(chat.id, { ...still, ...(branchDeleted ? { branchDeleted } : { branchKept: true }) })
      return branchDeleted
    })
  }

  /**
   * Remove… on a done chat's kept worktree (15.3): `--force`, since what kept it is what you said may
   * go, but only if that's still all (Review 1 of Phase 15). It's judged again first, and when what's
   * there changed since the note said, the note says what's there now and nothing goes. Never while
   * the chat replies, or while another chat works in it. Its branch and commits stay.
   */
  async removeKept(chatId: string): Promise<void> {
    const chat = await this.deps.getChat(chatId)
    const tree = chat?.worktree
    if (!doneWhen(chat, await this.deps.listChats()) || !tree || tree === 'new' || tree.removedAt) return
    await this.deps.worktrees.whileRemoving(tree.top, async () => {
      if (this.deps.replying(chatId)) throw new Error('It’s replying there now. Stop it first.')
      const merging = this.merging(tree.top)
      if (merging) throw new Error(`pockagent is waiting to merge #${merging} from it. Cancel that first.`)
      const other = chatUsing(tree.top, await this.deps.listChats(), chatId)
      if (other) throw new Error(`“${other.title}” works in it, so it stays.`)
      const answer = await this.judge(tree)
      const shown = keptLines({ kept: tree.kept ?? [] })
      if (!answer.removable && keptLines(answer) !== shown) {
        await this.save(chatId, tree, (now) => ({ ...now, kept: answer.kept }))
        throw new Error(`It changed since: ${keptLines(answer)}. Look again.`)
      }
      await removeJudged(tree, { ...answer, branchDeletable: false }, !answer.removable)
      await this.save(chatId, tree, (now) => ({ ...now, kept: undefined, removedAt: this.now() }))
    })
  }

  private merging(top: string): number | null {
    return this.deps.merging?.(top) ?? null
  }

  /**
   * Saves a change to the chat's worktree as it is now, read again, not as it was when the pass
   * began: meanwhile it may have been turned off, or made again.
   */
  private async save(chatId: string, was: ChatWorktree, change: (now: ChatWorktree) => ChatWorktree): Promise<void> {
    const now = (await this.deps.getChat(chatId))?.worktree
    if (now && now !== 'new' && !now.removedAt && now.top === was.top) await this.deps.saveWorktree(chatId, change(now))
  }

  /**
   * `settled`, asking GitHub only when git alone leaves something: a worktree never used, or merged
   * into the default branch, needs no `gh`.
   */
  private async judge(tree: ChatWorktree): Promise<Settled> {
    const alone = await settled(tree)
    if (alone.removable && alone.branchDeletable) return alone
    const prs = await this.deps.pullRequests(tree).catch(() => null)
    return prs ? settled(tree, prs) : alone
  }

  /**
   * The worktrees here that no chat has, the purge having erased theirs: each is tidied as a done
   * chat's is, and one that can't go stays for Worktrees… (15.4) to list.
   */
  async sweep(): Promise<number> {
    const tops = new Set(await this.deps.worktreeTops())
    const chats = await this.deps.listChats()
    let removed = 0
    for (const top of await this.deps.worktrees.list()) {
      if (tops.has(top) || chatUsing(top, chats) || this.merging(top)) continue
      // Made in the last hour, it may be a chat's still being set up, not saved with it yet.
      if (await touchedSince(top, Date.now() - SWEEP_QUIET_MS)) continue
      const tree = await orphanTree(top)
      if (!tree) continue
      const answer = await this.judge(tree).catch(() => null)
      if (!answer?.removable) continue
      const gone = await this.deps.worktrees
        .whileRemoving(top, () => removeJudged(tree, answer))
        .then(
          () => true,
          () => false,
        )
      if (gone) removed++
    }
    return removed
  }
}

/**
 * A worktree folder of ours with no chat: its repo from its `.git` file (`gitdir: <repo>/.git/
 * worktrees/<name>`), its branch from its name (`<repo>-<id8>` was made on `pockagent/<id8>`).
 */
async function orphanTree(top: string): Promise<ChatWorktree | null> {
  const gitFile = await readFile(join(top, '.git'), 'utf8').catch(() => null)
  const dir = gitFile?.match(/^gitdir: (.+)$/m)?.[1]?.trim()
  const at = dir?.lastIndexOf('/.git/worktrees/') ?? -1
  if (!dir || at < 0) return null
  const id = basename(top).match(/-([0-9a-f]{8})$/)?.[1]
  if (!id) return null
  return { path: top, top, branch: `pockagent/${id}`, repo: dir.slice(0, at) }
}

const sameKept = (a: Kept[] | undefined, b: Kept[]): boolean => JSON.stringify(a ?? []) === JSON.stringify(b)

/**
 * How a worktree looks, cheaply: its commit, its branch, the repo's stash and the branch on the
 * remotes, the index's and folder's times, and what GitHub said of its pull request. What would
 * change what kept it (a commit, a push, a stash dropped, files changed or removed, a merge)
 * changes one of these; an edit to a file already changed may not, and waits for `KEPT_AGAIN_MS`.
 */
async function lookOf(tree: ChatWorktree): Promise<string> {
  const head = await runGit(tree.top, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')
  const refs = await runGit(tree.repo, [
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    `refs/heads/${tree.branch}`,
    'refs/stash',
    `refs/remotes/*/${tree.branch}`,
  ]).catch(() => '')
  const dir = worktreeGitDir(tree.top)
  const index = dir ? ((await lstat(join(dir, 'index')).catch(() => null))?.mtimeMs ?? 0) : 0
  const top = (await lstat(tree.top).catch(() => null))?.mtimeMs ?? 0
  return JSON.stringify([head, refs, index, top, tree.pr?.state, tree.pr?.merged, tree.pr?.head])
}

/**
 * A worker's copy (hand_off) kept only for its commits goes anyway, its branch staying: its answer
 * named the branch for the parent to bring them in, whose `git cherry-pick` makes new commits, so
 * git would keep every copy that changed anything for good. Nothing is lost: the commits stay on
 * the branch. Only while the copy is on its branch's tip: commits on a detached HEAD would go.
 */
function keepBranchOnly(chat: Chat, answer: Settled): Settled {
  if (!chat.handOff || answer.removable || !answer.kept.every((k) => k.kind === 'commits')) return answer
  if (!answer.at.head || answer.at.head !== answer.at.branch) return answer
  return { ...answer, removable: true, branchDeletable: false, kept: [] }
}

/**
 * When `chat` was marked done, or null. A worker (hand_off) is never marked done itself: it's done
 * when its parent is, and its copy goes then.
 */
function doneWhen(chat: Chat | null | undefined, chats: Chat[]): number | null {
  if (!chat) return null
  if (!chat.handOff) return chat.archivedAt
  return chats.find((c) => c.id === chat.startedFrom)?.archivedAt ?? null
}
