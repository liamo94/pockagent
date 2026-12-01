import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ClipboardPasteIcon, FileTextIcon, PencilIcon, RotateCcwIcon, TriangleAlertIcon } from 'lucide-react'
import { messageText } from '@shared/message-parts'
import type { AttachmentMeta, FinishReason, Message } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { formatBytes } from '@/lib/attachments'
import { modelName } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { CopyButton } from './Markdown'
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

function UserMessage({ message, editable, busy }: { message: Message; editable: boolean; busy: boolean }) {
  const text = messageText(message)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(text)

  const save = (): void => {
    setEditing(false)
    if (draft.trim() && draft !== text) void api.messages.editLast(message.chatId, draft)
  }

  return (
    <div className="group flex flex-col items-end">
      <Attachments items={message.attachments} />
      {editing ? (
        <div className="w-full max-w-[85%]">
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
          <div className="selectable max-w-[85%] rounded-2xl rounded-br-md bg-user-bubble px-3.5 py-2 whitespace-pre-wrap">
            {text}
          </div>
        )
      )}
      {!editing && (
        <div className="mt-0.5 flex h-6 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <CopyButton text={text} />
          {editable && !busy && (
            <button
              type="button"
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                setDraft(text)
                setEditing(true)
              }}
            >
              <PencilIcon className="size-3.5" /> Edit
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Replies that ended early, rather than because the model was done. */
const ENDINGS: Partial<Record<FinishReason, { label: string; hint: string }>> = {
  length: {
    label: 'Cut off',
    hint: 'The reply hit the model’s output limit. Ask it to continue, or regenerate.',
  },
  'content-filter': { label: 'Blocked', hint: 'The provider’s content filter stopped this reply.' },
}

function AssistantMessage({ message, isLast }: { message: Message; isLast: boolean }) {
  const providers = useStore((s) => s.providers)
  const streaming = message.status === 'streaming'
  const models = providers.flatMap((p) => p.models)
  const text = messageText(message)
  const ending = message.finishReason ? ENDINGS[message.finishReason] : undefined

  return (
    <div className="group">
      {message.parts.length > 0 ? (
        <MessageParts parts={message.parts} streaming={streaming} />
      ) : (
        streaming && <TypingDots />
      )}
      {message.status === 'error' && (
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1 selectable">{message.error}</div>
          {isLast && (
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
            'mt-1 flex h-6 items-center gap-0.5 transition-opacity',
            isLast ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          {text && <CopyButton text={text} />}
          {isLast && (
            <>
              <button
                type="button"
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => void api.messages.regenerate(message.chatId)}
              >
                <RotateCcwIcon className="size-3.5" /> Regenerate
              </button>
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
            {message.status === 'stopped' && 'Stopped · '}
            {ending && (
              <span title={ending.hint} className="text-amber-600 dark:text-amber-400">
                {ending.label} ·{' '}
              </span>
            )}
            {modelName(models, message.model)}
          </span>
        </div>
      )}
    </div>
  )
}

export function MessageList({ messages }: { messages: Message[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const busy = messages.at(-1)?.status === 'streaming'
  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user')
  const chatId = messages[0]?.chatId

  // Follow new text while you're at the bottom; stay put if you've scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  })

  // A different chat always opens at the bottom.
  useEffect(() => {
    stickToBottom.current = true
  }, [chatId])

  return (
    <div
      ref={scroller}
      className="flex-1 overflow-y-auto"
      onScroll={(e) => {
        const el = e.currentTarget
        stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 py-4">
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <UserMessage key={m.id} message={m} editable={i === lastUserIndex} busy={busy} />
          ) : (
            <AssistantMessage key={m.id} message={m} isLast={i === messages.length - 1} />
          ),
        )}
      </div>
    </div>
  )
}
