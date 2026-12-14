import { appText } from '@shared/came-from'
import { toast } from 'sonner'
import { namedTranscript } from '@shared/audio'
import type { AttachmentFile, AttachmentKind, AudioInfo, ChatLink, DocumentPicture, PageInfo } from '@shared/types'
import { api, reportErrors } from './api'
import { useStore, type AttachmentTextKind } from './store'

/**
 * What you can do with an attachment, sent or still in the composer. Clicking shows the original:
 * Quick Look for a file, your browser for a page, the tree for a folder. The ⋯ menu adds what the
 * model reads of it, opening it in its app, and saving it.
 */

export interface AttachmentMenuItem {
  label: string
  run: () => void
}

export interface AttachmentActions {
  open?: () => void
  /** What clicking does, for its tooltip and screen readers: "Quick Look". */
  openLabel?: string
  menu: AttachmentMenuItem[]
}

/** Which attachments have text of their own the model reads, other than the file itself. */
const TEXT_KINDS: Partial<Record<AttachmentKind, AttachmentTextKind>> = {
  audio: 'audio',
  page: 'page',
  pdf: 'pdf',
  document: 'document',
  folder: 'folder',
  chat: 'chat',
  skill: 'skill',
}

export function attachmentActions(
  a: {
    kind: AttachmentKind
    name: string
    mediaType: string
    page?: PageInfo
    chat?: ChatLink
    described?: boolean
    document?: { pictures?: DocumentPicture[]; noPictures?: boolean }
    /** One in the composer you chose to send without its pictures (8.10). */
    noPictures?: boolean
    audio?: AudioInfo
  },
  /** A saved attachment's ID, or one in the composer with its bytes, and its text if it has some. */
  from: { id: string } | { data: Uint8Array; text?: string },
): AttachmentActions {
  const file: AttachmentFile =
    'id' in from
      ? { id: from.id, name: a.name }
      : { kind: a.kind, name: a.name, mediaType: a.mediaType, data: from.data }
  // An image has text of its own once it's described (6.29).
  const textKind = TEXT_KINDS[a.kind] ?? (a.kind === 'image' && (a.described || 'text' in from) ? 'image' : undefined)
  // A skill in the composer is its instructions (9.8).
  const draftText =
    'id' in from ? undefined : (from.text ?? (a.kind === 'skill' ? new TextDecoder().decode(from.data) : undefined))
  const read: AttachmentMenuItem | null =
    textKind && ('id' in from || draftText !== undefined)
      ? {
          label: 'What the model reads',
          run: () => {
            // A Word or PowerPoint file shows its pictures where they sat (8.10).
            const list = a.document?.pictures
            const show = (text: string | null): void =>
              useStore.getState().showAttachmentText({
                name: a.name,
                // A sent recording's speakers by the names you gave them (8.14).
                text: 'id' in from ? namedTranscript(text ?? '', a.audio?.names) : (text ?? ''),
                kind: textKind,
                ...(list?.length && { pictures: { list, file, off: !!(a.document?.noPictures || a.noPictures) } }),
              })
            if ('id' in from) reportErrors(api.attachments.text(from.id).then(show))
            else show(draftText ?? '')
          },
        }
      : null
  const save: AttachmentMenuItem = {
    label: 'Save as…',
    run: () => reportErrors(api.attachments.saveAs(file).then((saved) => saved && toast(`Saved ${saved}.`))),
  }

  if (a.kind === 'folder') return { open: read?.run, openLabel: 'Show its tree', menu: [] }
  // The app you came from (10.1) is one line from pockagent; that's all there is to show.
  if (a.kind === 'app') {
    const line: AttachmentMenuItem = {
      label: 'What the model reads',
      run: () => useStore.getState().showAttachmentText({ name: a.name, text: appText(a.name), kind: 'app' }),
    }
    return { open: line.run, openLabel: 'What the model reads', menu: [line] }
  }
  // A linked chat (8.4) opens that chat; what the model reads is its summary or full text.
  if (a.kind === 'chat' && a.chat) {
    const chatId = a.chat.chatId
    const open: AttachmentMenuItem = {
      label: 'Open the chat',
      run: () => {
        if (!useStore.getState().chats.some((c) => c.id === chatId)) return void toast('That chat has been deleted.')
        void useStore.getState().openChat(chatId)
      },
    }
    return { open: open.run, openLabel: 'Open the chat', menu: [open, ...(read ? [read] : [])] }
  }
  if (a.kind === 'page' && a.page) {
    const url = a.page.url
    // Links opened from the window go to your browser (main/window.ts).
    const visit: AttachmentMenuItem = { label: 'Open the page', run: () => void window.open(url) }
    return { open: visit.run, openLabel: 'Open the page', menu: [visit, ...(read ? [read] : []), save] }
  }
  const look: AttachmentMenuItem = { label: 'Quick Look', run: () => reportErrors(api.attachments.open(file, 'look')) }
  const inApp: AttachmentMenuItem = {
    label: 'Open in its app',
    run: () => reportErrors(api.attachments.open(file, 'app')),
  }
  return { open: look.run, openLabel: 'Quick Look', menu: [look, ...(read ? [read] : []), inApp, save] }
}
