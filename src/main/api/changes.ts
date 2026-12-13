import { join } from 'node:path'
import type { ApiGroups } from '@shared/api'
import type { ChangesPart, Message } from '@shared/types'
import type { Turn } from '@core/ai/harness/snapshot'
import { openInEditor } from '../editor'
import type { AppContext } from '../app-context'

const changesOf = (message: Message): ChangesPart | undefined =>
  message.parts.find((p): p is ChangesPart => p.type === 'changes')

/**
 * What Claude Code changed in a reply, and Undo (9.16). Undo puts the reply's files back as they
 * were before it, with the replies after it that changed them too (the plan names them first), and
 * leaves alone a file you changed since. Its session hears of it with the next message.
 */
export const changesApi = ({ store, snapshots, settings, emit }: AppContext): ApiGroups['changes'] => {
  /** The reply's turn, and the later replies in the chat whose changes aren't undone yet. */
  const turns = async (chatId: string, messageId: string): Promise<{ turn: Turn; later: Turn[]; message: Message }> => {
    const messages = await store.listMessages(chatId)
    const at = messages.findIndex((m) => m.id === messageId)
    const message = messages[at]
    const part = message && changesOf(message)
    if (!message || !part) throw new Error('That reply changed no files.')
    if (part.undone) throw new Error('Its changes were undone already.')
    const later = messages.slice(at + 1).flatMap((m): Turn[] => {
      const p = changesOf(m)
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
      return snapshots.diff(part.snapshot, path)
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
  }
}
