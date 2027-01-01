import { currentModelInfo } from '@shared/command-context'
import { folderTokenLimit } from '@shared/folders'
import { CHARS_PER_TOKEN } from '@shared/token-estimate'
import type { AttachmentInput, ChatLink } from '@shared/types'
import { api } from './api'
import { addWhile } from './attach'
import { formatTokens } from './format'
import { useStore, type DraftAttachment } from './store'

/**
 * Linking another chat into a message (8.4): a chip in the composer that sends that chat's summary
 * (written once by the small summary model, as the chip waits) or its full text, under its title.
 * It goes with the message, like a file, and the linked chat lists what links to it.
 */

/** The linked chat's text in `form`, as an attachment. Full text has to fit in half the model's room. */
async function linkFor(chatId: string, form: LinkForm): Promise<AttachmentInput> {
  const { title, text } = await api.chats.linkText(chatId, form)
  const limit = folderTokenLimit(currentModelInfo(useStore.getState()) ?? undefined)
  const tokens = Math.ceil(text.length / CHARS_PER_TOKEN)
  if (form === 'full' && limit !== null && tokens > limit)
    throw new Error(
      `“${title}” is too long to send in full (${formatTokens(tokens)} tokens). Send its summary instead.`,
    )
  const chat: ChatLink = { chatId, title, form }
  return { kind: 'chat', name: title, mediaType: 'text/markdown', data: new TextEncoder().encode(text), chat }
}

/** The forms you link a chat in: its last message is only ever passed on by pockagent. */
export type LinkForm = Exclude<ChatLink['form'], 'reply'>

const WAITING: Record<LinkForm, string> = { summary: 'Summarising…', full: 'Copying…' }

/**
 * Links `chatId` into a chat's draft (`to`, null for the new chat), as its summary unless `form`
 * says otherwise. `mentioned`: the title written as `@Its title` in the text, which shows as a
 * link there in place of a chip (composer-mentions.tsx).
 */
export function linkChat(
  chatId: string,
  to: string | null,
  { form = 'summary', mentioned }: { form?: LinkForm; mentioned?: string } = {},
): void {
  const title = useStore.getState().chats.find((c) => c.id === chatId)?.title ?? 'Chat'
  const placeholder: AttachmentInput = {
    kind: 'chat',
    name: title,
    mediaType: 'text/markdown',
    data: new Uint8Array(),
    chat: { chatId, title, form },
  }
  void addWhile(to, placeholder, WAITING[form], () => linkFor(chatId, form), mentioned)
}

/**
 * Sends a linked chat's chip in the draft as the other form, or (the same form) writes its summary
 * again, in place. On a failure the chip stays as it was.
 */
export async function relinkChat(to: string | null, key: number, form: LinkForm): Promise<void> {
  const { updateDraft } = useStore.getState()
  const change = (patch: Partial<DraftAttachment>): void =>
    updateDraft(to, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) => (p.key === key ? { ...p, ...patch } : p)),
    }))
  const link = useStore.getState().drafts[to ?? '']?.attachments.find((p) => p.key === key)?.input.chat
  if (!link) return
  change({ waiting: WAITING[form] })
  try {
    change({ input: await linkFor(link.chatId, form), waiting: undefined })
  } catch (error) {
    change({ waiting: undefined })
    throw error
  }
}

/** Starts a new chat with this one linked into it, ready to type a follow-up, in the same folder. */
export async function newLinkedChat(): Promise<void> {
  const { currentChatId, chats, openChat } = useStore.getState()
  const chat = chats.find((c) => c.id === currentChatId)
  if (!chat) return
  await openChat(null)
  await useStore.getState().setFolder(chat.folder)
  linkChat(chat.id, null)
}
