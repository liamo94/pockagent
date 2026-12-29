import { providerKind } from './accounts'
import { HARNESSES } from './needs-harness'
import { isWithin } from './projects'
import type { Chat, ChatWorktree, WorktreePullRequest, WorktreeSetup } from './types'

/**
 * A chat's own worktree (shared by main and the window): whether it's where the chat's files are,
 * and the folder that makes them. Only a harness working in the folder (Claude Code, Codex) uses
 * one, as the chat runner has it (`worksIn`): a chat model reads the folder itself.
 */

type WorktreeChat = Pick<Chat, 'worktree' | 'worksInFolder' | 'folder' | 'model'>

/** Whether a harness works in `chat`'s folder (Claude Code, Codex, with the hammer on). */
const harnessWorks = (chat: WorktreeChat): boolean =>
  chat.worksInFolder && !!chat.folder && HARNESSES.includes(providerKind(chat.model.providerId))

/** Whether `chat` works in its own worktree, made or still to make. */
export const inOwnWorktree = (chat: WorktreeChat): boolean => !!chat.worktree && harnessWorks(chat)

/**
 * A chat's own worktree whose branch is still there, the merged watch's to ask about (15.3b): with
 * the worktree removed too (Worktrees…, or tidied and then not done), as the branch's pull request
 * can still merge. Not once the branch went, which only a merged one does.
 */
export const branchWatched = (worktree: Chat['worktree'] | undefined): ChatWorktree | null =>
  worktree && worktree !== 'new' && !worktree.branchDeleted ? worktree : null

/** The chat's branch's pull request as last heard, while its branch is watched. */
export const watchedPr = (worktree: Chat['worktree'] | undefined): WorktreePullRequest | null =>
  branchWatched(worktree)?.pr ?? null

/**
 * Another chat replying right now in the folder `chat` works in, neither with a worktree of its own
 * (15.1c): their edits land in the same files. The same folder, or one inside the other. Null for
 * none.
 */
export function busyAlongside<C extends WorktreeChat & Pick<Chat, 'id' | 'deletedAt'>>(
  chat: C,
  chats: C[],
  busy: (chatId: string) => boolean,
): C | null {
  if (!harnessWorks(chat) || chat.worktree) return null
  const here = chat.folder!
  return (
    chats.find(
      (other) =>
        other.id !== chat.id &&
        !other.deletedAt &&
        harnessWorks(other) &&
        !other.worktree &&
        (isWithin(other.folder!, here) || isWithin(here, other.folder!)) &&
        busy(other.id),
    ) ?? null
  )
}

/**
 * A chat other than `except` that removing the worktree at `top` would leave without its files: one
 * whose own worktree it is too (none should be), or one not done whose folder is in it (Link this
 * chat to it, or New chat there, in Worktrees… and Branches…), which nothing would make again. Tidy,
 * Clean up merged and Remove leave such a worktree alone (Review 1 of Phase 15).
 */
export function chatUsing<C extends Pick<Chat, 'id' | 'folder' | 'worktree' | 'archivedAt' | 'deletedAt'>>(
  top: string,
  chats: C[],
  except?: string,
): C | null {
  return (
    chats.find((chat) => {
      if (chat.id === except || chat.deletedAt) return false
      const own = chat.worktree && chat.worktree !== 'new' && !chat.worktree.removedAt ? chat.worktree : null
      if (own?.top === top) return true
      // Its own worktree elsewhere is where it works, whatever its folder.
      return !own && !chat.archivedAt && !!chat.folder && isWithin(chat.folder, top)
    }) ?? null
  )
}

/**
 * Whether `worktree` is still to make: `new`, or removed when its chat was done (15.3), to make
 * again at the same path when the chat next uses it.
 */
export const toMake = (worktree: Chat['worktree']): boolean =>
  worktree === 'new' || (!!worktree && !!worktree.removedAt)

/**
 * Where `chat`'s files are, for `!` commands, the `@` menu, Link code and the branch chip: its own
 * worktree's folder once it's made, else its folder. A worktree still to make (`new`, or removed
 * when the chat was done) is the folder's until it is: `chats.filesFolder` makes it.
 */
export const filesFolder = (chat: WorktreeChat): string | null =>
  inOwnWorktree(chat) && chat.worktree && !toMake(chat.worktree) && chat.worktree !== 'new'
    ? chat.worktree.path
    : chat.folder

/**
 * What setting up a chat's new worktree did (15.1b), in a line: "Copied .env, then ran pnpm
 * install". `failed` when its command didn't succeed, so the line can say so in red.
 */
export function setupSummary(setup: WorktreeSetup): { text: string; failed: boolean } {
  const copied = setup.copied.length ? `Copied ${setup.copied.join(', ')}` : ''
  const failed = !!setup.command && setup.exitCode !== 0
  const ended =
    setup.exitCode === 0
      ? ''
      : setup.timedOut
        ? ', which timed out'
        : setup.exitCode == null
          ? ', which was stopped'
          : `, which failed (exit ${setup.exitCode})`
  // A long command shortened: the line says what ran, not every flag.
  const command = setup.command && setup.command.length > 40 ? `${setup.command.slice(0, 39)}…` : setup.command
  const how = command ? `ran ${command}${ended}` : ''
  const first = copied && how ? `${copied}, then ${how}` : copied || (how && `R${how.slice(1)}`)
  const text = [first, setup.missing.length ? `Not found: ${setup.missing.join(', ')}` : ''].filter(Boolean).join('. ')
  return { text, failed }
}
