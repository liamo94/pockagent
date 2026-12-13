import type { DocumentPicture, Message } from './types'

/**
 * Office files: Word, Excel and PowerPoint, turned into text on your Mac when you attach them
 * (core/ai/context/office.ts), since no model reads them directly. The original is kept too, and
 * Word's and PowerPoint's pictures go to models that see, where they sat in the text (8.10).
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
 * What a Word or PowerPoint chip says of its pictures, and why on hover: "12 slides · 8 pictures",
 * "· without pictures" when you turned them off, "· 8 pictures, not seen" when the model can't see.
 */
export function documentLine(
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
