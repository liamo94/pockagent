import type { AttachmentInput, SavedPrompt } from '@shared/types'
import type { ChatStore } from './chat-store'

/** A saved prompt's files with their contents, to attach when it runs. */
export function promptFiles(store: ChatStore, prompt: SavedPrompt): Promise<AttachmentInput[]> {
  return Promise.all(
    prompt.attachments.map(async (a) => {
      const found = await store.getAttachmentData(a.id)
      if (!found) throw new Error(`${a.name} is no longer saved.`)
      return { kind: a.kind, name: a.name, mediaType: found.mediaType, data: found.data }
    }),
  )
}
