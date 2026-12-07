/**
 * Office files: Word, Excel and PowerPoint, turned into text on your Mac when you attach them
 * (core/ai/context/office.ts), since no model reads them directly. The original is kept too.
 * See docs/concepts/context.md.
 */

export type DocumentFormat = 'word' | 'excel' | 'powerpoint'

export const DOCUMENT_FORMATS: Record<DocumentFormat, { name: string; extension: string; mediaType: string }> = {
  word: {
    name: 'Word',
    extension: 'docx',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  excel: {
    name: 'Excel',
    extension: 'xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  powerpoint: {
    name: 'PowerPoint',
    extension: 'pptx',
    mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
}

const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** The Office format a file name says it is, or null. */
export const documentFormat = (name: string): DocumentFormat | null =>
  (Object.keys(DOCUMENT_FORMATS) as DocumentFormat[]).find(
    (f) => DOCUMENT_FORMATS[f].extension === extensionOf(name),
  ) ?? null

const IWORK: Record<string, string> = { pages: 'Pages', numbers: 'Numbers', key: 'Keynote' }
/** Office's formats from before 2007, which are binary rather than zipped XML. */
const OLD_OFFICE: Record<string, DocumentFormat> = { doc: 'word', xls: 'excel', ppt: 'powerpoint' }

/**
 * What to say about a file in a format we can't read but you can save as one we can: Pages,
 * Numbers and Keynote, and Office's older formats (`.doc`, `.xls`, `.ppt`). Null for any other file.
 */
export function exportTip(name: string): string | null {
  const extension = extensionOf(name)
  const old = OLD_OFFICE[extension]
  if (old) {
    const { name: app, extension: modern } = DOCUMENT_FORMATS[old]
    return `pockagent can’t read older ${app} files (.${extension}) yet. In ${app}, choose File › Save As and pick .${modern}, then attach that.`
  }
  const app = IWORK[extension]
  if (!app) return null
  const to = app === 'Numbers' ? 'Excel or CSV' : app === 'Keynote' ? 'PowerPoint or PDF' : 'Word or PDF'
  return `pockagent can’t read ${app} files yet. In ${app}, choose File › Export To › ${to}, then attach that.`
}

/** A short description for a chip: "1,200 words", "3 sheets", "12 slides". */
export function documentSummary(info: { format: DocumentFormat; words: number; parts: number }): string {
  const count = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`
  if (info.format === 'excel') return count(info.parts, 'sheet')
  if (info.format === 'powerpoint') return count(info.parts, 'slide')
  return count(info.words, 'word')
}
