import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'
import type { ApiGroups } from '@shared/api'
import { commitFiles, openPullRequest, pushBranch, repoState, splitMessage } from '@core/folders/git-actions'
import { writeCommitMessage } from '@core/chats/commit-message'
import { byPockagent, messageText } from '@shared/message-parts'
import { repoRootOf } from '@core/ai/harness/trust'
import { findCommand } from './handoff'
import type { ChangesPart, Message } from '@shared/types'
import type { Turn } from '@core/ai/harness/snapshot'
import { openInEditor } from '../editor'
import type { AppContext } from '../app-context'

const changesOf = (message: Message): ChangesPart | undefined =>
  message.parts.find((p): p is ChangesPart => p.type === 'changes')

/** A reply to pockagent's message (15.9): the agent fixing a rebase's conflicts. */
const fixedConflicts = (messages: Message[], reply: Message): boolean =>
  byPockagent(messages.find((m) => m.id === reply.parentId))

/**
 * What Claude Code changed in a reply, and Undo (9.16). Undo puts the reply's files back as they
 * were before it, with the replies after it that changed them too (the plan names them first), and
 * leaves alone a file you changed since. Its session hears of it with the next message.
 */
export const changesApi = ({
  store,
  snapshots,
  settings,
  emit,
  providers,
  worktrees,
}: AppContext): ApiGroups['changes'] => {
  /** Where the reply worked, gone since: a chat's own worktree removed, or the folder itself. */
  const goneFrom = (part: ChangesPart): 'worktree' | 'folder' | null =>
    existsSync(part.snapshot.root) ? null : worktrees.holds(part.snapshot.root) ? 'worktree' : 'folder'
  const whereGone = (part: ChangesPart): string =>
    goneFrom(part) === 'worktree' ? 'Its worktree was removed since.' : 'Its folder isn’t there any more.'
  /** The reply's changes in a git repo, for Commit, Push and Open a pull request. */
  const inRepo = async (chatId: string, messageId: string) => {
    const messages = await store.listMessages(chatId)
    const at = messages.findIndex((m) => m.id === messageId)
    const part = at >= 0 ? changesOf(messages[at]!) : undefined
    if (!part) throw new Error('That reply changed no files.')
    if (part.snapshot.kind !== 'git') throw new Error('The folder isn’t a git repo.')
    if (goneFrom(part)) throw new Error(whereGone(part))
    // What's still the reply's: not the files Undo put back.
    const undone = new Set(part.undone?.files ?? [])
    const files = part.files.map((f) => f.path).filter((path) => !undone.has(path))
    const asked = messages.slice(0, at).findLast((m) => m.role === 'user')
    return { part, root: part.snapshot.root, files, asked: asked ? messageText(asked) : '' }
  }
  /** The reply's turn, and the later replies in the chat whose changes aren't undone yet. */
  const turns = async (chatId: string, messageId: string): Promise<{ turn: Turn; later: Turn[]; message: Message }> => {
    const messages = await store.listMessages(chatId)
    const at = messages.findIndex((m) => m.id === messageId)
    const message = messages[at]
    const part = message && changesOf(message)
    if (!message || !part) throw new Error('That reply changed no files.')
    if (fixedConflicts(messages, message))
      throw new Error('Those changes went into the rebased commits. To put the branch back, Undo the update.')
    if (part.undone) throw new Error('Its changes were undone already.')
    if (goneFrom(part)) throw new Error(`Its changes can’t be undone. ${whereGone(part)}`)
    // A conflict fix's changes are in the rebased commits, not for Undo to take back (15.9).
    const later = messages.slice(at + 1).flatMap((m): Turn[] => {
      const p = !fixedConflicts(messages, m) && changesOf(m)
      return p && !p.undone && p.snapshot.root === part.snapshot.root
        ? [{ id: m.id, snapshot: p.snapshot, files: p.files }]
        : []
    })
    return { turn: { id: message.id, snapshot: part.snapshot, files: part.files }, later, message }
  }
  return {
    diff: async (chatId, messageId, path) => {
      const message = (await store.listMessages(chatId)).find((m) => m.id === messageId)
      const part = message && changesOf(message)
      if (!part) throw new Error('That reply changed no files.')
      // A worktree removed since: its snapshots are commits in the repo it shared, still there.
      const folder =
        part.snapshot.kind === 'git' && goneFrom(part) === 'worktree' && (await store.getChat(chatId))?.folder
      const repo = folder ? repoRootOf(folder) : null
      return snapshots.diff(repo ? { ...part.snapshot, root: repo } : part.snapshot, path)
    },
    plan: async (chatId, messageId) => {
      const { turn, later } = await turns(chatId, messageId)
      return snapshots.plan(turn, later)
    },
    undo: async (chatId, messageId) => {
      const { turn, later, message } = await turns(chatId, messageId)
      const plan = await snapshots.undo(turn, later)
      // This reply's row, and the later ones whose files went back too, say so.
      const marks = new Map([[message.id, plan.restore], ...plan.later.map(({ id, files }) => [id, files] as const)])
      for (const m of await store.listMessages(chatId)) {
        const files = marks.get(m.id)
        if (!files) continue
        const parts = m.parts.map((p) =>
          p.type === 'changes' ? { ...p, undone: { files, kept: m.id === message.id ? plan.yours : [] } } : p,
        )
        emit({ type: 'message-updated', message: await store.updateMessage(m.id, { parts }) })
      }
      // Claude Code's session still thinks its edits are there: the next message tells it.
      const chat = await store.getChat(chatId)
      if (chat?.harnessSession && plan.restore.length) {
        const undone = [...new Set([...(chat.harnessSession.undone ?? []), ...plan.restore])]
        await store.updateChat(chatId, { harnessSession: { ...chat.harnessSession, undone } })
      }
      return plan
    },
    open: async (chatId, messageId, path) => {
      const message = (await store.listMessages(chatId)).find((m) => m.id === messageId)
      const part = message && changesOf(message)
      if (!part) return 'That reply changed no files.'
      return openInEditor(join(part.snapshot.root, path), settings.settings.editor)
    },
    gone: async (chatId, messageId) => {
      const message = (await store.listMessages(chatId)).find((m) => m.id === messageId)
      const part = message && changesOf(message)
      return part ? goneFrom(part) : null
    },
    repo: async (chatId, messageId) => {
      const found = await inRepo(chatId, messageId).catch(() => null)
      const after = found?.part.snapshot.kind === 'git' ? found.part.snapshot.after : undefined
      return found ? repoState(found.root, found.files, after) : null
    },
    commitMessage: async (chatId, messageId) => {
      const { part, files, asked } = await inRepo(chatId, messageId)
      const chat = await store.getChat(chatId)
      if (!chat) throw new Error('That chat isn’t there any more.')
      const diffs = await Promise.all(files.map((path) => snapshots.diff(part.snapshot, path).catch(() => '')))
      return writeCommitMessage(providers, chat, asked, diffs.join('\n'))
    },
    commit: async (chatId, messageId, message) => {
      const { root, files } = await inRepo(chatId, messageId)
      const pending = (await repoState(root, files)).uncommitted
      if (pending.length === 0) throw new Error('Its changes are committed already.')
      return commitFiles(root, pending, message)
    },
    push: async (chatId, messageId) => {
      const { root } = await inRepo(chatId, messageId)
      const { remote, branch } = await pushBranch(root)
      return `${remote}/${branch}`
    },
    pullRequest: async (chatId, messageId, message) => {
      const { root } = await inRepo(chatId, messageId)
      const gh = await findCommand('gh')
      if (!gh)
        throw new Error(
          'Opening a pull request needs GitHub’s `gh`. Install it with `brew install gh`, then sign in with `gh auth login`.',
        )
      const { title, body } = splitMessage(message)
      // On main, its commits go to a branch named for the chat first.
      const url = await openPullRequest(root, title, body, gh, `pockagent/${chatId.slice(0, 8)}`)
      await shell.openExternal(url)
      return url
    },
  }
}
