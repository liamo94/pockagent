import { providerKind } from './accounts'
import { HARNESSES } from './needs-harness'
import type { Chat } from './types'

/**
 * A chat's own worktree (shared by main and the window): whether it's where the chat's files are,
 * and the folder that makes them. Only a harness working in the folder (Claude Code, Codex) uses
 * one, as the chat runner has it (`worksIn`): a chat model reads the folder itself.
 */

type WorktreeChat = Pick<Chat, 'worktree' | 'worksInFolder' | 'folder' | 'model'>

/** Whether `chat` works in its own worktree, made or still to make. */
export const inOwnWorktree = (chat: WorktreeChat): boolean =>
  !!chat.worktree && chat.worksInFolder && !!chat.folder && HARNESSES.includes(providerKind(chat.model.providerId))

/**
 * Where `chat`'s files are, for `!` commands, the `@` menu, Link code and the branch chip: its own
 * worktree's folder once it's made, else its folder. A worktree still to make (`new`) is the
 * folder's until it is: `chats.ownWorktree` makes it.
 */
export const filesFolder = (chat: WorktreeChat): string | null =>
  inOwnWorktree(chat) && chat.worktree && chat.worktree !== 'new' ? chat.worktree.path : chat.folder
