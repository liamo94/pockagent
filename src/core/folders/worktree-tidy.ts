import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { GhAnswer, Kept, Settled } from '@shared/settled'
import type { Chat, ChatWorktree } from '@shared/types'
import type { BranchPullRequest } from './github'
import { settled } from './settled'
import type { Worktrees } from './worktrees'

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

export interface TidyDeps {
  worktrees: Worktrees
  listChats(): Promise<Chat[]>
  /** Every chat's worktree top, deleted chats' too (`ChatStore.worktreeTops`). */
  worktreeTops(): Promise<string[]>
  saveWorktree(chatId: string, worktree: ChatWorktree): Promise<unknown>
  /** The branch's pull requests (`branchPullRequests`), or null without `gh`. */
  pullRequests(tree: ChatWorktree): Promise<GhAnswer<BranchPullRequest[]> | null>
  /** Whether a chat is replying: its worktree waits until it stops. */
  busy(chatId: string): boolean
  /** Settings → Tools → Tidy worktrees when done. */
  enabled(): boolean
  now?(): number
}

export type TidyOutcome = 'removed' | 'kept' | 'waiting'

export class WorktreeTidy {
  private timer: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  private again = false
  private sweptAt = 0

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
      if (!chat.archivedAt || now - chat.archivedAt < UNDO_GRACE_MS) continue
      if (!chat.worktree || chat.worktree === 'new' || chat.worktree.removedAt) continue
      await this.tidy(chat, chats).catch(() => {})
    }
    if (now - this.sweptAt >= SWEEP_EVERY_MS) {
      this.sweptAt = now
      await this.sweep().catch(() => {})
    }
  }

  /** Tidies one done chat's worktree: removed, kept (saying why), or waiting while it replies. */
  async tidy(chat: Chat, chats: Chat[]): Promise<TidyOutcome> {
    const tree = chat.worktree as ChatWorktree
    // A copy sharing it (none should) keeps it, and so does a chat replying in it.
    const shared = chats.some(
      (other) =>
        other.id !== chat.id &&
        !!other.worktree &&
        other.worktree !== 'new' &&
        !other.worktree.removedAt &&
        other.worktree.top === tree.top,
    )
    if (shared || this.deps.busy(chat.id)) return 'waiting'
    const answer = await this.judge(tree)
    if (!answer.removable) {
      if (!sameKept(tree.kept, answer.kept)) await this.deps.saveWorktree(chat.id, { ...tree, kept: answer.kept })
      return 'kept'
    }
    await this.deps.worktrees.tidy(tree, answer.gone, answer.branchDeletable)
    await this.deps.saveWorktree(chat.id, {
      ...tree,
      kept: undefined,
      removedAt: this.now(),
      ...(answer.branchDeletable && { branchDeleted: true }),
    })
    return 'removed'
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
    let removed = 0
    for (const top of await this.deps.worktrees.list()) {
      if (tops.has(top)) continue
      const tree = await orphanTree(top)
      if (!tree) continue
      const answer = await this.judge(tree).catch(() => null)
      if (!answer?.removable) continue
      await this.deps.worktrees.tidy(tree, answer.gone, answer.branchDeletable).then(
        () => removed++,
        () => {},
      )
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
