import type { AttachmentInput, SavedPrompt } from '@shared/types'
import { documentFormat, type DocumentFormat } from '@shared/documents'
import { readZipped } from '../ai/context/document-reader'
import type { ReadDocument } from '../ai/context/office'
import { readPdf } from '../ai/context/pdf'
import type { ChatStore } from './chat-store'

/**
 * A saved prompt's files with their contents, to attach when it runs. A PDF says what's in it,
 * audio brings the transcript written when it was added, so it isn't transcribed again, and an
 * image its description, for models that can't see (6.37).
 */
export function promptFiles(
  store: ChatStore,
  prompt: SavedPrompt,
  /** Reads a document: DocumentReader in the app, for the formats only macOS reads (8.11). */
  read: (name: string, format: DocumentFormat, data: Uint8Array) => Promise<ReadDocument> = async (...args) =>
    readZipped(...args),
): Promise<AttachmentInput[]> {
  return Promise.all(
    prompt.attachments.map(async (a) => {
      const found = await store.getAttachmentData(a.id)
      if (!found) throw new Error(`${a.name} is no longer saved.`)
      const file = { kind: a.kind, name: a.name, mediaType: found.mediaType, data: found.data }
      if (a.kind === 'pdf') return { ...file, pdf: (await readPdf(a.name, found.data)).info }
      if (a.kind === 'audio' && a.audio) return { ...file, audio: { ...a.audio, transcript: found.text ?? '' } }
      if (a.kind === 'image' && found.text) return { ...file, description: found.text }
      const format = a.kind === 'document' ? documentFormat(a.name) : null
      return format ? { ...file, document: (await read(a.name, format, found.data)).info } : file
    }),
  )
}
