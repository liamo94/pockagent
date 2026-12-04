import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownIcon,
  ChevronsRightIcon,
  ClipboardPasteIcon,
  ChevronDownIcon,
  FileTextIcon,
  LoaderCircleIcon,
  PencilIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { latestSummary } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import type { AttachmentMeta, ErrorAction, FinishReason, Message, RetryNote } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { formatBytes } from '@/lib/attachments'
import { modelName, sameModel } from '@/lib/format'
import { useBusy, useChatStatus, useCurrentChat, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { CopyButton, Markdown } from './Markdown'
import { MessageParts } from './MessageParts'

function Attachments({ items }: { items: AttachmentMeta[] }) {
  if (items.length === 0) return null
  return (
    <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
      {items.map((a) =>
        a.kind === 'image' ? (
          <img
            key={a.id}
            src={`pockagent-attachment://${a.id}`}
            alt={a.name}
            className="max-h-40 max-w-[220px] rounded-lg border object-cover"
          />
        ) : (
          <div key={a.id} className="flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs">
            <FileTextIcon className="size-3.5 text-muted-foreground" />
            {a.name}
            <span className="text-muted-foreground">{formatBytes(a.size)}</span>
          </div>
        ),
      )}
    </div>
  )
}

function TypingDots() {
  return (
    <div className="flex gap-1 py-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="typing-dot size-1.5 rounded-full bg-muted-foreground"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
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

function UserMessage({ message, editable, busy }: { message: Message; editable: boolean; busy: boolean }) {
  const text = messageText(message)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(text)

  const save = (): void => {
    setEditing(false)
    if (draft.trim() && draft !== text) void api.messages.editLast(message.chatId, draft)
  }

  const canEdit = editable && !busy
  // Beside the message, not under it, so they take no space until you hover.
  const actions = (text || canEdit) && !editing && (
    <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
      {text && <CopyButton text={text} iconOnly />}
      {canEdit && (
        <button
          type="button"
          aria-label="Edit"
          title="Edit"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => {
            setDraft(text)
            setEditing(true)
          }}
        >
          <PencilIcon className="size-3.5" />
        </button>
      )}
    </div>
  )

  return (
    <div className="group flex items-end justify-end gap-1">
      {actions}
      <div className={cn('flex max-w-[85%] min-w-0 flex-col items-end', editing && 'w-full')}>
        <Attachments items={message.attachments} />
        {editing ? (
          <div className="w-full">
            <Textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // ⌘↩ saves too. Handling it here stops it also pasting the last reply.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  save()
                }
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setEditing(false)
                }
              }}
            />
            <div className="mt-1.5 flex justify-end gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={save}>
                Send
              </Button>
            </div>
          </div>
        ) : (
          text && (
            <div className="selectable max-w-full rounded-2xl rounded-br-md bg-user-bubble px-3.5 py-2 whitespace-pre-wrap">
              {text}
            </div>
          )
        )}
      </div>
    </div>
  )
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
  hint?: string
  warn?: boolean
}

const ACTION_LABELS: Record<ErrorAction['type'], string> = {
  'open-settings': 'Open Settings',
  'open-billing': 'Open billing page',
  'new-chat': 'New chat',
  'switch-model': 'Switch model',
}

function runAction(action: ErrorAction): void {
  const state = useStore.getState()
  // Main opens the billing page in your browser, as it does any link.
  if (action.type === 'open-settings') state.setView('settings')
  else if (action.type === 'open-billing') window.open(action.url)
  else if (action.type === 'new-chat') void state.openChat(null)
  else state.openPalette('model')
}

function AssistantMessage({ message, isLast, busy }: { message: Message; isLast: boolean; busy: boolean }) {
  const providers = useStore((s) => s.providers)
  const chatModel = useCurrentChat()?.model
  const action = message.errorAction
  const streaming = message.status === 'streaming'
  const status = useChatStatus(message.chatId)
  const retry = streaming && status?.type === 'replying' ? status.retry : undefined
  const models = providers.flatMap((p) => p.models)
  const text = messageText(message)
  const ending = message.finishReason ? ENDINGS[message.finishReason] : undefined
  // The composer already shows the chat's model; only name one that differs.
  const maybeNotes: (Note | false | null | undefined)[] = [
    message.status === 'stopped' && { text: 'Stopped' },
    ending && { text: ending.label, hint: ending.hint, warn: true },
    message.model &&
      !sameModel(message.model, chatModel) && {
        text: modelName(models, message.model),
        hint: 'Written by a different model from the one this chat uses now',
      },
  ]
  const notes = maybeNotes.filter((note): note is Note => !!note)
  // Not while the chat is busy, e.g. summarising before a reply: main would ignore the click.
  const canRerun = isLast && !busy

  return (
    <div className="group relative">
      {message.parts.length > 0 ? (
        <MessageParts parts={message.parts} streaming={streaming} />
      ) : (
        streaming && <TypingDots />
      )}
      {retry && <Retrying retry={retry} />}
      {message.status === 'error' && (
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1 selectable">{message.error}</div>
          {isLast && action && (
            <Button size="sm" variant="outline" className="h-6" onClick={() => runAction(action)}>
              {ACTION_LABELS[action.type]}
            </Button>
          )}
          {canRerun && (
            <Button
              size="sm"
              variant="outline"
              className="h-6"
              onClick={() => void api.messages.regenerate(message.chatId)}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {!streaming && (
        <div
          className={cn(
            'flex h-6 items-center gap-0.5 transition-opacity',
            // Older replies show their actions in the gap below on hover, taking no space.
            isLast ? 'mt-1' : 'absolute inset-x-0 top-full opacity-0 group-hover:opacity-100',
          )}
        >
          {text && <CopyButton text={text} />}
          {isLast &&
            message.status !== 'error' && ( // a failed reply has Retry instead
              <>
                {canRerun && message.finishReason === 'length' && (
                  <button
                    type="button"
                    title="Ask the model to carry on from where it stopped"
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => void api.messages.continueReply(message.chatId)}
                  >
                    <ChevronsRightIcon className="size-3.5" /> Continue
                  </button>
                )}
                {canRerun && (
                  <button
                    type="button"
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => void api.messages.regenerate(message.chatId)}
                  >
                    <RotateCcwIcon className="size-3.5" /> Regenerate
                  </button>
                )}
                {text && (
                  <button
                    type="button"
                    title="Paste into the app you came from (⌘↩)"
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => void api.window.pasteBack(text)}
                  >
                    <ClipboardPasteIcon className="size-3.5" /> Paste back
                  </button>
                )}
              </>
            )}
          <span className="ml-auto text-[11px] text-muted-foreground">
            {notes.map((note, i) => (
              <span key={note.text} title={note.hint} className={cn(note.warn && 'text-amber-600 dark:text-amber-400')}>
                {i > 0 && ' · '}
                {note.text}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * Where a summary stands in for the messages above it: the model is sent the summary instead of
 * them. Shows "Summarising…" while one is being written. See docs/concepts/compaction.md.
 */
function SummaryDivider({ message }: { message?: Message }) {
  const [open, setOpen] = useState(false)
  const models = useStore((s) => s.providers).flatMap((p) => p.models)
  const label = (
    <span className="flex items-center gap-1.5">
      {message ? (
        <>
          Summarised
          <ChevronDownIcon className={cn('size-3 transition-transform', open && 'rotate-180')} />
        </>
      ) : (
        <>
          <LoaderCircleIcon className="size-3 animate-spin" />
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
            className="rounded-full px-2 py-0.5 hover:bg-muted hover:text-foreground"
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
        <div className="mt-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-foreground">
          <Markdown text={messageText(message)} />
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            {message.model && <span>Written by {modelName(models, message.model)}</span>}
            <CopyButton text={messageText(message)} />
          </div>
        </div>
      )}
    </div>
  )
}

export function MessageList({ messages }: { messages: Message[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  /** Whether you're at the bottom, so new text should keep it in view. */
  const [atBottom, setAtBottom] = useState(true)
  // From the chat's status rather than the last message, which isn't a streaming reply yet while
  // older messages are being summarised.
  const status = useChatStatus(messages[0]?.chatId)
  const busy = useBusy(messages[0]?.chatId)
  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user')
  const compacting = status?.type === 'compacting'
  // Messages above the latest summary are only on screen; the model gets the summary instead.
  const summaryIndex = latestSummary(messages)

  // Changes when you send something or open another chat. Either way, go to the bottom.
  const anchor = `${messages[0]?.chatId}:${messages[lastUserIndex]?.id}`
  const [seenAnchor, setSeenAnchor] = useState(anchor)
  if (anchor !== seenAnchor) {
    setSeenAnchor(anchor)
    setAtBottom(true)
  }

  // Follow new text while you're at the bottom; stay put if you've scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && atBottom) el.scrollTop = el.scrollHeight
  })

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        className="h-full overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget
          setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
        }}
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-4 pb-6">
          {messages.map((m, i) => (
            <Fragment key={m.id}>
              {/* A new summary lands just above your latest message. */}
              {compacting && i === lastUserIndex && <SummaryDivider />}
              {m.role === 'summary' ? (
                m.status === 'complete' && <SummaryDivider message={m} />
              ) : (
                <div className={cn(i < summaryIndex && 'opacity-60')}>
                  {m.role === 'user' ? (
                    <UserMessage message={m} editable={i === lastUserIndex} busy={busy} />
                  ) : (
                    <AssistantMessage message={m} isLast={i === messages.length - 1} busy={busy} />
                  )}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>
      {/* Messages fade out above the composer instead of stopping at a hard edge. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-background" />
      {!atBottom && (
        <button
          type="button"
          aria-label="Jump to the latest message"
          title="Jump to the latest message"
          onClick={() => setAtBottom(true)}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border bg-card p-1.5 text-muted-foreground shadow-sm hover:text-foreground"
        >
          <ArrowDownIcon className="size-4" />
        </button>
      )}
    </div>
  )
}
