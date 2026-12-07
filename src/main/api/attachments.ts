import { readDocument } from '@core/ai/context/office'
import { readPdf } from '@core/ai/context/pdf'
import { fetchLink } from '@core/ai/context/web-page'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { DOCUMENT_FORMATS, documentFormat } from '@shared/documents'
import { checkAttachments } from '../attachments'

export const attachmentsApi = ({ transcriber, store }: AppContext): ApiGroups['attachments'] => ({
  describePdf: async (name, data) => {
    checkAttachments([{ kind: 'pdf', name, mediaType: 'application/pdf', data }])
    return (await readPdf(name, data)).info
  },
  describeDocument: async (name, data) => {
    const format = documentFormat(name)
    if (!format) throw new Error(`${name} isn’t a Word, Excel or PowerPoint file.`)
    checkAttachments([{ kind: 'document', name, mediaType: DOCUMENT_FORMATS[format].mediaType, data }])
    return readDocument(name, format, data).info
  },
  transcribe: async (name, data, seconds, chatId) => {
    const done = await transcriber.transcribe({ name, data, seconds, chatId })
    return {
      kind: 'audio',
      name: done.name,
      mediaType: done.mediaType,
      data: done.data,
      audio: { ...done.info, transcript: done.text },
    }
  },
  text: async (id) => {
    const found = await store.getAttachmentData(id)
    if (!found) return null
    // A page's Markdown is the attachment itself; a transcript is saved beside the audio.
    return found.text ?? (found.mediaType === 'text/markdown' ? new TextDecoder().decode(found.data) : null)
  },
  fetchLink: async (url) => {
    const fetched = await fetchLink(url)
    if (fetched.kind === 'file') return { file: fetched }
    const { info, text } = fetched
    return {
      page: {
        kind: 'page',
        name: info.title,
        mediaType: 'text/markdown',
        data: new TextEncoder().encode(text),
        page: info,
      },
    }
  },
})
