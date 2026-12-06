import { readPdf } from '@core/ai/context/pdf'
import type { ApiGroups } from '@shared/api'
import { checkAttachments } from '../attachments'

export const attachmentsApi = (): ApiGroups['attachments'] => ({
  describePdf: async (name, data) => {
    checkAttachments([{ kind: 'pdf', name, mediaType: 'application/pdf', data }])
    return (await readPdf(name, data)).info
  },
})
