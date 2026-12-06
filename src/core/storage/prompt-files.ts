import type { AttachmentInput, SavedPrompt } from '@shared/types'
import { readPdf } from '../ai/context/pdf'
import type { ChatStore } from './chat-store'

/** A saved prompt's files with their contents, to attach when it runs. A PDF says what's in it. */
export function promptFiles(store: ChatStore, prompt: SavedPrompt): Promise<AttachmentInput[]> {
  return Promise.all(
    prompt.attachments.map(async (a) => {
      const found = await store.getAttachmentData(a.id)
      if (!found) throw new Error(`${a.name} is no longer saved.`)
      const file = { kind: a.kind, name: a.name, mediaType: found.mediaType, data: found.data }
      return a.kind === 'pdf' ? { ...file, pdf: (await readPdf(a.name, found.data)).info } : file
    }),
  )
}
