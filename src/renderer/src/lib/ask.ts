import { toast } from 'sonner'
import { findSecrets, Masks, maskSecrets } from '@shared/secrets'
import { newChatStart } from '@shared/command-context'
import type { AttachmentInput, ModelRef, NewChat, ReplyFormat } from '@shared/types'
import { api, reportErrors } from './api'
import { masksFor } from './secrets'
import { useStore } from './store'

/**
 * Asking from ⌘K (8.15e): what you typed goes as a new chat, a quick answer, or into the chat on
 * screen. Secrets in it are masked first, as the composer would ask you to, and in a fact or a
 * note it keeps, as Memory and Pins would. Not with Check for secrets off.
 */

const checks = (): boolean => useStore.getState().settings?.checkSecrets ?? true

/**
 * `text` with its secrets masked with `masks`: a chat's (null: the new chat's), so pasting back
 * restores them, or a fact's own.
 */
const masked = (text: string, masks: Masks | string | null): string =>
  checks() ? maskSecrets(text, findSecrets(text), masks instanceof Masks ? masks : masksFor(masks)) : text

/** What a toast adds when `saved` had secrets masked. */
const maskedNote = (typed: string, saved: string): string => (saved === typed ? '' : ' Its secrets were masked.')

/** A new chat with `text` as its first message, on `model` if given, else the default. */
export async function askInNewChat(text: string, model?: ModelRef): Promise<void> {
  const { openChat, setModel, send } = useStore.getState()
  await openChat(null)
  if (model) await setModel(model)
  await send(masked(text, null), [])
}

/** `text` sent in the chat on screen. */
export async function askInThisChat(text: string): Promise<void> {
  const chatId = useStore.getState().currentChatId
  if (!chatId) return askInNewChat(text)
  await useStore.getState().send(masked(text, chatId), [])
}

/** A quick answer (⌃⌥Q) to `text`: the compact answer view opens with it asked. */
export async function askQuickly(text: string): Promise<void> {
  await api.commands.run('quick-answer')
  await useStore.getState().askQuick(text, checks())
}

/** Keeps `text` as a memory fact, with Undo. */
export async function rememberText(typed: string): Promise<void> {
  const text = masked(typed, new Masks())
  const memory = await api.memory.add(text)
  toast(`Remembered “${text}”.${maskedNote(typed, text)}`, {
    action: { label: 'Undo', onClick: () => reportErrors(api.memory.delete(memory.id)) },
  })
}

/** Pins `text` to the chat on screen as a note. */
export async function pinText(typed: string): Promise<void> {
  const chatId = useStore.getState().currentChatId
  if (!chatId) return
  const text = masked(typed, chatId)
  await api.pins.add(chatId, { name: 'Note', text, messageId: null })
  toast(`Pinned to this chat.${maskedNote(typed, text)}`)
}

/** Links the chat on screen to the folder `typed` names, the way Link folder… takes a path. */
export async function linkTypedFolder(typed: string): Promise<void> {
  const { setFolder, chats, currentChatId, draftFolder } = useStore.getState()
  const from = chats.find((c) => c.id === currentChatId)?.folder ?? draftFolder
  const folder = await api.folders.find(typed, from)
  if (!folder) return void toast.error(`There’s no folder at ${typed}.`)
  await setFolder(folder)
}

/**
 * `text` as a background task (9.14): a new chat that runs without opening, and pings you when it's
 * done. Started from a chat, it takes that chat's model, instructions, folder and Web toggle; from
 * anywhere else, a new chat's. Secrets in it are masked, as sending would ask, unless the composer
 * has already asked (`checked`), where you may have said to send them. `format`: the composer's reply shape.
 */
export async function startInBackground(
  typed: string,
  files: AttachmentInput[] = [],
  fromChatId: string | null = null,
  { checked = false, format = null }: { checked?: boolean; format?: ReplyFormat | null } = {},
): Promise<void> {
  const state = useStore.getState()
  const chat = fromChatId ? state.chats.find((c) => c.id === fromChatId) : undefined
  const start: NewChat = chat
    ? {
        model: chat.model,
        systemPrompt: chat.systemPrompt,
        reasoning: chat.reasoning,
        personaId: chat.personaId,
        folder: chat.folder,
        webSearch: chat.webSearch,
        worksInFolder: chat.worksInFolder,
      }
    : {
        ...newChatStart(state),
        folder: state.draftFolder,
        webSearch: state.draftWebSearch,
        worksInFolder: state.draftWorksInFolder,
        harnessMode: state.draftHarnessMode,
      }
  const text = checked ? typed : masked(typed, null)
  const chatId = await api.quick.task(text, start, files, format)
  const first = text.trim().split('\n')[0]!
  toast('Started in the background. You’ll be told when it’s done.', {
    description: first.length > 80 ? `${first.slice(0, 80)}…` : first,
    action: { label: 'Open', onClick: () => void useStore.getState().openChat(chatId) },
  })
}
