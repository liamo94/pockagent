import type { ReactElement, ReactNode } from 'react'
import {
  AudioLinesIcon,
  EllipsisIcon,
  EyeOffIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  MessagesSquareIcon,
  SparklesIcon,
  AppWindowIcon,
  TerminalIcon,
  ScanTextIcon,
  XIcon,
} from 'lucide-react'
import { audioSummary } from '@shared/audio'
import { linkedLines, rangeLabel } from '@shared/linked-lines'
import { commandOf } from '@shared/shell-commands'
import { pageSummary } from '@shared/pages'
import type { PdfWhy } from '@shared/pdf'
import { DOCUMENT_FORMATS, documentLine, documentType } from '@shared/documents'
import {
  CHAT_FORM_WORDS,
  type AudioInfo,
  type ChatLink,
  type DocumentInfo,
  type PageInfo,
  type PdfInfo,
} from '@shared/types'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import type { AttachmentActions } from '@/lib/attachment-actions'
import { cn } from '@/lib/utils'

/** How a PDF in the composer will go: as the file, or as its text, and whether you can switch. */
export interface PdfSending extends PdfInfo {
  asFile: boolean
  why: PdfWhy
  /** How many pages of PDFs the model gets as files (pdfPageLimit in shared/pdf.ts). */
  limit: number
  /** Switches between the file and its text, where that changes how it goes. */
  onToggle?: () => void
  /** How far reading its scanned pages has got (8.9), once main has said. */
  reading?: { read: number; total: number } | undefined
}

/**
 * An attachment's menu (lib/attachment-actions.ts): the same items from its ⋯ button and from a
 * right-click. `wrap` goes round the chip, so right-clicking it opens the menu; `button` is the ⋯,
 * wherever it should sit.
 */
export function attachmentMenu(
  name: string,
  actions: AttachmentActions | undefined,
  className?: string,
): { wrap: (chip: ReactElement) => ReactElement; button: ReactNode } {
  const items = actions?.menu ?? []
  if (items.length === 0) return { wrap: (chip) => chip, button: null }
  return {
    wrap: (chip) => (
      <ContextMenu>
        <ContextMenuTrigger asChild>{chip}</ContextMenuTrigger>
        <ContextMenuContent className="min-w-40">
          {items.map((item) => (
            <ContextMenuItem key={item.label} onSelect={item.run}>
              {item.label}
            </ContextMenuItem>
          ))}
        </ContextMenuContent>
      </ContextMenu>
    ),
    button: (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`More for ${name}`}
            title={`More for ${name}`}
            className={cn(
              'rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100',
              className,
            )}
          >
            <EllipsisIcon className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          {items.map((item) => (
            <DropdownMenuItem key={item.label} onSelect={item.run}>
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  }
}

/**
 * A file waiting to be sent: an image's thumbnail or a file's name, with × to remove it. The ×
 * shows on hover and when it has the keyboard, and stays in the tab order, so Tab reaches it. A
 * PDF also says how many pages it has and how it'll be sent, and an Office file what's in it.
 * Clicking it, or Space or ↩ once Tab reaches it, opens it (`actions`); ⋯ or a right-click has the rest.
 */
export function AttachmentChip({
  name,
  imageUrl,
  pdf,
  document,
  seesImages = true,
  audio,
  page,
  chat,
  skill,
  app,
  waiting,
  unseen,
  described,
  actions,
  onRemove,
  size = 'md',
}: {
  name: string
  /** Shown as a thumbnail when it's an image. */
  imageUrl?: string
  /**
   * An image the model can't see: it gets a line naming it instead (shared/capabilities.ts). The
   * chip says so; clicking the warning switches model, and the button beside it has it described.
   */
  /** `onDescribe` only when a connected model could describe it (12.10). */
  unseen?: { model: string; onSwitch: () => void; onDescribe?: () => void }
  /** An image described for models that can't see (6.29): they read that in its place. */
  described?: boolean
  pdf?: PdfSending
  /** An Office file's format and what's in it, and whether you turned its pictures off (8.10). */
  document?: DocumentInfo & { noPictures?: boolean | undefined }
  /** Whether the model sees images, for what an Office file's chip says of its pictures. */
  seesImages?: boolean
  /** Audio's length and words. */
  audio?: AudioInfo
  /** A page's site and words. */
  page?: PageInfo
  /** A linked chat (8.4): its title is the name, and whether its summary or full text goes. */
  chat?: ChatLink
  /** A skill you picked for the message (9.8): its name is the name. */
  skill?: boolean
  /** The app you opened pockagent from (10.1): its name is the name. */
  app?: boolean
  /** What it's doing while it can't be sent yet: "Transcribing…", "Fetching…". */
  waiting?: string
  /** Opening it, and its ⋯ menu. None while it's still `waiting`. */
  actions?: AttachmentActions
  onRemove: () => void
  size?: 'sm' | 'md'
}) {
  const box = size === 'sm' ? 'size-12' : 'size-14'
  // Lines of a file (Link code, 8.3): its own name, then which lines.
  const lines = linkedLines(name)
  // What a `!` command printed (8.5): named after the command.
  const command = commandOf(name)
  const Icon = audio
    ? AudioLinesIcon
    : page
      ? GlobeIcon
      : chat
        ? MessagesSquareIcon
        : skill
          ? SparklesIcon
          : app
            ? AppWindowIcon
            : command !== null
              ? TerminalIcon
              : FileTextIcon
  const open = waiting ? undefined : actions?.open
  const menu = attachmentMenu(name, waiting ? undefined : actions, 'absolute -top-1.5 right-4')
  return menu.wrap(
    <div className="group relative">
      {imageUrl ? (
        <button
          type="button"
          disabled={!open}
          onClick={open}
          title={actions?.openLabel}
          aria-label={`${actions?.openLabel ?? 'Image'}: ${name}`}
          className="block rounded-lg"
        >
          <img src={imageUrl} alt="" className={cn(box, 'rounded-lg border object-cover', unseen && 'opacity-50')} />
        </button>
      ) : (
        <div
          // The whole chip opens it. The button underneath is for Tab, Space and ↩; the PDF's switch sits on top.
          onClick={open}
          title={actions?.openLabel}
          className={cn(
            size === 'sm' ? 'h-12' : 'h-14',
            pdf || document || audio || page || chat || skill || waiting || lines || command !== null
              ? 'max-w-60'
              : 'max-w-40',
            'relative flex items-center gap-1.5 rounded-lg border bg-muted px-2 text-left text-xs',
            open && 'cursor-pointer hover:border-brand',
          )}
        >
          {open && (
            <button
              type="button"
              aria-label={`${actions?.openLabel}: ${name}`}
              title={`${actions?.openLabel}: ${name}`}
              className="absolute inset-0 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            />
          )}
          <Icon className="relative size-4 shrink-0 text-muted-foreground" />
          <div className="relative min-w-0" title={lines ? name : undefined}>
            <div className={cn('truncate', command !== null && 'font-mono')}>{lines?.file ?? command ?? name}</div>
            {command !== null && !waiting && <div className="truncate text-muted-foreground">Command output</div>}
            {chat && !waiting && (
              <div className="truncate text-muted-foreground">Chat · {CHAT_FORM_WORDS[chat.form] ?? 'summary'}</div>
            )}
            {skill && !waiting && <div className="truncate text-muted-foreground">Skill</div>}
            {app && <div className="truncate text-muted-foreground">The app you’re in</div>}
            {lines && <div className="truncate text-muted-foreground">{rangeLabel(lines.range)}</div>}
            {pdf && <PdfLine pdf={pdf} />}
            {document && <DocumentLine name={name} document={document} seesImages={seesImages} />}
            {audio && <div className="truncate text-muted-foreground">{audioSummary(audio)}</div>}
            {page &&
              (page.thin ? (
                <div
                  className="truncate text-amber-700 dark:text-amber-400"
                  title={
                    page.ranScripts
                      ? 'Hardly any text, even with its JavaScript run: it may need signing in, which pockagent doesn’t do.'
                      : 'Pages that fill themselves in with JavaScript come back nearly empty. Running it is off in Settings → Tools, or the page wouldn’t load.'
                  }
                >
                  {pageSummary(page)} · {page.ranScripts ? 'hardly any text' : 'may need JavaScript'}
                </div>
              ) : (
                <div
                  className="truncate text-muted-foreground"
                  title={page.ranScripts ? `${page.url}\nRead with its JavaScript run` : page.url}
                >
                  {pageSummary(page)}
                </div>
              ))}
            {waiting && (
              <div className="flex items-center gap-1 text-muted-foreground">
                <Spinner className="size-3" /> {waiting}
              </div>
            )}
          </div>
        </div>
      )}
      {imageUrl && waiting && (
        <div
          title={waiting}
          className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 text-muted-foreground"
        >
          <Spinner />
        </div>
      )}
      {imageUrl && unseen && !waiting && (
        <>
          <button
            type="button"
            onClick={unseen.onSwitch}
            title={`${unseen.model} can’t see images, so it’s only told there’s one called ${name}. Click to switch model.`}
            aria-label={`${unseen.model} can’t see images. Switch model`}
            className="absolute bottom-1 left-1 rounded-full border border-amber-500/40 bg-popover p-0.5 text-amber-600 dark:text-amber-400"
          >
            <EyeOffIcon className="size-3" />
          </button>
          {unseen.onDescribe && (
            <button
              type="button"
              onClick={unseen.onDescribe}
              title={`Describe it with a model that can see, so ${unseen.model} reads the description instead. One small call.`}
              aria-label={`Describe ${name} for ${unseen.model}`}
              className="absolute right-1 bottom-1 rounded-full border bg-popover p-0.5 text-muted-foreground hover:text-foreground"
            >
              <ScanTextIcon className="size-3" />
            </button>
          )}
        </>
      )}
      {imageUrl && described && !waiting && <DescribedBadge />}
      {menu.button}
      <button
        type="button"
        aria-label={`Remove ${name}`}
        title={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </div>,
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
        className="flex h-14 max-w-60 items-center gap-1.5 rounded-lg border bg-muted px-2 text-left text-xs enabled:hover:border-brand"
      >
        <FolderIcon className="size-4 shrink-0 text-brand" />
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
        title={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}

/** On an image described for models that can't see (6.29), in the composer or sent. */
export function DescribedBadge() {
  return (
    <span
      title="Described: models that can’t see images read its description in its place"
      className="absolute bottom-1 left-1 rounded-full border bg-popover p-0.5 text-brand"
    >
      <ScanTextIcon className="size-3" />
    </span>
  )
}

/** What a chip says of a PDF whose scanned pages were read (8.9). */
export const SCAN_READ =
  'Its scanned pages were read on this Mac, so the model gets their text, which may have mistakes; charts and pictures are lost.'

/** Why a PDF goes as the file or as its text, for a chip's tooltip, in the composer or sent. */
export function pdfWhyText(why: PdfWhy, limit: number): string {
  return {
    file: 'The model reads the PDF itself: each page’s text and an image of it, so charts and scans count. About 2,500 tokens a page, sent again with every message.',
    chosen: 'Its text only: far fewer tokens, but charts and scans are lost.',
    model: 'This model can’t read PDFs, so it gets the text.',
    'too-long': `This model gets up to ${limit} pages of PDFs as files, so this one goes as its text.`,
    'with-others': `With the PDFs after it, this one is past the ${limit} pages this model gets as files, so it goes as its text.`,
  }[why]
}

/**
 * "12 pages · PDF · Send as text", "Reading scan… 3 of 12" while its scanned pages are read (8.9),
 * "text read from scan" once they're going as text, or a warning when a scan would go as text it
 * doesn't have.
 */
function PdfLine({ pdf }: { pdf: PdfSending }) {
  const pages = `${pdf.pages} ${pdf.pages === 1 ? 'page' : 'pages'}`
  const why = pdfWhyText(pdf.why, pdf.limit)
  if (pdf.scanned && pdf.read === undefined) {
    return (
      <div
        className="truncate text-muted-foreground"
        title="Reading the text on its scanned pages on this Mac, for a model that gets it as text. You can send it meanwhile."
      >
        {pages} · reading scan…{pdf.reading ? ` ${pdf.reading.read} of ${pdf.reading.total}` : ''}
      </div>
    )
  }
  if (!pdf.asFile && pdf.read) {
    return (
      <div className="truncate text-muted-foreground" title={`${why} ${SCAN_READ}`}>
        {pages} · text read from scan
        {pdf.onToggle && <Toggle onClick={pdf.onToggle}>Send as PDF</Toggle>}
      </div>
    )
  }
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

/**
 * "PowerPoint · 12 slides · 8 pictures", and how its pictures go on hover (8.10); "Pages · 1,200
 * words · text only" for one read without its structure (8.11), in its own kind's name.
 */
function DocumentLine({
  name,
  document,
  seesImages,
}: {
  name: string
  document: DocumentInfo & { noPictures?: boolean | undefined }
  seesImages: boolean
}) {
  const type = documentType(name)
  const line = documentLine(document, { off: document.noPictures, sees: seesImages, app: type?.app })
  return (
    <div
      className={cn('truncate text-muted-foreground', document.textOnly && 'text-amber-700 dark:text-amber-400')}
      title={line.title}
    >
      {type?.name ?? DOCUMENT_FORMATS[document.format].name} · {line.text}
    </div>
  )
}

function Toggle({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <>
      {' · '}
      <button
        type="button"
        className="underline-offset-2 hover:text-foreground hover:underline"
        onClick={(e) => {
          // It sits on the chip, which opens the PDF when clicked.
          e.stopPropagation()
          onClick()
        }}
      >
        {children}
      </button>
    </>
  )
}
