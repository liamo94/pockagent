import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import {
  ArrowDownIcon,
  SquareIcon,
  Volume2Icon,
  AudioLinesIcon,
  BracesIcon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsRightIcon,
  ClipboardPasteIcon,
  CornerLeftUpIcon,
  CopyIcon,
  EllipsisIcon,
  BookmarkIcon,
  BookmarkXIcon,
  DownloadIcon,
  GitForkIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  ImageIcon,
  PencilIcon,
  PinIcon,
  RotateCcwIcon,
  MessagesSquareIcon,
  SparklesIcon,
  AppWindowIcon,
  ScanSearchIcon,
  TerminalIcon,
  Trash2Icon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  HourglassIcon,
} from 'lucide-react'
import { defaultRangeExtractor, elementScroll, useVirtualizer } from '@tanstack/react-virtual'
import { toast, useSonner } from 'sonner'
import { otherKey, providerLabel } from '@shared/accounts'
import { mergeHeadline, type MergeRequest } from '@shared/merges'
import { useShallow } from 'zustand/react/shallow'
import { shapeFieldNames, structuredCopies } from '@shared/structured'
import { currentMessages, currentModelInfo } from '@shared/command-context'
import { audioSummary } from '@shared/audio'
import { latestSummary } from '@shared/compaction'
import { linkChatMentions } from '@shared/chat-mentions'
import { linkSkillMentions, skillsWritten } from '@shared/skill-mentions'
import { folderChangedTo, shortPath } from '@shared/folders'
import { linkedLines, rangeLabel } from '@shared/linked-lines'
import { commandOf } from '@shared/shell-commands'
import { foldKey } from '@shared/open-folds'
import { documentLine } from '@shared/documents'
import { seesImages } from '@shared/capabilities'
import { messageActions } from '@shared/message-actions'
import { finishedTools, fromPockagent, messageText } from '@shared/message-parts'
import { conflictLine, type ConflictReport } from '@shared/git'
import { formatCost } from '@shared/usage-display'
import { Mascot } from './Mascot'
import { pageSummary } from '@shared/pages'
import { chatPdfs, pdfPageLimit, textSwitch, type PdfGoing } from '@shared/pdf'
import { markdownToPlainText } from '@shared/plain-text'
import { thinkingNote } from '@shared/reasoning'
import { replyEnding, whyNotRun } from '@shared/tool-endings'
import { handOffTree } from '@shared/hand-offs'
import { searchOver, textTokensOf } from '@shared/retrieval'
import { formatTokens } from '@shared/format'
import {
  CHAT_FORM_WORDS,
  type AttachmentMeta,
  type ErrorAction,
  type FinishReason,
  type Message,
  type ModelRef,
  type ProviderLogo as ProviderLogoData,
  type RetryNote,
} from '@shared/types'
import { describeUsage, usageLabel } from '@shared/usage-display'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { api, reportErrors } from '@/lib/api'
import { startReply } from '@/lib/past-limit'
import { attachmentActions } from '@/lib/attachment-actions'
import { reducedMotion } from '@/lib/motion'
import { anchorAt, anchorTop, keptScrollTop, stillHeld, type PlaceHold, type ScrollAnchor } from '@/lib/scroll-anchor'
import { formatBytes } from '@/lib/attachments'
import {
  copyReply,
  copyText,
  deleteVersion,
  describeSentImage,
  sendWhole,
  inspect,
  pasteBack,
  pasteReply,
  runCommand,
  sendPdfAsText,
  sendPictures,
  toggleBookmark,
  toggleImageBookmark,
  useShortcutHint,
} from '@/lib/commands'
import { formatShortcut, modelName, sameModel } from '@/lib/format'
import { maskDraft, secretsIn, sendSignature, useSecretsStop } from '@/lib/secrets'
import { readAloud, useBusy, useChatStatus, useCurrentChat, useFold, useRecording, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { attachmentMenu, DescribedBadge, pdfWhyText, SCAN_READ } from './AttachmentChip'
import { ErrorBox } from './ErrorBox'
import { CopyButton, Markdown } from './Markdown'
import { MessageParts } from './MessageParts'
import { ModelRow } from './ModelPicker'
import { ProviderLogo, useProviderLogo } from './ProviderLogo'
import { SecretsBar } from './SecretsBar'
import { Waiting } from './Waiting'

/**
 * A message's attachments as they show: a folder is one chip with the files ticked in it, which
 * follow it named `folder/…`.
 */
function attachmentGroups(items: AttachmentMeta[]): { item: AttachmentMeta; files: AttachmentMeta[] }[] {
  const shown: { item: AttachmentMeta; files: AttachmentMeta[] }[] = []
  for (const item of items) {
    const last = shown.at(-1)
    if (last?.item.kind === 'folder' && item.kind !== 'folder' && item.name.startsWith(`${last.item.name}/`))
      last.files.push(item)
    else shown.push({ item, files: [] })
  }
  return shown
}

/**
 * A message's attachments. `listing`: O on the picked message asked for the list of them, to open
 * one from the keyboard; `onListed` once it closes, when the message gets the keyboard back.
 */
function Attachments({
  items,
  listing = false,
  onListed,
}: {
  items: AttachmentMeta[]
  listing?: boolean
  onListed?: () => void
}) {
  const row = useRef<HTMLDivElement>(null)
  if (items.length === 0) return null
  const shown = attachmentGroups(items)
  return (
    <div ref={row} className="relative mb-1.5 flex flex-wrap justify-end gap-1.5">
      {shown.map(({ item, files }) => (
        <SentAttachment key={item.id} attachment={item} files={files} />
      ))}
      {shown.length > 1 && (
        <DropdownMenu open={listing} onOpenChange={(open) => !open && onListed?.()}>
          {/* Nothing to click: it's there for the list to sit under the chips. */}
          <DropdownMenuTrigger asChild>
            <span aria-hidden className="pointer-events-none absolute right-0 bottom-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-w-72 min-w-40"
            // Back to the picked message, rather than to the trigger.
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              row.current?.closest<HTMLElement>('[data-message-id]')?.focus({ preventScroll: true })
            }}
          >
            {shown.map(({ item, files }) => {
              const Icon = item.kind === 'image' ? ImageIcon : describeSent(item, files).icon
              return (
                <DropdownMenuItem key={item.id} onSelect={attachmentActions(item, { id: item.id }).open}>
                  <Icon />
                  <span className="truncate">{item.name}</span>
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/** One sent attachment. Clicking opens it (lib/attachment-actions.ts); ⋯ or a right-click has the rest. */
function SentAttachment({ attachment: a, files }: { attachment: AttachmentMeta; files: AttachmentMeta[] }) {
  const pdf = useSentPdf(a)
  const sees = useStore((s) => seesImages(currentModelInfo(s)))
  const over = useStore((s) => searchOver(currentModelInfo(s)?.limits))
  const actions = attachmentActions(a, { id: a.id })
  // A document too long to send whole for this model is searched, or all of it goes if you say (9.18).
  const tokens = textTokensOf(a)
  const long = tokens > over && !pdf?.asFile
  if (long)
    actions.menu.push({
      label: a.sendWhole ? 'Search it from now on' : 'Send all of it from now on',
      run: () => sendWhole(a, !a.sendWhole),
    })
  // A Word or PowerPoint file's pictures can stop going, or start again (8.10).
  if (a.document?.pictures?.length)
    actions.menu.push({
      label: a.document.noPictures ? 'Send with pictures from now on' : 'Send without pictures from now on',
      run: () => sendPictures(a, !!a.document?.noPictures),
    })
  // A PDF already in the chat can switch between the file and its text too (6.22).
  if (pdf?.canSwitch)
    actions.menu.push({
      label: pdf.asFile ? 'Send as text from now on' : 'Send as the file',
      run: () => sendPdfAsText(a, pdf.asFile, textSwitch(currentMessages(useStore.getState()), pdf.limit, a.id)),
    })
  if (a.kind === 'image')
    actions.menu.push(
      {
        label: a.described ? 'Describe again' : 'Describe for models that can’t see',
        run: () => describeSentImage(a),
      },
      // An image of its own (11.12), apart from its message.
      { label: a.bookmarked ? 'Remove bookmark' : 'Bookmark image', run: () => toggleImageBookmark(a) },
    )
  const menu = attachmentMenu(a.name, actions, 'absolute -top-1.5 -right-1.5')
  const label = `${actions.openLabel}: ${a.name}${a.bookmarked ? ' (bookmarked)' : ''}`
  if (a.kind === 'image') {
    return menu.wrap(
      <div className="group relative">
        <button
          type="button"
          onClick={actions.open}
          title={actions.openLabel}
          aria-label={label}
          className="block rounded-lg"
        >
          <img
            src={`pockagent-attachment://${a.id}`}
            alt=""
            className="max-h-40 max-w-[220px] rounded-lg border object-cover"
          />
        </button>
        {a.described && <DescribedBadge />}
        {a.bookmarked && (
          <span
            title="Bookmarked: ⌘K → Bookmarks… finds it"
            // The image's button says so, for VoiceOver.
            aria-hidden
            className="absolute right-1 bottom-1 rounded-full border bg-popover p-0.5 text-brand"
          >
            <BookmarkIcon className="size-3 fill-current" />
          </span>
        )}
        {menu.button}
      </div>,
    )
  }
  const sent = describeSent(a, files, pdf, sees)
  const { icon: Icon } = sent
  const detail = long ? `${sent.detail} · ${a.sendWhole ? 'all of it' : 'searched'}` : sent.detail
  const title = !long
    ? sent.title
    : a.sendWhole
      ? `About ${formatTokens(tokens)} tokens, all sent with every request, as you chose. “Search it from now on” in its menu sends its outline instead.`
      : `About ${formatTokens(tokens)} tokens, too long to send whole for this model, so it goes as its outline and the model searches it, or gets the passages that match each message. “Send all of it” is in its menu.`
  return menu.wrap(
    <div className="group relative max-w-full">
      <button
        type="button"
        onClick={actions.open}
        title={title ?? actions.openLabel}
        aria-label={label}
        className="flex max-w-full items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs hover:border-brand"
      >
        <Icon className={cn('size-3.5 shrink-0', a.kind === 'folder' ? 'text-brand' : 'text-muted-foreground')} />
        <span className="truncate">{a.name}</span>
        {detail && <span className="shrink-0 text-muted-foreground">{detail}</span>}
      </button>
      {menu.button}
    </div>,
  )
}

type SentPdf = PdfGoing & { limit: number }

/**
 * How a sent PDF goes in the chat's next request (shared/pdf.ts), and the model's page limit.
 * Undefined for one before the latest summary, which isn't sent, or for anything else. It changes
 * only when that does, not with every word of a reply.
 */
function useSentPdf(a: AttachmentMeta): SentPdf | undefined {
  return useStore(
    useShallow((s) => {
      if (!a.pdf) return undefined
      const limit = pdfPageLimit(currentModelInfo(s) ?? undefined)
      const going = chatPdfs(currentMessages(s), limit).get(a.id)
      return going && { ...going, limit }
    }),
  )
}

/**
 * A sent attachment's icon, what's in it, and a tooltip when there's more to say than what clicking
 * does. A PDF says how it goes in the next request, and why on hover.
 */
function describeSent(
  a: AttachmentMeta,
  files: AttachmentMeta[],
  pdf?: SentPdf,
  sees = true,
): { icon: typeof FileTextIcon; detail: string; title?: string } {
  if (a.kind === 'folder') {
    const detail = files.length ? `tree + ${files.length} ${files.length === 1 ? 'file' : 'files'}` : 'tree only'
    return { icon: FolderIcon, detail, title: files.map((f) => f.name).join('\n') || 'Only its tree was sent.' }
  }
  if (a.kind === 'audio') return { icon: AudioLinesIcon, detail: a.audio ? audioSummary(a.audio) : '' }
  if (a.kind === 'page') return { icon: GlobeIcon, detail: a.page ? pageSummary(a.page) : '', title: a.page?.url }
  if (a.pdf) {
    const pages = `${a.pdf.pages} ${a.pdf.pages === 1 ? 'page' : 'pages'}`
    if (!pdf) return { icon: FileTextIcon, detail: pages, title: 'Before the summary, so it isn’t sent.' }
    const scan = pdf.asFile
      ? ''
      : a.pdf.read
        ? ` ${SCAN_READ}`
        : a.pdf.chars === 0
          ? ' This one has no text: it may be a scan.'
          : ''
    return {
      icon: FileTextIcon,
      detail: `${pages} · ${pdf.asFile ? 'as the file' : a.pdf.read ? 'text read from scan' : 'as text'}`,
      title: pdfWhyText(pdf.why, pdf.limit) + scan,
    }
  }
  // A skill you picked for the message (9.8).
  if (a.kind === 'skill') return { icon: SparklesIcon, detail: 'Skill' }
  // The app you opened pockagent from (10.1).
  if (a.kind === 'app') return { icon: AppWindowIcon, detail: 'App', title: `Told the model you were in ${a.name}` }
  // Another chat linked in (8.4).
  if (a.kind === 'chat')
    return { icon: MessagesSquareIcon, detail: `Chat · ${CHAT_FORM_WORDS[a.chat?.form ?? 'summary'] ?? 'summary'}` }
  // What a `!` command printed (8.5).
  if (commandOf(a.name) !== null) return { icon: TerminalIcon, detail: 'Command output' }
  // Lines of a file (Link code, 8.3) say which, rather than how big they are.
  const lines = linkedLines(a.name)
  if (lines) return { icon: FileTextIcon, detail: rangeLabel(lines.range) }
  if (a.document) {
    const line = documentLine(a.document, { off: a.document.noPictures, sees })
    return { icon: FileTextIcon, detail: line.text, title: line.title }
  }
  return { icon: FileTextIcon, detail: formatBytes(a.size) }
}

/**
 * Under a reply whose turn ended with commands still running in the background: it carries on when
 * they end, or with what you send meanwhile. Stop stops them.
 */
function WaitingFor({ on }: { on: string }) {
  return (
    <div className="flex items-center gap-1.5 py-1.5 text-xs text-muted-foreground">
      <HourglassIcon className="size-3 text-sky-600 dark:text-sky-400" />
      Waiting for {on} to finish, then it carries on.
    </div>
  )
}

/** "Rate limited. Retrying in 4s", counting down while a reply waits to try again. */
function Retrying({ retry }: { retry: RetryNote }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.ceil((retry.at - now) / 1000)
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <RotateCcwIcon className="size-3" />
      {retry.reason}. {seconds > 0 ? `Retrying in ${seconds}s` : 'Retrying…'}
      {retry.attempt > 1 && ` (retry ${retry.attempt})`}
    </div>
  )
}

/**
 * `canEdit`: right now; saving an edit starts a branch beside the message. `listing`, `onListed`:
 * the list of its attachments that O opens (Attachments).
 */
function UserMessage({
  message,
  canEdit,
  listing,
  onListed,
}: {
  message: Message
  canEdit: boolean
  listing: boolean
  onListed: () => void
}) {
  const text = messageText(message)
  // Skills named in it as `$name` show there as links, rather than as chips too.
  const skills = message.attachments.flatMap((a) => (a.kind === 'skill' ? [a.name] : []))
  const namedSkills = skills.length ? skillsWritten(text, skills) : []
  // pockagent's own message to the agent (15.9's conflict fix, 15.11's carry-on): labelled, and
  // never edited.
  const byUs = fromPockagent(message)
  const saveEdit = (draft: string): void =>
    startReply(() => api.messages.edit(message.chatId, message.id, draft), message.chatId)
  const checkSecrets = useStore((s) => s.settings?.checkSecrets ?? true)
  const secretsStop = useSecretsStop()
  // As the composer does: the first Send says what secrets it found, the next masks them.
  const edit = useInlineEdit(text, saveEdit, {
    check: (draft) => {
      const found = checkSecrets ? secretsIn(draft.trim()) : []
      if (secretsStop.stops(sendSignature(draft.trim()), found)) return null
      secretsStop.dismiss()
      return found.length > 0 ? maskDraft(message.chatId, draft, []).text : draft
    },
  })
  const editing = edit.draft !== null
  const secretsShown = editing ? secretsStop.shownFor(sendSignature(edit.draft!.trim())) : null

  // Back to the composer once you save or cancel, rather than leaving the keyboard nowhere.
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) useStore.getState().focusComposer()
    wasEditing.current = editing
  }, [editing])
  // "Edit last message" in ⌘K, and E on a selected message, ask for this.
  const editRequested = useStore((s) => s.editRequested === message.id)
  const setEditRequested = useStore((s) => s.setEditRequested)
  useEffect(() => {
    if (!editRequested) return
    setEditRequested(null)
    if (canEdit) edit.start()
  }, [editRequested, canEdit, edit, setEditRequested])
  // Beside the message, not under it, so they take no space until you hover, tab to them or select it.
  const actions = (text || canEdit) && !editing && (
    <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 in-data-selected:opacity-100">
      {text && <CopyButton text={text} iconOnly />}
      {canEdit && (
        <Button variant="quiet" size="icon-action" aria-label="Edit" title="Edit" onClick={edit.start}>
          <PencilIcon className="size-3.5" />
        </Button>
      )}
      <MoreMenu message={message} text={text} />
    </div>
  )

  return (
    <div className="group relative flex items-end justify-end gap-1">
      <Speaker>{byUs ? 'pockagent said:' : 'You said:'}</Speaker>
      {/* First for VoiceOver and Tab, so your words come before their buttons; last on screen. */}
      <div className={cn('order-last flex max-w-[85%] min-w-0 flex-col items-end', editing && 'w-full')}>
        {byUs && (
          <div
            className="mb-1 flex items-center gap-1 text-2xs text-muted-foreground"
            title={
              message.parts.some((p) => p.type === 'text' && p.carryOn)
                ? 'pockagent sent this after moving the chat to another branch, as the agent asked, so it carries on there.'
                : message.parts.some((p) => p.type === 'text' && p.woke)
                  ? 'pockagent sent this when what the agent was waiting for was done, as it asked, so it carries on.'
                  : 'pockagent sent this while updating the branch. The agent can only edit the files in conflict;\npockagent runs git and pushes once it’s done.'
            }
          >
            <Mascot className="size-3.5" />
            From pockagent
          </div>
        )}
        <Attachments
          items={
            namedSkills.length
              ? message.attachments.filter((a) => a.kind !== 'skill' || !namedSkills.includes(a.name))
              : message.attachments
          }
          listing={listing}
          onListed={onListed}
        />
        {editing ? (
          <div className="w-full">
            <Textarea
              autoFocus
              value={edit.draft ?? ''}
              onChange={(e) => edit.setDraft(e.target.value)}
              onKeyDown={edit.onKeyDown}
            />
            {secretsShown && (
              <SecretsBar
                found={secretsShown}
                onMask={edit.save}
                onSendAnyway={() => {
                  saveEdit(edit.draft!)
                  edit.cancel()
                }}
                className="mt-1.5"
              />
            )}
            <div className="mt-1.5 flex justify-end gap-1.5">
              <Button size="md" variant="ghost" onClick={edit.cancel}>
                Cancel
              </Button>
              <Button size="md" onClick={edit.save}>
                Send
              </Button>
            </div>
          </div>
        ) : (
          text && (
            // Markdown, like a reply, keeping the line breaks you typed (styles.css).
            <div className="user-message max-w-full min-w-0 rounded-xl rounded-br-md bg-user-bubble px-3.5 py-2">
              <Markdown
                text={linkSkillMentions(linkChatMentions(text, linkedChats(message)), namedSkills)}
                messageId={message.id}
              />
            </div>
          )
        )}
        {message.format && !editing && (
          // It asked for a reply shape (structured output): the reply below is a card of these fields.
          <div
            className="mt-1 flex items-center gap-1 text-2xs text-muted-foreground"
            title={`Asked for a reply with: ${shapeFieldNames(message.format.schema) || 'its own JSON Schema'}`}
          >
            <BracesIcon className="size-3" /> Reply as {message.format.name}
          </div>
        )}
      </div>
      {actions}
      {message.bookmarked && !editing && <BookmarkMark message={message} />}
      {!editing && <BranchSwitcher message={message} />}
    </div>
  )
}

/** The chats linked into a message (8.4), whose `@titles` in its text show as links to them. */
const linkedChats = (message: Message): { chatId: string; title: string }[] =>
  message.attachments.flatMap((a) => (a.chat ? [{ chatId: a.chat.chatId, title: a.name }] : []))

/**
 * Who wrote a message, for VoiceOver only (12.32): a heading, so VO-⌘H goes from message to
 * message, and you hear whose each is. Level 6, out of the way of a reply's own headings.
 */
function Speaker({ children }: { children: ReactNode }) {
  return <h6 className="sr-only">{children}</h6>
}

/** Replies that ended early, rather than because the model was done. */
const ENDINGS: Partial<Record<FinishReason, { label: string; hint: string }>> = {
  length: {
    label: 'Cut off',
    hint: 'The reply hit the model’s output limit. Continue to get the rest.',
  },
  'content-filter': { label: 'Blocked', hint: 'The provider’s content filter stopped this reply.' },
}

interface Note {
  text: string
  /** The logo of the model it names (12.8). */
  logo?: ProviderLogoData
  hint?: string
  warn?: boolean
  /** Only on hover, like what the reply cost. */
  quiet?: boolean
}

const ACTION_LABELS: Record<ErrorAction['type'], string> = {
  'open-settings': 'Open Settings',
  'open-billing': 'Open billing page',
  'new-chat': 'New chat',
  'switch-model': 'Switch model',
  'start-app': 'Start',
}

function runAction(action: ErrorAction): void {
  const state = useStore.getState()
  // Main opens the billing page in your browser, as it does any link.
  if (action.type === 'open-settings') runCommand('open-settings')
  else if (action.type === 'open-billing') window.open(action.url)
  else if (action.type === 'new-chat') runCommand('new-chat')
  else if (action.type === 'start-app') {
    // Opens the app and waits for it; Retry then sends again.
    reportErrors(
      api.providers.start(action.providerId).then((problem) => {
        if (problem) toast.error(problem)
        else
          toast(`${state.providers.find((p) => p.id === action.providerId)?.name ?? 'It'} is running. Retry to send.`)
      }),
    )
  } else state.openPalette('model')
}

/** A side-by-side reply's model, with its provider's logo (12.8). */
function ModelLabel({ message, className }: { message: Message; className?: string }) {
  const models = useStore((s) => s.models)
  const logo = useProviderLogo(message.model?.providerId)
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <ProviderLogo logo={logo} className="size-3" />
      <span className="truncate">{modelName(models, message.model)}</span>
    </span>
  )
}

/**
 * Two replies to your message, side by side (6.9): columns in the expanded window, A | B tabs in
 * the small one, with a dot on one still writing. Keep one and the chat carries on from it; the
 * other stays a version of it.
 */
function ComparePair({ pair, box }: { pair: [Message, Message]; box: (message: Message) => MessageBox }) {
  const expanded = useStore((s) => s.expanded)
  const busy = useBusy(pair[0].chatId)
  const [tab, setTab] = useState(0)
  // The one you select (⌥↑) or find (⌘F) comes to the front, since only the front tab is on the page.
  const wanted = useStore((s) => pair.findIndex((m) => m.id === s.selectedMessageId || m.id === s.foundMessageId))
  const [seen, setSeen] = useState(wanted)
  if (wanted !== seen) {
    setSeen(wanted)
    if (wanted !== -1) setTab(wanted)
  }
  const keep = (m: Message): void =>
    reportErrors(api.messages.keep(m.chatId, m.id).then(() => useStore.getState().focusComposer()))
  const column = (m: Message) => (
    <div key={m.id} {...box(m)} data-compare className={cn(MESSAGE_BOX, 'min-w-0 flex-1 border px-3 pt-2 pb-1')}>
      <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
        <ModelLabel message={m} className="flex-1 font-medium" />
        <Button size="xs" variant="outline" disabled={busy} onClick={() => keep(m)} title="Carry on from this reply">
          Keep
        </Button>
      </div>
      <AssistantMessage message={m} isLast canRerun={false} canPaste={!busy && m.status === 'complete'} />
    </div>
  )
  if (expanded) return <div className="flex items-start gap-3">{pair.map(column)}</div>
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1 text-xs" role="tablist" aria-label="Side by side">
        {pair.map((m, i) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={tab === i}
            onClick={() => setTab(i)}
            className={cn(
              'flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-muted-foreground hover:bg-muted active:bg-pressed',
              tab === i && 'bg-muted text-foreground',
            )}
          >
            <ModelLabel message={m} />
            {m.status === 'streaming' && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-brand" />}
          </button>
        ))}
      </div>
      {column(pair[tab]!)}
    </div>
  )
}

/**
 * "‹ 2/3 ›": which version of a message this is, when an edit (or a new reply) made others, and
 * a way to the others. Each shows its own branch below it. Always visible, since it says the chat
 * has more than you can see.
 */
function BranchSwitcher({ message }: { message: Message }) {
  const busy = useBusy(message.chatId)
  // Side by side, the two are columns, not versions to flip, until you keep one.
  if (!message.branch || message.comparedWith) return null
  const { at, of } = message.branch
  // The button can end up disabled (the first or last branch), which would leave the keyboard
  // nowhere, so it goes back to the composer.
  const go = (step: 1 | -1): void =>
    reportErrors(
      api.messages.switchBranch(message.chatId, message.id, step).then(() => useStore.getState().focusComposer()),
    )
  return (
    <div className="flex shrink-0 items-center text-2xs text-muted-foreground tabular-nums" aria-label="Branches">
      <Button
        variant="quiet"
        size="icon-action"
        aria-label="Previous branch"
        title="Previous branch"
        disabled={busy || at === 1}
        onClick={() => go(-1)}
      >
        <ChevronLeftIcon className="size-3.5" />
      </Button>
      <span title={`Branch ${at} of ${of}: each version of this message has its own branch of the chat`}>
        {at}/{of}
      </span>
      <Button
        variant="quiet"
        size="icon-action"
        aria-label="Next branch"
        title="Next branch"
        disabled={busy || at === of}
        onClick={() => go(1)}
      >
        <ChevronRightIcon className="size-3.5" />
      </Button>
      <Button
        variant="quiet"
        size="icon-action"
        aria-label="Delete this version"
        title="Delete this version and what's below it on its branch"
        disabled={busy}
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={() => deleteVersion(message)}
      >
        <Trash2Icon className="size-3.5" />
      </Button>
    </div>
  )
}

/**
 * Writes a reply again beside it (a failed one is replaced, or goes on from its finished tools:
 * 9.2), with `model` for Rerun with model, then hands the keyboard back. `fromStart` runs a failed
 * reply's tools again.
 */
const regenerate = (message: Message, model?: ModelRef, fromStart = false): void =>
  startReply(
    () =>
      api.messages
        .regenerate(message.chatId, message.id, model, fromStart)
        .then(() => useStore.getState().focusComposer()),
    message.chatId,
    model,
  )

/** Regenerate's ▾: write the reply again with another model, as another version. The chat keeps its own. */
/** Rerun with model, in ⋯ (12.23): this reply written again by another model, as another version. */
function RerunItems({ message }: { message: Message }) {
  const providers = useStore((s) => s.providers).filter((p) => p.connected)
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <RotateCcwIcon /> Rerun with model
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[50vh] w-72 overflow-y-auto">
        {providers.map((p) => (
          <div key={p.id}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">Rerun with {p.name}</DropdownMenuLabel>
            {p.models.map((m) => (
              <DropdownMenuItem
                key={m.modelId}
                onSelect={() => regenerate(message, { providerId: m.providerId, modelId: m.modelId })}
              >
                <ModelRow model={m} selected={sameModel(m, message.model)} />
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** A bookmarked message's mark (11.12), beside its buttons; clicking it takes the bookmark off. */
function BookmarkMark({ message }: { message: Message }) {
  return (
    <Button
      variant="quiet"
      size="icon-action"
      aria-label="Bookmarked: remove the bookmark"
      title="Bookmarked: ⌘K → Bookmarks… finds it. Click to remove the bookmark."
      onClick={() => toggleBookmark(message)}
      className="text-brand opacity-100"
    >
      <BookmarkIcon className="size-3.5 fill-current" />
    </Button>
  )
}

/**
 * A message's less used actions, kept off its row of buttons (12.23): Read aloud, Rerun with model
 * and Inspect, then Pin to chat, Remember, Bookmark, Fork and Export.
 */
function MoreMenu({
  message,
  text,
  canRead = false,
  canRerun = false,
}: {
  message: Message
  text: string
  canRead?: boolean
  canRerun?: boolean
}) {
  const pinMessage = useStore((s) => s.pinMessage)
  const setRemembering = useStore((s) => s.setRemembering)
  const forkFrom = useStore((s) => s.forkFrom)
  const speaking = useStore((s) => s.speakingId === message.id)
  const recording = useRecording()
  const busy = useBusy(message.chatId)
  const first = canRead || canRerun || recording
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon-action" aria-label="More" title="More">
          <EllipsisIcon className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {canRead && (
          <DropdownMenuItem onSelect={() => readAloud(message.id, text)}>
            {speaking ? <SquareIcon /> : <Volume2Icon />}
            {speaking ? 'Stop reading' : 'Read aloud'}
          </DropdownMenuItem>
        )}
        {canRerun && <RerunItems message={message} />}
        {recording && (
          <DropdownMenuItem onSelect={() => inspect(message.id)}>
            <ScanSearchIcon /> Inspect the request
          </DropdownMenuItem>
        )}
        {first && <DropdownMenuSeparator />}
        {text && (
          <DropdownMenuItem onSelect={() => reportErrors(pinMessage(message))}>
            <PinIcon /> Pin to chat
          </DropdownMenuItem>
        )}
        {text && (
          <DropdownMenuItem onSelect={() => setRemembering(text)}>
            <BrainIcon /> Remember…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => toggleBookmark(message)}>
          {message.bookmarked ? <BookmarkXIcon /> : <BookmarkIcon />}
          {message.bookmarked ? 'Remove bookmark' : 'Bookmark'}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => reportErrors(forkFrom(message))}>
          <GitForkIcon /> Fork from here
        </DropdownMenuItem>
        <DropdownMenuItem
          // Export… (11.10) about this message, as about one selected with ⌥↑.
          onSelect={() => useStore.getState().openPalette('export', undefined, message.id)}
        >
          <DownloadIcon /> Export…
        </DropdownMenuItem>
        {message.branch && !message.comparedWith && (
          <DropdownMenuItem disabled={busy} onSelect={() => deleteVersion(message)}>
            <Trash2Icon /> Delete this version
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Copy, and its menu. A structured reply (`copies`) copies its JSON, or its card as plain text. */
function ReplyCopyButton({ text, copies }: { text: string; copies: { json: string; card: string } | null }) {
  const [copied, setCopied] = useState(false)
  return (
    <>
      <Button
        title="Copy, formatted for apps like Mail and as Markdown for editors"
        variant="quiet"
        size="action"
        onClick={() => {
          if (copies) copyText(copies.json, 'Reply copied as JSON.')
          else copyReply(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        }}
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button title="More ways to copy" aria-label="More ways to copy" variant="quiet" size="icon-action">
            <ChevronDownIcon className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {copies ? (
            <DropdownMenuItem onSelect={() => copyText(copies.json, 'Reply copied as JSON.')}>
              Copy as JSON
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => copyText(text, 'Reply copied as Markdown.')}>
              Copy as Markdown
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => copyText(copies?.card ?? markdownToPlainText(text), 'Reply copied as plain text.')}
          >
            Copy as plain text
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/**
 * Paste (paste back), as Markdown and formatted text for the app to pick, with a menu for Markdown or
 * plain text on its own. On the last reply the tooltip and menu show the shortcuts, which only
 * paste that one.
 */
function PasteButton({
  text,
  isLast,
  copies,
}: {
  text: string
  isLast: boolean
  copies: { json: string; card: string } | null
}) {
  const pasteHint = useShortcutHint('paste-last-reply')
  const plainKeys = useStore((s) => s.settings?.windowShortcuts['paste-last-reply-plain'])
  return (
    <>
      <Button
        title={`Paste into the app you came from${isLast ? pasteHint : ''}`}
        variant="quiet"
        size="action"
        onClick={() => (copies ? pasteBack(copies.json) : pasteReply(text))}
      >
        {/* "Paste", as code blocks and tables say (12.11); the tooltip says where it goes. */}
        <ClipboardPasteIcon className="size-3.5" /> Paste
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button title="More ways to paste" aria-label="More ways to paste" variant="quiet" size="icon-action">
            <ChevronDownIcon className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {copies ? (
            <DropdownMenuItem onSelect={() => pasteBack(copies.json)}>Paste as JSON</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => pasteBack(text)}>Paste as Markdown</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => pasteBack(copies?.card ?? markdownToPlainText(text))}>
            Paste as plain text
            {isLast && plainKeys && <DropdownMenuShortcut>{formatShortcut(plainKeys)}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

function AssistantMessage({
  message,
  isLast,
  canRerun,
  canPaste,
}: {
  message: Message
  isLast: boolean
  canRerun: boolean
  canPaste: boolean
}) {
  const chat = useCurrentChat()
  const chatModel = chat?.model
  const action = message.errorAction
  const streaming = message.status === 'streaming'
  const status = useChatStatus(message.chatId)
  const retry = streaming && status?.type === 'replying' ? status.retry : undefined
  // Its turn ended with commands still running in the background: the reply waits for them. This
  // reply, not the one beside it (side by side).
  const activity = streaming && status?.type === 'replying' ? status.activity : undefined
  const waitingOn = activity?.type === 'waiting' && activity.messageId === message.id ? activity.on : null
  const models = useStore((s) => s.models)
  const providers = useStore((s) => s.providers)
  const accounts = useStore((s) => s.settings?.accounts)
  const text = messageText(message)
  // A failed reply's tools that finished, which Retry goes on from (9.2).
  const ranTools = message.status === 'error' ? finishedTools(message.parts).length : 0
  const copies = structuredCopies(message)
  const ending = message.finishReason ? ENDINGS[message.finishReason] : undefined
  const usage = usageLabel(message.usage)
  const otherLogo = useProviderLogo(message.model?.providerId)
  // The composer already shows the chat's model; only name one that differs.
  // A tool it left unrun says why under it ("…when you stopped the reply"), so the row doesn't say
  // Stopped as well.
  // One folded under a hand-off is out of sight, so it doesn't count.
  const folded = handOffTree(message.parts).folded
  const toolSaysWhy = message.parts.some(
    (p, i) => p.type === 'tool' && !folded.has(i) && whyNotRun(p.state, replyEnding(message)) !== null,
  )
  const maybeNotes: (Note | false | null | undefined)[] = [
    message.status === 'stopped' &&
      !toolSaysWhy && {
        // Stopped by sleep (12.26), it carries on when the Mac wakes; shown only until it does.
        text: message.finishReason === 'slept' ? 'Stopped when your Mac slept' : 'Stopped',
        hint:
          message.finishReason === 'interrupted'
            ? 'pockagent quit while it was replying'
            : message.finishReason === 'slept'
              ? 'It carries on by itself once your Mac is awake and online'
              : undefined,
      },
    ending && { text: ending.label, hint: ending.hint, warn: true },
    message.model &&
      !sameModel(message.model, chatModel) && {
        // On another key of the same provider (8.16a), the model's name alone would say nothing new.
        text: otherKey(message.model, chatModel)
          ? `${modelName(models, message.model)} on ${providerLabel(message.model.providerId, providers, accounts ?? {})}`
          : modelName(models, message.model),
        hint: 'Written by a different model from the one this chat uses now',
        logo: otherLogo,
      },
    // Said when the model was sent another level than asked, or the chat has moved on from it.
    chat && thinkingNote(message.reasoning, chat.reasoning),
    // What it cost is there on hover; the rest say something's different about this reply.
    usage && message.usage ? { text: usage, hint: describeUsage(message.usage), quiet: true } : null,
  ]
  // The cost, shown on hover, goes first: hidden, it keeps its room, and the notes always shown stay
  // at the row's right end rather than floating left of an empty gap.
  const shown = maybeNotes.filter((note): note is Note => !!note)
  const notes = [...shown.filter((note) => note.quiet), ...shown.filter((note) => !note.quiet)]
  // A reply that failed before writing anything keeps ⋯ and Inspect in its error box (12.5), rather
  // than on a row of their own under it.
  const inBox = message.status === 'error' && !text
  // The row keeps Copy, Regenerate and Paste; the rest is in ⋯, named (12.23).
  const more = (
    <>
      <MoreMenu
        message={message}
        text={text}
        canRead={canPaste && !!text}
        canRerun={canRerun && message.status !== 'error'}
      />
      {message.bookmarked && <BookmarkMark message={message} />}
    </>
  )

  return (
    // Waiting on a background command, nothing is being written: styles.css drops the caret.
    <div className="group relative" data-waiting={waitingOn ? '' : undefined}>
      <Speaker>{message.model ? `${modelName(models, message.model)} said:` : 'The reply:'}</Speaker>
      {message.parts.length > 0 ? (
        <MessageParts
          chatId={message.chatId}
          messageId={message.id}
          parts={message.parts}
          streaming={streaming}
          waiting={!!waitingOn}
          format={message.format}
          ending={replyEnding(message)}
          pictures={message.attachments}
          editsPictures
          // A failed reply has Retry in its error box; a stopped one's tools offer Try again.
          // One way to try again: the row's Regenerate, not a second button under the tool (the
          // review of Liam's list: two statuses and two retries for one stopped tool).
        />
      ) : (
        streaming && <Waiting model={message.model ?? chatModel} since={message.createdAt} />
      )}
      {retry && <Retrying retry={retry} />}
      {waitingOn && <WaitingFor on={waitingOn} />}
      {message.status === 'error' && (
        <ErrorBox
          className="mt-2"
          actions={
            <>
              {isLast && action && (
                <Button size="xs" variant="outline" onClick={() => runAction(action)}>
                  {ACTION_LABELS[action.type]}
                </Button>
              )}
              {canRerun && ranTools === 0 && (
                <Button size="xs" variant="outline" onClick={() => regenerate(message)}>
                  Try again
                </Button>
              )}
              {/* Its tools ran (9.2): Retry goes on from them, so a fetch or an action doesn't happen twice. */}
              {canRerun && ranTools > 0 && (
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    title={`Goes on from its ${ranTools === 1 ? 'tool, which doesn’t' : `${ranTools} tools, which don’t`} run again. ⌥-click to start over`}
                    onClick={(e) => regenerate(message, undefined, e.altKey)}
                  >
                    Try again
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    title="Asks again from your message, so its tools run again"
                    onClick={() => regenerate(message, undefined, true)}
                  >
                    Retry from the start
                  </Button>
                </div>
              )}
              {inBox && (
                <>
                  <BranchSwitcher message={message} />
                  {more}
                </>
              )}
            </>
          }
        >
          {message.error}
        </ErrorBox>
      )}
      {message.bookmarked && streaming && (
        // A streaming reply has no buttons yet: its mark shows where they'll be (11.12).
        <div className="mt-1 flex h-6 items-center">
          <BookmarkMark message={message} />
        </div>
      )}
      {message.bookmarked && !isLast && !streaming && !inBox && (
        // An older reply's buttons, its mark among them, only show on hover; until then the mark
        // shows alone, in their place. Only for the eye: the buttons are there for VoiceOver.
        <span
          aria-hidden
          className="absolute top-full left-0 flex size-6 items-center justify-center text-brand transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 in-data-selected:opacity-0"
        >
          <BookmarkIcon className="size-3.5 fill-current" />
        </span>
      )}
      {!streaming && !inBox && (
        <div
          className={cn(
            'flex h-6 items-center gap-0.5 transition-opacity',
            // Older replies show their actions in the gap below on hover, on focus, when selected or
            // while the paste menu is open, taking no space.
            isLast
              ? 'mt-1'
              : 'absolute inset-x-0 top-full opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 in-data-selected:opacity-100 has-data-[state=open]:opacity-100',
          )}
        >
          <BranchSwitcher message={message} />
          {text && <ReplyCopyButton text={text} copies={copies} />}
          {isLast && canRerun && message.status !== 'error' && message.finishReason === 'length' && (
            <Button
              title="Ask the model to carry on from where it stopped"
              variant="quiet"
              size="action"
              onClick={() => runCommand('continue-reply')}
            >
              <ChevronsRightIcon className="size-3.5" /> Continue
            </Button>
          )}
          {/* A failed reply has Retry instead. An older reply's is an icon, to keep its row short. */}
          {canRerun && message.status !== 'error' && (
            <Button
              variant="quiet"
              size={isLast ? 'action' : 'icon-action'}
              aria-label="Regenerate"
              title="Regenerate: write this reply again, keeping this one as another version"
              onClick={() => regenerate(message)}
            >
              <RotateCcwIcon className="size-3.5" />
              {isLast && 'Regenerate'}
            </Button>
          )}
          {canPaste && <PasteButton text={text} isLast={isLast} copies={copies} />}
          {more}
          {/* One line: what the reply says about itself ("Stopped", another model) stays whole, and
              the cost, shown on hover, shortens with "…" in the small window rather than spilling
              past the edge (12.11). Each note's hover says it in full. */}
          <span className="ml-auto flex min-w-0 items-center pl-1 text-2xs whitespace-nowrap text-muted-foreground">
            {notes.map((note, i) => (
              <span
                key={note.text}
                title={note.hint}
                className={cn(
                  note.quiet ? 'min-w-0 truncate' : 'shrink-0',
                  note.warn && 'text-amber-600 dark:text-amber-400',
                  note.quiet &&
                    'opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 in-data-selected:opacity-100',
                )}
              >
                {i > 0 && !notes[i - 1]!.quiet && '\u00a0·\u00a0'}
                {note.logo && <ProviderLogo logo={note.logo} className="mr-1 inline size-3 align-[-2px]" />}
                {note.text}
                {/* The hidden cost's dot hides with it. */}
                {note.quiet && i < notes.length - 1 && '\u00a0·\u00a0'}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * How a conflict fix ended (15.9), under the agent's last reply: fixed and pushed, or stopped and
 * the branch put back, with what the replies cost. The whole story on hover.
 */
function ConflictLine({ report }: { report: ConflictReport }) {
  const stopped = report.outcome === 'stopped'
  return (
    <div className="flex items-center gap-3 pt-6 text-xs text-muted-foreground">
      <div className="h-px flex-1 bg-border" />
      <span title={report.said} className="flex max-w-[75%] min-w-0 items-center gap-1.5">
        <GitPullRequestArrowIcon className={cn('size-3 shrink-0', stopped && 'text-destructive')} />
        <span className="truncate">
          {conflictLine(report)}
          {report.cost ? ` · ${formatCost(report.cost)}` : ''}
        </span>
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  )
}

/** Where the chat's folder changed (8.1): what follows was written there, or with none. */
/** A merge when green that ended (15.6): merged, cancelled or given up, with why on hover. */
function MergeLine({ request, below = false }: { request: MergeRequest; below?: boolean }) {
  const merged = request.status === 'merged'
  return (
    <div className={cn('flex items-center gap-3 text-xs text-muted-foreground', below ? 'pt-6' : 'pb-6')}>
      <div className="h-px flex-1 bg-border" />
      <a
        href={request.url}
        onClick={(e) => {
          e.preventDefault()
          reportErrors(api.window.openLink(request.url))
        }}
        title={`${request.said}\nClick to open it on GitHub`}
        className="flex max-w-[75%] min-w-0 items-center gap-1.5 hover:text-foreground"
      >
        <GitMergeIcon className={cn('size-3 shrink-0', merged && 'text-violet-600 dark:text-violet-400')} />
        <span className="truncate">{mergeHeadline(request)}</span>
      </a>
      <div className="h-px flex-1 bg-border" />
    </div>
  )
}

function FolderLine({ folder }: { folder: string | null }) {
  const home = useStore((s) => s.home)
  return (
    <div className="flex items-center gap-3 pb-6 text-xs text-muted-foreground">
      <div className="h-px flex-1 bg-border" />
      <span
        className="flex max-w-[75%] min-w-0 items-center gap-1.5"
        title="Where @ paths and ! commands start from here on"
      >
        <FolderIcon className="size-3 shrink-0" />
        <span className="truncate">{folder ? `Project: ${shortPath(folder, home)}` : 'No project'}</span>
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  )
}

/**
 * Above the first message of a chat another one started (start_chat): which, and a click opens it.
 * Its title as it is now; once it's gone (deleted, or never on this Mac: a chat imported without
 * it), only that it was there.
 */
function StartedFromLine({ chatId }: { chatId: string }) {
  const title = useStore((s) => s.chats.find((c) => c.id === chatId)?.title)
  const text =
    title === undefined ? (
      'Started from a chat that’s gone'
    ) : (
      <>
        Started from <span className="text-foreground">“{title}”</span>
      </>
    )
  return (
    <div className="flex items-center gap-3 pb-6 text-xs text-muted-foreground">
      <div className="h-px flex-1 bg-border" />
      {title === undefined ? (
        <span className="flex items-center gap-1.5">
          <CornerLeftUpIcon className="size-3 shrink-0" />
          {text}
        </span>
      ) : (
        <button
          type="button"
          className="flex max-w-[75%] min-w-0 items-center gap-1.5 rounded-full px-2 py-0.5 hover:bg-muted hover:text-foreground active:bg-pressed"
          title="Open the chat that started this one"
          onClick={() => void useStore.getState().openChat(chatId)}
        >
          <CornerLeftUpIcon className="size-3 shrink-0" />
          <span className="truncate">{text}</span>
        </button>
      )}
      <div className="h-px flex-1 bg-border" />
    </div>
  )
}

/**
 * Where a summary stands in for the messages above it: the model is sent the summary instead of
 * them. Shows "Summarising…" while one is being written. See docs/concepts/compaction.md.
 */
function SummaryDivider({ message }: { message?: Message }) {
  const [open, setOpen] = useFold(foldKey(message?.id ?? ''))
  const models = useStore((s) => s.models)
  const usage = message ? usageLabel(message.usage) : null
  const label = (
    <span className="flex items-center gap-1.5">
      {message ? (
        <>
          Summarised
          <ChevronDownIcon className={cn('size-3 transition-transform', open && 'rotate-180')} />
        </>
      ) : (
        <>
          <Spinner className="size-3" />
          Summarising earlier messages…
        </>
      )}
    </span>
  )
  return (
    <div className="text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <div className="h-px flex-1 bg-border" />
        {message ? (
          <button
            type="button"
            aria-expanded={open}
            className="rounded-full px-2 py-0.5 hover:bg-muted active:bg-pressed hover:text-foreground"
            title="The model is sent this summary instead of the messages above. Click to read it."
            onClick={() => setOpen(!open)}
          >
            {label}
          </button>
        ) : (
          label
        )}
        <div className="h-px flex-1 bg-border" />
      </div>
      {message && open && (
        // ⌘F doesn't search summaries (shared/find.ts), so it doesn't mark them either.
        <div data-no-find className="mt-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-foreground">
          <Markdown text={messageText(message)} messageId={message.id} />
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            {message.model && <span>Written by {modelName(models, message.model)}</span>}
            {usage && message.usage && <span title={describeUsage(message.usage)}>{usage}</span>}
            <CopyButton text={messageText(message)} />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The messages that are already old when a chat comes on screen. Your first message in a new chat
 * is only just made, so it still eases in.
 */
function settledIds(messages: Message[]): Set<string> {
  const now = Date.now()
  return new Set(messages.flatMap((m) => (now - m.createdAt > 1000 ? [m.id] : [])))
}

/** A row in the list: a message, or the "Summarising…" line while a summary is written. */
/** `partner`: a reply side by side with `message`, shown beside it (ComparePair). */
type Row =
  { key: string; message: Message; index: number; partner?: Message } | { key: 'summarising'; message?: undefined }

/** What makes a message one you can select with ⌥↑ and act on with its keys, and ⌘F can find. */
type MessageBox = Pick<HTMLAttributes<HTMLDivElement>, 'tabIndex' | 'onKeyDown' | 'onBlur'> & {
  'data-message-id': string
  'data-selected': true | undefined
}

/** A selected message's ring. */
/**
 * Where you left each chat this session (12.19): its scroll position, or 'bottom'. Gone when
 * pockagent quits.
 */
const scrollPlaces = new Map<string, number | 'bottom'>()

/** A toast's height and the gap under it, kept clear below the last reply while one shows. */
const TOAST_ROOM = 64

/** How long after the column last changed width the text you were reading is held in place. */
const RESIZE_HOLD_MS = 300

const MESSAGE_BOX =
  'scroll-m-3 rounded-lg outline-none data-selected:ring-2 data-selected:ring-ring/60 data-selected:ring-offset-4 data-selected:ring-offset-background'

/** A guess at a row's height before it's been on the page, from how much text it has. */
function estimateHeight(row: Row, startedFrom: boolean): number {
  if (!row.message) return 24
  // The first message of a chat another started has "Started from “…”" over it.
  if (startedFrom && row.index === 0) return 40 + estimateHeight(row, false)
  if (row.message.role === 'summary') return 24
  const length = [row.message, row.partner].reduce(
    (most, m) => Math.max(most, m?.parts.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 0), 0) ?? 0),
    0,
  )
  return 56 + Math.ceil(length / 70) * 24
}

/**
 * The open chat's messages. Only the ones on screen, and a few either side, are on the page
 * (@tanstack/react-virtual), so a chat with a thousand messages opens as fast as one with ten.
 * Each row is measured once it's there. The selected message, your last message (which you can
 * edit) and the message ⌘F is on stay on the page wherever you scroll.
 */
/** How the list fades into the composer: 24 px at the bottom, 56 px scrolled up (MessageList). */
const FADE_AT_BOTTOM = 'linear-gradient(to bottom, black calc(100% - 24px), transparent)'
const FADE_SCROLLED_UP =
  'linear-gradient(to bottom, black calc(100% - 56px), rgb(0 0 0 / 0.2) calc(100% - 28px), transparent)'

export function MessageList({ messages }: { messages: Message[] }) {
  // Only the usual toaster's, above the composer: the text size pill sits in the top corner.
  const toasts = useSonner().toasts.filter((t) => !t.toasterId)
  const scroller = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** Whether you're at the bottom, so new text should keep it in view. */
  const [atBottom, setAtBottom] = useState(true)
  // From the chat's status rather than the last message, which isn't a streaming reply yet while
  // older messages are being summarised.
  const status = useChatStatus(messages[0]?.chatId)
  const busy = useBusy(messages[0]?.chatId)
  // A worker's chat (hand_off) only shows what it did: nothing in it is edited or written again.
  const worker = useStore((s) => !!s.chats.find((c) => c.id === messages[0]?.chatId)?.handOff)
  const actionsOf = (index: number): ReturnType<typeof messageActions> => {
    const actions = messageActions(messages, index, busy)
    return worker ? { ...actions, canEdit: false, canRegenerate: false } : actions
  }
  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user')
  const compacting = status?.type === 'compacting'
  const selectedId = useStore((s) => s.selectedMessageId)
  const foundId = useStore((s) => s.foundMessageId)
  const clearSelected = useStore((s) => s.clearSelectedMessage)
  /** The message whose attachments O listed, while the list is open. */
  const [listing, setListing] = useState<string | null>(null)
  // Messages above the latest summary are only on screen; the model gets the summary instead.
  const summaryIndex = latestSummary(messages)
  // The chat that started this one (start_chat), named above its first message.
  const startedFrom = useStore((s) => s.chats.find((c) => c.id === messages[0]?.chatId)?.startedFrom ?? null)
  // Merges that ended (15.6), each a line in the transcript where it happened.
  const merges = useStore((s) => s.merges)
  const endedMerges = useMemo(
    () => merges.filter((r) => r.chatId === messages[0]?.chatId && r.finishedAt !== undefined),
    [merges, messages],
  )
  // Conflict fixes that ended (15.9), by the message their line goes under: the agent's reply to
  // pockagent's last message, or that message itself with no reply on screen.
  const conflictReports = useMemo(() => {
    const at = new Map<string, ConflictReport>()
    for (const m of messages) {
      const report = m.parts.find((p) => p.type === 'text' && p.report)
      if (report?.type !== 'text' || !report.report) continue
      at.set(messages.find((r) => r.parentId === m.id)?.id ?? m.id, report.report)
    }
    return at
  }, [messages])
  /** Where request `r`'s line goes relative to message `index`: above it, below it (the last), or neither. */
  const mergeLineAt = (r: MergeRequest, index: number): 'above' | 'below' | null => {
    const at = r.finishedAt ?? 0
    const message = messages[index]
    if (!message) return null
    const previous = messages[index - 1]
    if (at <= message.createdAt && (!previous || at > previous.createdAt)) return 'above'
    if (index === messages.length - 1 && at > message.createdAt) return 'below'
    return null
  }

  const rows: Row[] = []
  messages.forEach((message, index) => {
    // A new summary lands just above your latest message.
    if (compacting && index === lastUserIndex) rows.push({ key: 'summarising' })
    // A reply side by side with the one before it is shown beside that one.
    if (message.comparedWith && messages[index - 1]?.id === message.comparedWith) return
    const next = messages[index + 1]
    const partner = message.comparedWith && next?.id === message.comparedWith ? next : undefined
    if (message.role !== 'summary' || message.status === 'complete')
      rows.push({ key: message.id, message, index, ...(partner ? { partner } : {}) })
  })
  const kept = [selectedId, foundId, listing, messages[lastUserIndex]?.id].flatMap((id) => {
    const index = id ? rows.findIndex((row) => row.message && (row.key === id || row.partner?.id === id)) : -1
    return index === -1 ? [] : [index]
  })
  const compact = useStore((s) => s.settings?.density === 'compact')
  // The Reading aloud pill (12.25) sits there too.
  const reading = useStore((s) => s.speakingId !== null)
  const toastRoom = toasts.length > 0 || reading ? TOAST_ROOM : 0
  /** The text held at the top after the column changed width (below). */
  const resized = useRef<PlaceHold | null>(null)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  // The React Compiler would skip this component, but the app doesn't use it; the virtualiser
  // re-renders the list itself when it scrolls or measures a row.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => rows[index]!.key,
    estimateSize: (index) => estimateHeight(rows[index]!, !!startedFrom),
    rangeExtractor: (range) => [...new Set([...defaultRangeExtractor(range), ...kept])].sort((a, b) => a - b),
    overscan: 3,
    // Density: Compact (12.18) brings messages closer.
    gap: compact ? 14 : 24,
    paddingStart: 16,
    // Room under the last reply while a toast shows above the composer, so it doesn't cover the
    // reply's buttons (12.23).
    paddingEnd: 24 + toastRoom,
    useFlushSync: false,
    // While the text is held after a change of width: a row above that changes height a moment
    // after the rewrap (a code block starting to scroll sideways) moves the scroll at once, and
    // the rows would be placed a frame later, after a frame drawn with the text jumped. Placed
    // straight after, before that frame is drawn (and not from inside React's own commit).
    onChange: (_, sync) => {
      if (sync && resized.current) queueMicrotask(() => flushSync(redraw))
    },
    // The virtualiser's own scrolls while the text is held count as the hold's: any other ends it.
    scrollToFn: (offset, options, instance) => {
      elementScroll(offset, options, instance)
      if (resized.current && scroller.current) resized.current.scrollTop = scroller.current.scrollTop
    },
  })

  // Changes when you send something, open another chat or jump to the latest message (⌘K).
  // Each way, go to the bottom.
  const jumped = useStore((s) => s.jumpedToLatest)
  const anchor = `${messages[0]?.chatId}:${messages[lastUserIndex]?.id}:${jumped}`
  const chatId = messages[0]?.chatId
  const [seenAnchor, setSeenAnchor] = useState(anchor)
  // Where to put a chat you've come back to (12.19), once it's drawn.
  const [restore, setRestore] = useState<number | null>(null)
  if (anchor !== seenAnchor) {
    // Back on a chat you'd scrolled up in, it's where you left it; otherwise, at the bottom.
    const switched = !seenAnchor.startsWith(`${chatId}:`)
    const place = switched && chatId ? scrollPlaces.get(chatId) : undefined
    setSeenAnchor(anchor)
    setAtBottom(typeof place !== 'number')
    setRestore(typeof place === 'number' ? place : null)
  }

  // Messages already there when a chat comes on screen stay still; ones that arrive while you
  // watch ease in, once: scrolled away and back, they're just there.
  const [shown, setShown] = useState(() => ({ chatId, ids: settledIds(messages) }))
  if (chatId !== shown.chatId) setShown({ chatId, ids: settledIds(messages) })
  const eased = (id: string): void => setShown((s) => ({ ...s, ids: new Set(s.ids).add(id) }))

  // Follow new text while you're at the bottom; stay put if you've scrolled up to read. Only when
  // there's more to show or you've just come back: going down on every render (the virtualiser
  // renders as you start scrolling) undid each small step up, so a gentle trackpad couldn't leave
  // the bottom (Review 2).
  const followed = useRef({ height: 0, atBottom, toastRoom })
  const lastTop = useRef(0)
  // What you've just opened or closed (a row of tool calls, a thought, the changes) and where it
  // was on screen. For a moment it stays there, growing down, instead of the list following the
  // bottom and pushing it off the top (Liam's list).
  const toggled = useRef<{ el: Element; top: number; until: number } | null>(null)
  // Scrolled up, the text at the top of the list, noted as you scroll. When the column changes
  // width (a resize of the expanded window, the sidebar) the replies rewrap, and for a moment after
  // each change that text is put back at the top, rather than the list keeping its scroll position
  // and showing other text there. At the bottom the list follows the bottom instead.
  const place = useRef<ScrollAnchor | null>(null)
  const following = useRef(atBottom)
  /** Puts the text held after a change of width back where it was, while the hold lasts. */
  const keepPlace = (el: HTMLElement): void => {
    const hold = stillHeld(resized.current, el.scrollTop, performance.now())
    resized.current = hold
    if (!hold) return
    const now = anchorTop(hold.anchor, el)
    const next =
      now === null ? null : keptScrollTop(el.scrollTop, hold.anchor.top, now, el.scrollHeight - el.clientHeight)
    if (next !== null) el.scrollTop = next
    hold.scrollTop = el.scrollTop
  }
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let width = el.clientWidth
    // After the new width's layout, before it's painted.
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      const now = performance.now()
      const anchor = stillHeld(resized.current, el.scrollTop, now)?.anchor ?? place.current
      if (!anchor || following.current) return
      resized.current = { anchor, until: now + RESIZE_HOLD_MS, scrollTop: el.scrollTop }
      // The virtualiser has measured the rewrapped rows (its observer was made first, with the
      // rows), but would place them a frame late, after one drawn with rows overlapping or apart:
      // placed now, and the text put back, before this frame is drawn.
      flushSync(redraw)
      keepPlace(el)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (restore === null || !scroller.current) return
    scroller.current.scrollTop = restore
    setRestore(null)
  }, [restore])
  // Another chat's text isn't this one's place.
  useLayoutEffect(() => {
    place.current = null
    resized.current = null
  }, [chatId])
  // After every render on purpose. setAtBottom settles: a second pass sets the same value.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const last = followed.current
    const held = toggled.current
    following.current = atBottom
    if (atBottom) resized.current = null
    if (held && performance.now() < held.until) {
      el.scrollTop += held.el.getBoundingClientRect().top - held.top
      setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
    } else if (atBottom && (el.scrollHeight !== last.height || !last.atBottom)) {
      // Making room for a toast glides the reply up, rather than jumping it.
      if (toastRoom > last.toastRoom && !reducedMotion()) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      else el.scrollTop = el.scrollHeight
    } else if (resized.current) {
      // The virtualiser has just placed the rewrapped rows: the held text goes back to the top.
      keepPlace(el)
    }
    // Noted after the rows are drawn too: a scroll comes before the virtualiser has put the rows
    // for the new position on the page.
    if (!atBottom && !resized.current && list.current) place.current = anchorAt(el, list.current)
    followed.current = { height: el.scrollHeight, atBottom, toastRoom }
  })

  // A selected message that's gone (a reply regenerated with ⌘R) gives the keyboard back to the
  // composer, rather than leaving it nowhere.
  useEffect(() => {
    if (selectedId && !messages.some((m) => m.id === selectedId)) clearSelected(true)
  }, [messages, selectedId, clearSelected])

  // ⌥↑ and ⌥↓ select a message: give it the keyboard, so C, E, R, P, O and B reach it, and bring it into view.
  useEffect(() => {
    const el = selectedId && scroller.current?.querySelector<HTMLElement>(`[data-message-id="${selectedId}"]`)
    if (!el) return
    el.focus({ preventScroll: true })
    // Going to the message is moving on: a resize's hold mustn't pull the list back.
    resized.current = null
    el.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  /**
   * C copies the selected message, E edits it, R reruns it and P pastes it back, when its buttons
   * would. O opens its attachment, or lists them when it has several. Esc lets go. Only keys
   * pressed on the message itself: ones typed in its list of attachments reach it too, through
   * React's tree, and they're for the list.
   */
  const onMessageKey = (e: KeyboardEvent, message: Message, index: number): void => {
    if (e.target !== e.currentTarget) return
    if (message.id !== selectedId || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const text = messageText(message)
    const { canEdit, canRegenerate, canPaste } = actionsOf(index)
    if (e.key === 'Escape') {
      // Or Esc would also hide the window.
      e.stopPropagation()
      clearSelected(true)
    } else if (e.code === 'KeyC' && text) {
      if (message.role === 'assistant') copyReply(text)
      else copyText(text, 'Message copied.')
    } else if (e.code === 'KeyB') {
      toggleBookmark(message)
    } else if (e.code === 'KeyE' && canEdit) {
      useStore.getState().setEditRequested(message.id)
    } else if (e.code === 'KeyR' && canRegenerate) {
      // The new reply takes this one's place on screen, so hand the keyboard back first.
      clearSelected(true)
      regenerate(message)
    } else if (e.code === 'KeyP' && canPaste) {
      pasteReply(text)
    } else if (e.code === 'KeyO' && message.attachments.length > 0) {
      const [first, ...rest] = attachmentGroups(message.attachments)
      if (rest.length > 0) setListing(message.id)
      else if (first) attachmentActions(first.item, { id: first.item.id }).open?.()
    } else return
    e.preventDefault()
  }

  const box = (m: Message, i: number): MessageBox => ({
    'data-message-id': m.id,
    'data-selected': m.id === selectedId || undefined,
    tabIndex: -1,
    onKeyDown: (e) => onMessageKey(e, m, i),
    // Clicking elsewhere, or editing it, lets go of the selection. Its list of attachments
    // doesn't, nor ⌘K or another dialog, whose commands act on it; the message gets the keyboard
    // back when they close.
    onBlur: (e) =>
      m.id === useStore.getState().selectedMessageId &&
      m.id !== listing &&
      !(e.relatedTarget instanceof Element && e.relatedTarget.closest('[role="dialog"]')) &&
      clearSelected(false),
  })

  // Where the chat's folder changed (8.1), a quiet line says so above the message; above the first,
  // the chat that started this one. A merge that ended (15.6) has its line where it happened: above
  // the first message after it, or below the last.
  const renderRow = (row: Row) => {
    const moved = row.message ? folderChangedTo(messages, row.index) : null
    const from = row.message && row.index === 0 ? startedFrom : null
    const before = row.message ? endedMerges.filter((r) => mergeLineAt(r, row.index) === 'above') : []
    const after = row.message ? endedMerges.filter((r) => mergeLineAt(r, row.index) === 'below') : []
    const fixed = row.message ? conflictReports.get(row.message.id) : undefined
    return moved || from || before.length || after.length || fixed ? (
      <>
        {from && <StartedFromLine chatId={from} />}
        {moved && <FolderLine folder={moved.folder} />}
        {before.map((r) => (
          <MergeLine key={r.id} request={r} />
        ))}
        {renderMessage(row)}
        {fixed && <ConflictLine report={fixed} />}
        {after.map((r) => (
          <MergeLine key={r.id} request={r} below />
        ))}
      </>
    ) : (
      renderMessage(row)
    )
  }

  const renderMessage = (row: Row) => {
    if (!row.message) return <SummaryDivider />
    const { message: m, index: i } = row
    if (m.role === 'summary') return <SummaryDivider message={m} />
    if (row.partner) {
      // Each reply is a message of its own, next to the other: the partner is the next in the list.
      return (
        <div
          onAnimationEnd={(e) => e.target === e.currentTarget && eased(m.id)}
          className={cn(!shown.ids.has(m.id) && 'message-in')}
        >
          <ComparePair pair={[m, row.partner]} box={(one) => box(one, one.id === m.id ? i : i + 1)} />
        </div>
      )
    }
    return (
      <div
        {...box(m, i)}
        onAnimationEnd={(e) => e.target === e.currentTarget && eased(m.id)}
        className={cn(MESSAGE_BOX, i < summaryIndex && 'opacity-60', !shown.ids.has(m.id) && 'message-in')}
      >
        {m.role === 'user' ? (
          <UserMessage
            message={m}
            canEdit={actionsOf(i).canEdit}
            listing={m.id === listing}
            onListed={() => setListing(null)}
          />
        ) : (
          <AssistantMessage
            message={m}
            isLast={i === messages.length - 1}
            canRerun={actionsOf(i).canRegenerate}
            canPaste={actionsOf(i).canPaste}
          />
        )}
      </div>
    )
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        // Room below the last reply, so its row of actions sits above the fade, not in it.
        // The scrollbar's room is kept either way, so the column doesn't move 8px as a chat grows
        // long enough to scroll.
        className="h-full overflow-y-auto pb-6 [scrollbar-gutter:stable]"
        // Messages fade out above the composer instead of stopping at a hard edge; further while
        // scrolled up, so the jump button sits on faded text (12.11), at the right, clear of the
        // reading column (12.28). A mask, not a layer of the background over them: the window's
        // background is see-through, and a second layer of it drew a darker band with a hard line
        // at the composer in dark mode (Liam's list).
        style={{ maskImage: atBottom ? FADE_AT_BOTTOM : FADE_SCROLLED_UP }}
        onScroll={(e) => {
          const el = e.currentTarget
          const top = el.scrollTop
          const fromEnd = el.scrollHeight - top - el.clientHeight
          // From the rows' new heights too: when they change (a text size step, a narrower window)
          // the virtualiser moves the scroll before the list's own height catches up, and that
          // stale height made a scroll at the bottom look like one far from it, so the list
          // stopped following and left a gap under the reply (Liam, 27 December).
          const behind = virtualizer.getTotalSize() - (list.current?.offsetHeight ?? 0)
          const near = fromEnd + behind < 40
          const up = top < lastTop.current
          lastTop.current = top
          // Following, only moving up away from the bottom leaves it: the wheel says whether you
          // left. Not following, reaching it takes moving down to where both heights say it is,
          // so a row collapsing above you doesn't pull you down to the latest message.
          setAtBottom((was) => {
            const next = was ? !(up && !near) : !up && near && fromEnd < 40
            if (chatId) scrollPlaces.set(chatId, next ? 'bottom' : top)
            return next
          })
          // While the text is held after a change of width, the scrolls are the hold's; any other
          // (a key, the scrollbar, find going to a match) is yours, and ends it.
          resized.current = stillHeld(resized.current, top, performance.now())
          if (list.current && !resized.current) place.current = anchorAt(el, list.current)
        }}
        // Scrolling up means you want to read: stop following at once, not only 40px up, or new
        // text pulls you back down mid-step.
        onWheel={(e) => {
          toggled.current = null
          resized.current = null
          if (e.deltaY < 0) setAtBottom(false)
        }}
        // Keys and the scrollbar scroll too: the hold lets go of the list for them as well.
        onKeyDown={() => (resized.current = null)}
        onPointerDown={() => (resized.current = null)}
        onClickCapture={(e) => {
          const el = (e.target as Element).closest('summary, [aria-expanded]')
          toggled.current = el && { el, top: el.getBoundingClientRect().top, until: performance.now() + 500 }
        }}
      >
        <div
          ref={list}
          data-message-list
          className="relative mx-auto max-w-reading"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="absolute inset-x-0 top-0 px-4"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              {renderRow(rows[item.index]!)}
            </div>
          ))}
        </div>
      </div>
      {/* Not while a toast shows: they'd sit side by side above the composer (the review of
          Liam's list). */}
      {!atBottom && toasts.length === 0 && (
        <button
          type="button"
          aria-label="Jump to the latest message"
          title="Jump to the latest message"
          onClick={() => setAtBottom(true)}
          className="absolute right-3 bottom-3 rounded-full border bg-popover p-1.5 text-muted-foreground shadow-md hover:text-foreground"
        >
          <ArrowDownIcon className="size-4" />
        </button>
      )}
    </div>
  )
}
