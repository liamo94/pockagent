import { AudioLinesIcon, FileTextIcon, FolderIcon, GlobeIcon, LoaderCircleIcon, XIcon } from 'lucide-react'
import { audioSummary } from '@shared/audio'
import { pageSummary } from '@shared/pages'
import { DOCUMENT_FORMATS, documentSummary } from '@shared/documents'
import type { AudioInfo, DocumentInfo, PageInfo, PdfInfo } from '@shared/types'
import { cn } from '@/lib/utils'

/** How a PDF in the composer will go: as the file, or as its text, and whether you can switch. */
export interface PdfSending extends PdfInfo {
  asFile: boolean
  /**
   * Why it goes as it does: as the file, or as text because the model can't read PDFs, you chose
   * text, it's longer than the model's page limit, or it is with the newer PDFs.
   */
  why: 'file' | 'model' | 'chosen' | 'too-long' | 'with-others'
  /** How many pages of PDFs the model gets as files (pdfPageLimit in shared/pdf.ts). */
  limit: number
  /** Switches between the file and its text, where that changes how it goes. */
  onToggle?: () => void
}

/**
 * A file waiting to be sent: an image's thumbnail or a file's name, with × to remove it. The ×
 * shows on hover and when it has the keyboard, and stays in the tab order, so Tab reaches it. A
 * PDF also says how many pages it has and how it'll be sent, and an Office file what's in it.
 */
export function AttachmentChip({
  name,
  imageUrl,
  pdf,
  document,
  audio,
  page,
  waiting,
  onOpen,
  onRemove,
  size = 'md',
}: {
  name: string
  /** Shown as a thumbnail when it's an image. */
  imageUrl?: string
  pdf?: PdfSending
  document?: DocumentInfo
  /** Audio's length and words. */
  audio?: AudioInfo
  /** A page's site and words. */
  page?: PageInfo
  /** What it's doing while it can't be sent yet: "Transcribing…", "Fetching…". */
  waiting?: string
  /** Shows what the model reads of it: a transcript, a page's text. */
  onOpen?: () => void
  onRemove: () => void
  size?: 'sm' | 'md'
}) {
  const box = size === 'sm' ? 'size-12' : 'size-14'
  const Box = onOpen ? 'button' : 'div'
  const Icon = audio ? AudioLinesIcon : page ? GlobeIcon : FileTextIcon
  return (
    <div className="group relative">
      {imageUrl ? (
        <img src={imageUrl} alt={name} className={cn(box, 'rounded-lg border object-cover')} />
      ) : (
        <Box
          {...(onOpen ? { type: 'button' as const, onClick: onOpen, title: 'What the model reads of it' } : {})}
          className={cn(
            size === 'sm' ? 'h-12' : 'h-14',
            pdf || document || audio || page || waiting ? 'max-w-60' : 'max-w-40',
            'flex items-center gap-1.5 rounded-lg border bg-muted px-2 text-left text-xs',
            onOpen && 'hover:border-teal',
          )}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="truncate">{name}</div>
            {pdf && <PdfLine pdf={pdf} />}
            {document && (
              <div
                className="truncate text-muted-foreground"
                title="Sent as its text: pictures and formatting are left out."
              >
                {DOCUMENT_FORMATS[document.format].name} · {documentSummary(document)}
              </div>
            )}
            {audio && <div className="truncate text-muted-foreground">{audioSummary(audio)}</div>}
            {page &&
              (page.thin ? (
                <div
                  className="truncate text-amber-700 dark:text-amber-400"
                  title="Pages that fill themselves in with JavaScript come back nearly empty: it isn’t run."
                >
                  {pageSummary(page)} · may need JavaScript
                </div>
              ) : (
                <div className="truncate text-muted-foreground" title={page.url}>
                  {pageSummary(page)}
                </div>
              ))}
            {waiting && (
              <div className="flex items-center gap-1 text-muted-foreground">
                <LoaderCircleIcon className="size-3 animate-spin" /> {waiting}
              </div>
            )}
          </div>
        </Box>
      )}
      <button
        type="button"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/**
 * A folder waiting to be sent: its name and how many files are ticked in it. Clicking it opens the
 * picker, when there's one to open (a folder put back after a failed send has none).
 */
export function FolderChip({
  name,
  files,
  onOpen,
  onRemove,
}: {
  name: string
  files: number
  onOpen?: () => void
  onRemove: () => void
}) {
  const line = files ? `tree + ${files} ${files === 1 ? 'file' : 'files'}` : 'tree only'
  return (
    <div className="group relative">
      <button
        type="button"
        disabled={!onOpen}
        onClick={onOpen}
        title={onOpen ? 'Pick the files to send with it' : undefined}
        className="flex h-14 max-w-60 items-center gap-1.5 rounded-lg border bg-muted px-2 text-left text-xs enabled:hover:border-teal"
      >
        <FolderIcon className="size-4 shrink-0 text-teal" />
        <div className="min-w-0">
          <div className="truncate">{name}</div>
          <div className="truncate text-muted-foreground">
            {line}
            {onOpen && ' · Pick files'}
          </div>
        </div>
      </button>
      <button
        type="button"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/** "12 pages · PDF · Send as text", or a warning when a scan would go as text it doesn't have. */
function PdfLine({ pdf }: { pdf: PdfSending }) {
  const pages = `${pdf.pages} ${pdf.pages === 1 ? 'page' : 'pages'}`
  const why = {
    file: 'The model reads the PDF itself: each page’s text and an image of it, so charts and scans count. About 2,500 tokens a page, sent again with every message.',
    chosen: 'Its text only: far fewer tokens, but charts and scans are lost.',
    model: 'This model can’t read PDFs, so it gets the text.',
    'too-long': `This model gets up to ${pdf.limit} pages of PDFs as files, so this one goes as its text.`,
    'with-others': `With the PDFs after it, this one is past the ${pdf.limit} pages this model gets as files, so it goes as its text.`,
  }[pdf.why]
  if (!pdf.asFile && pdf.chars === 0) {
    return (
      <div
        className="truncate text-amber-600 dark:text-amber-400"
        title={`${why} This one has no text: it may be a scan.`}
      >
        {pages} · no text, maybe a scan
        {pdf.onToggle && <Toggle onClick={pdf.onToggle}>Send as PDF</Toggle>}
      </div>
    )
  }
  return (
    <div className="truncate text-muted-foreground" title={why}>
      {pages} · {pdf.asFile ? 'PDF' : 'text'}
      {pdf.onToggle && <Toggle onClick={pdf.onToggle}>{pdf.asFile ? 'Send as text' : 'Send as PDF'}</Toggle>}
    </div>
  )
}

function Toggle({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <>
      {' · '}
      <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={onClick}>
        {children}
      </button>
    </>
  )
}
