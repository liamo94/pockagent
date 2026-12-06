import { readDocument } from '@core/ai/context/office'
import { readPdf } from '@core/ai/context/pdf'
import type { ApiGroups } from '@shared/api'
import { DOCUMENT_FORMATS, documentFormat } from '@shared/documents'
import { checkAttachments } from '../attachments'

export const attachmentsApi = (): ApiGroups['attachments'] => ({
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
})
