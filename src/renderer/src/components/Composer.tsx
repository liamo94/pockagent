import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { ArrowUpIcon, ClipboardIcon, FileTextIcon, PaperclipIcon, PlusIcon, SquareIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { composerCount, estimateDraft } from '@shared/token-estimate'
import type { AttachmentInput } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { fileToAttachment, shrinkImage } from '@/lib/attachments'
import { runCommand, useShortcutHint } from '@/lib/commands'
import { modelName } from '@/lib/format'
import { composerRef, useCurrentChat, useDraft, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ContextWarning } from './ContextWarning'
import { ModelPicker, ProviderPicker } from './ModelPicker'

let nextKey = 0

export function Composer({ busy, chatId }: { busy: boolean; chatId: string | null }) {
  const { text, attachments: pending } = useDraft(chatId)
  const updateDraft = useStore((s) => s.updateDraft)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const clipboardOffer = useStore((s) => s.clipboardOffer)
  const dismissClipboardOffer = useStore((s) => s.dismissClipboardOffer)
  const focusComposer = useStore((s) => s.focusComposer)
  const send = useStore((s) => s.send)
  const stopHint = useShortcutHint('stop-reply')

  // Each chat has its own draft. Anything that waits (reading a file, sending) passes on the chat
  // it started in, so switching chats meanwhile can't put it in the wrong one.
  const setText = (value: string): void => updateDraft(chatId, (draft) => ({ ...draft, text: value }))

  const add = (attachment: AttachmentInput, to = chatId): void => {
    const url =
      attachment.kind === 'image'
        ? URL.createObjectURL(new Blob([attachment.data as BlobPart], { type: attachment.mediaType }))
        : undefined
    const item = { key: nextKey++, input: attachment, url }
    updateDraft(to, (draft) => ({ ...draft, attachments: [...draft.attachments, item] }))
  }

  const remove = (key: number): void =>
    updateDraft(chatId, (draft) => {
      const item = draft.attachments.find((p) => p.key === key)
      if (item?.url) URL.revokeObjectURL(item.url)
      return { ...draft, attachments: draft.attachments.filter((p) => p.key !== key) }
    })

  const addFiles = async (files: Iterable<File>): Promise<void> => {
    const to = chatId
    for (const file of files) {
      try {
        add(await fileToAttachment(file), to)
      } catch (error) {
        toast.error((error as Error).message)
      }
    }
  }

  const takeClipboard = async (): Promise<void> => {
    const to = chatId
    const attachment = await api.clipboard.take()
    dismissClipboardOffer()
    if (attachment) add(await shrinkImage(attachment).catch(() => attachment), to)
    focusComposer()
  }

  const submit = (): void => {
    if (busy || (!text.trim() && pending.length === 0)) return
    const attachments = pending.map((p) => p.input)
    pending.forEach((p) => p.url && URL.revokeObjectURL(p.url))
    updateDraft(chatId, () => ({ text: '', attachments: [] }))
    dismissClipboardOffer()
    send(text.trim(), attachments).catch((error: Error) => {
      toast.error(error.message)
      // Put back what you wrote so nothing is lost (unless you've started typing again). A new
      // chat may have been created before the send failed; then that's where it goes back.
      const to = chatId ?? useStore.getState().currentChatId
      updateDraft(to, (draft) => ({ ...draft, text: draft.text || text }))
      attachments.forEach((attachment) => add(attachment, to))
    })
  }

  const onPaste = (e: ClipboardEvent): void => {
    const files = [...e.clipboardData.files]
    if (files.length > 0) {
      e.preventDefault()
      void addFiles(files)
    }
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    void addFiles(e.dataTransfer.files)
  }

  return (
    <div
      className="relative px-3 pb-3"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <ContextWarning />
      {clipboardOffer && (
        <div className="mx-auto mb-2 flex max-w-3xl items-center gap-1.5">
          <button
            type="button"
            onClick={() => void takeClipboard()}
            className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:border-teal"
          >
            <ClipboardIcon className="size-3.5 shrink-0 text-teal" />
            <span className="truncate text-muted-foreground">
              {clipboardOffer.kind === 'image' ? `Clipboard image ${clipboardOffer.preview}` : clipboardOffer.preview}
            </span>
            <PlusIcon className="size-3.5 shrink-0" />
          </button>
          <button
            type="button"
            aria-label="Dismiss clipboard"
            className="rounded-full p-1 text-muted-foreground hover:bg-muted"
            onClick={() => {
              api.clipboard.dismiss()
              dismissClipboardOffer()
            }}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      )}

      <div
        className={cn(
          'mx-auto max-w-3xl rounded-2xl border bg-card shadow-sm transition-colors focus-within:border-teal/60',
          dragging && 'border-teal bg-accent',
        )}
      >
        {pending.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
            {pending.map((p) => (
              <div key={p.key} className="group relative">
                {p.url ? (
                  <img src={p.url} alt={p.input.name} className="size-14 rounded-lg border object-cover" />
                ) : (
                  <div className="flex h-14 max-w-40 items-center gap-1.5 rounded-lg border bg-muted px-2 text-xs">
                    <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{p.input.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  aria-label={`Remove ${p.input.name}`}
                  onClick={() => remove(p.key)}
                  className="absolute -top-1.5 -right-1.5 hidden rounded-full border bg-popover p-0.5 group-hover:block"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={composerRef}
          autoFocus
          rows={1}
          value={text}
          placeholder={dragging ? 'Drop to attach' : 'Ask anything…'}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          // Grows with the text (field-sizing), up to max-h.
          className="block field-sizing-content max-h-[200px] w-full resize-none bg-transparent px-3.5 pt-3 pb-1 outline-none placeholder:text-muted-foreground"
        />

        <div className="flex items-center justify-between px-2 pb-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            aria-label="Attach files"
            onClick={() => fileInput.current?.click()}
          >
            <PaperclipIcon className="size-4" />
          </Button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void addFiles(e.target.files ?? [])
              e.target.value = ''
            }}
          />
          <div className="flex min-w-0 flex-1 items-center">
            <ProviderPicker />
            <span className="text-xs text-muted-foreground/50">/</span>
            <ModelPicker />
          </div>
          <TokenCounter chatId={chatId} />
          {busy ? (
            <Button
              size="icon"
              variant="secondary"
              className="size-7 rounded-full"
              aria-label={`Stop${stopHint}`}
              onClick={() => runCommand('stop-reply')}
            >
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button
              size="icon"
              className="size-7 rounded-full"
              aria-label="Send"
              disabled={!text.trim() && pending.length === 0}
              onClick={submit}
            >
              <ArrowUpIcon className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * How many tokens the next request will be: the chat as main last measured it, plus what you're
 * typing, against what the model can read. An estimate, counted as you type; nothing is sent.
 */
function TokenCounter({ chatId }: { chatId: string | null }) {
  const { text, attachments } = useDraft(chatId)
  const chat = useCurrentChat()
  const models = useStore((s) => s.providers).flatMap((p) => p.models)
  const size = useStore((s) => (s.contextSize && s.contextSize.chatId === chatId ? s.contextSize.size : null))
  const count = composerCount({
    chat: size,
    draft: estimateDraft(
      text,
      attachments.map((a) => a.input),
    ),
    modelName: modelName(models, chat?.model),
  })
  if (!count) return null
  return (
    <span
      title={count.title}
      className={cn(
        'mr-2 shrink-0 text-[11px] text-muted-foreground tabular-nums',
        count.level === 'near' && 'text-amber-700 dark:text-amber-400',
        count.level === 'over' && 'text-destructive',
      )}
    >
      {count.label}
    </span>
  )
}
