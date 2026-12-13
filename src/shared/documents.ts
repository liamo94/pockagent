import type { DocumentPicture, Message } from './types'

/**
 * Documents: Word, Excel and PowerPoint, their older and OpenDocument cousins, RTF, and Pages,
 * Numbers and Keynote, turned into text on your Mac when you attach them (core/ai/context/), since
 * no model reads them directly. The original is kept too, and Word's and PowerPoint's pictures go
 * to models that see, where they sat in the text (8.10). See docs/concepts/context.md.
 */

/** What's in a document, whatever its file: text, sheets or slides. */
export type DocumentFormat = 'word' | 'excel' | 'powerpoint'

/** Office's own formats, one for each kind of document. */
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

/**
 * How a kind of file is read (8.11): `office` and `odf` are zipped XML, read in the worker;
 * `textutil` is macOS's converter, for `.doc` and RTF; `spotlight` is the text macOS's Spotlight
 * importers find, without tables or slides (and an old Excel file's words without its numbers).
 */
export type DocumentReading = 'office' | 'odf' | 'textutil' | 'spotlight'

/** The apps that can open a file and export it in an Office format, for its tables, slides and pictures. */
export type ExportApp = 'Pages' | 'Numbers' | 'Keynote'

export interface DocumentType {
  format: DocumentFormat
  /** What the chip calls it: "Word", "Excel 97", "Pages". */
  name: string
  mediaType: string
  reading: DocumentReading
  /** The app that can export it as Office's own format, when it's read without its structure. */
  app?: ExportApp
}

const office = (format: DocumentFormat): DocumentType => ({ format, ...DOCUMENT_FORMATS[format], reading: 'office' })

/** Every document pockagent reads, by extension. */
export const DOCUMENT_TYPES: Record<string, DocumentType> = {
  docx: office('word'),
  xlsx: office('excel'),
  pptx: office('powerpoint'),
  // With macros, which aren't run or read; the rest is the same XML.
  docm: { ...office('word'), mediaType: 'application/vnd.ms-word.document.macroEnabled.12' },
  xlsm: { ...office('excel'), mediaType: 'application/vnd.ms-excel.sheet.macroEnabled.12' },
  pptm: { ...office('powerpoint'), mediaType: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12' },
  odt: { format: 'word', name: 'OpenDocument', mediaType: 'application/vnd.oasis.opendocument.text', reading: 'odf' },
  ods: {
    format: 'excel',
    name: 'OpenDocument',
    mediaType: 'application/vnd.oasis.opendocument.spreadsheet',
    reading: 'odf',
  },
  odp: {
    format: 'powerpoint',
    name: 'OpenDocument',
    mediaType: 'application/vnd.oasis.opendocument.presentation',
    reading: 'odf',
  },
  doc: { format: 'word', name: 'Word 97', mediaType: 'application/msword', reading: 'textutil', app: 'Pages' },
  rtf: { format: 'word', name: 'RTF', mediaType: 'application/rtf', reading: 'textutil' },
  xls: {
    format: 'excel',
    name: 'Excel 97',
    mediaType: 'application/vnd.ms-excel',
    reading: 'spotlight',
    app: 'Numbers',
  },
  ppt: {
    format: 'powerpoint',
    name: 'PowerPoint 97',
    mediaType: 'application/vnd.ms-powerpoint',
    reading: 'spotlight',
    app: 'Keynote',
  },
  pages: {
    format: 'word',
    name: 'Pages',
    mediaType: 'application/vnd.apple.pages',
    reading: 'spotlight',
    app: 'Pages',
  },
  numbers: {
    format: 'excel',
    name: 'Numbers',
    mediaType: 'application/vnd.apple.numbers',
    reading: 'spotlight',
    app: 'Numbers',
  },
  key: {
    format: 'powerpoint',
    name: 'Keynote',
    mediaType: 'application/vnd.apple.keynote',
    reading: 'spotlight',
    app: 'Keynote',
  },
}

const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** The kind of document a file name says it is, or null for one pockagent doesn't read as a document. */
export const documentType = (name: string): DocumentType | null => DOCUMENT_TYPES[extensionOf(name)] ?? null

/** What a file name says is in it, text, sheets or slides, or null when it isn't a document. */
export const documentFormat = (name: string): DocumentFormat | null => documentType(name)?.format ?? null

/**
 * What to do about a document that couldn't be read at all (locked, broken, or nothing found in
 * it): save or export it as Office's own format, which reads best. Null for Office's own formats.
 */
export function exportTip(name: string): string | null {
  const type = documentType(name)
  if (!type || type.reading === 'office') return null
  const { name: office, extension } = DOCUMENT_FORMATS[type.format]
  if (type.app && type.name === type.app) {
    return `In ${type.app}, choose File › Export To › ${office}, then attach that.`
  }
  return `Open it in ${office}${type.app ? ` or ${type.app}` : ''} and save it as .${extension}, then attach that.`
}

const count = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

/** A short description for a chip: "1,200 words", "3 sheets", "12 slides · 8 pictures". */
export function documentSummary(info: {
  format: DocumentFormat
  words: number
  parts: number
  pictures?: DocumentPicture[]
}): string {
  const pictures = info.pictures?.length ? ` · ${count(info.pictures.length, 'picture')}` : ''
  if (info.format === 'excel') return count(info.parts, 'sheet')
  if (info.format === 'powerpoint') return count(info.parts, 'slide') + pictures
  return count(info.words, 'word') + pictures
}

/**
 * What a document's chip says after its kind, and why on hover: "12 slides · 8 pictures", "·
 * without pictures" when you turned them off, "· 8 pictures, not seen" when the model can't see,
 * and "1,200 words · text only" for one read without its structure (8.11), saying which app
 * (`how.app`) can read all of it.
 */
export function documentLine(
  info: {
    format: DocumentFormat
    words: number
    parts: number
    pictures?: DocumentPicture[]
    charts?: number
    textOnly?: boolean
    from?: string
  },
  how: { off?: boolean | undefined; sees: boolean; app?: ExportApp | undefined },
): { text: string; title: string } {
  if (info.textOnly) {
    const numbers = info.format === 'excel'
    const read = numbers
      ? 'Only its words were found, none of its numbers'
      : 'Its text was found without its tables, slides or pictures'
    const app = how.app ? ` ⋯ › Read with ${how.app} opens it in ${how.app} and reads all of it.` : ''
    return {
      text: `${count(info.words, 'word')} · ${numbers ? 'no numbers' : 'text only'}`,
      title: `${read}, by macOS’s Spotlight.${app}`,
    }
  }
  const line = picturesLine(info, how)
  return info.from ? { ...line, title: `${line.title} Exported from ${info.from}.` } : line
}

function picturesLine(
  info: { format: DocumentFormat; words: number; parts: number; pictures?: DocumentPicture[]; charts?: number },
  how: { off?: boolean | undefined; sees: boolean },
): { text: string; title: string } {
  const pictures = info.pictures?.length ?? 0
  const charts =
    info.charts === 1
      ? ' Its chart goes as a table of its numbers.'
      : info.charts
        ? ` Its ${info.charts} charts go as tables of their numbers.`
        : ''
  const base = 'Sent as its text: formatting is left out.'
  if (!pictures) return { text: documentSummary(info), title: base + charts }
  const without = documentSummary({ ...info, pictures: [] })
  if (how.off)
    return {
      text: `${without} · without pictures`,
      title: `${base}${charts} You chose to send it without its pictures, so the model is only told where each was.`,
    }
  if (!how.sees)
    return {
      text: `${documentSummary(info)}, not seen`,
      title: `${base}${charts} This model can’t see pictures, so it’s only told where each was.`,
    }
  const most = pictures > PICTURES_A_FILE ? ` The first ${PICTURES_A_FILE} go.` : ''
  return {
    text: documentSummary(info),
    title: `${base}${charts} Its pictures go after the text where they sat, about 1,600 tokens each, sent again with every message.${most}`,
  }
}

/** The most pictures of one Word or PowerPoint file a request sends (8.10). */
export const PICTURES_A_FILE = 20
/** The most pictures from Office files one request sends, the newest files' first. */
export const PICTURES_A_REQUEST = 50

/**
 * How one of a file's pictures goes in a request: as the picture, or as a line saying why not:
 * the model can't see, you turned the file's pictures off, it's past a cap, or it's in a format
 * models don't take. 'failed' is one that couldn't be read when it was sent.
 */
export type PictureGoing = 'sent' | 'unseen' | 'off' | 'file-cap' | 'request-cap' | 'unreadable' | 'failed'

/**
 * How each Word and PowerPoint picture goes in the next request, by attachment: only those after
 * the latest summary are sent. Files are taken newest first, so it's older files that lose their
 * pictures past PICTURES_A_REQUEST; a file's own go in order, up to PICTURES_A_FILE.
 */
export function picturePlan(
  messages: Pick<Message, 'role' | 'attachments'>[],
  seesImages: boolean,
): Map<string, PictureGoing[]> {
  const plan = new Map<string, PictureGoing[]>()
  let left = PICTURES_A_REQUEST
  const from = messages.findLastIndex((m) => m.role === 'summary')
  for (const message of messages.slice(from + 1).reverse()) {
    if (message.role !== 'user') continue
    for (const a of message.attachments) {
      const document = a.document
      if (!document?.pictures?.length) continue
      let inFile = 0
      plan.set(
        a.id,
        document.pictures.map((p) => {
          if (p.unreadable) return 'unreadable'
          if (document.noPictures) return 'off'
          if (!seesImages) return 'unseen'
          if (inFile >= PICTURES_A_FILE) return 'file-cap'
          if (left === 0) return 'request-cap'
          inFile++
          left--
          return 'sent'
        }),
      )
    }
  }
  return plan
}

/**
 * The line a picture is named by in the text, where it sat: "[Picture 2, slide 3: Q3 revenue]",
 * followed by the picture itself when it's sent, or saying why it isn't. `index` counts from 0.
 */
export function pictureMarker(picture: DocumentPicture, index: number, going: PictureGoing): string {
  const where = picture.slide ? `, slide ${picture.slide}` : ''
  const alt = picture.alt ? `: ${picture.alt}` : ''
  const why = {
    sent: '',
    unseen: " (a picture this model can't see)",
    off: ' (not sent)',
    'file-cap': ` (left out: a file sends ${PICTURES_A_FILE} pictures at most)`,
    'request-cap': ` (left out: a request sends ${PICTURES_A_REQUEST} pictures from files at most)`,
    unreadable: ` (a picture in ${picture.unreadable}, a format that can't be sent)`,
    failed: " (couldn't be read)",
  }[going]
  return `[Picture ${index + 1}${where}${alt}${why}]`
}

/** A piece of a document as it's sent: some of its text, or one of its pictures, by index. */
export type DocumentRun = { text: string } | { picture: number }

/**
 * A document's text cut where its pictures sat, each named by `marker` at the end of the text
 * before it. The text runs on past pictures that aren't `shown`, so it's one run when none are.
 */
export function documentRuns(
  text: string,
  pictures: DocumentPicture[],
  marker: (index: number) => string,
  shown: (index: number) => boolean,
): DocumentRun[] {
  const runs: DocumentRun[] = []
  let current = ''
  let from = 0
  const add = (piece: string): void => {
    const trimmed = piece.replace(/^\n+|\n+$/g, '')
    if (trimmed) current += (current ? '\n\n' : '') + trimmed
  }
  pictures.forEach((picture, i) => {
    const at = Math.max(from, Math.min(picture.at, text.length))
    add(text.slice(from, at))
    from = at
    add(marker(i))
    if (shown(i)) {
      runs.push({ text: current }, { picture: i })
      current = ''
    }
  })
  add(text.slice(from))
  if (current || runs.length === 0) runs.push({ text: current })
  return runs
}
