import { useEffect, useState } from 'react'
import { TriangleAlertIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { canCompact } from '@shared/compaction'
import type { ContextSize } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/**
 * A bar above the composer when the chat is nearly too long for its model (from 80%), or already
 * is. Measured again whenever messages are added, a reply finishes or the model changes. See
 * docs/concepts/tokens-and-cost.md and docs/concepts/compaction.md.
 */
export function ContextWarning() {
  const chat = useCurrentChat()
  const messages = useCurrentMessages()
  const models = useStore((s) => s.providers).flatMap((p) => p.models)
  const dismissed = useStore((s) => (chat ? s.dismissedWarnings[chat.id] : undefined))
  const busy = useStore((s) => (chat ? s.statuses[chat.id] === 'streaming' : false))
  const [measured, setMeasured] = useState<{ chatId: string; size: ContextSize | null } | null>(null)

  const chatId = chat?.id
  const last = messages.at(-1)
  const settled = last?.status !== 'streaming'
  const model = chat ? `${chat.model.providerId}/${chat.model.modelId}` : null
  // Not only once a reply has settled: a summary can land while one is starting.
  useEffect(() => {
    if (!chatId) return
    let current = true
    void api.messages.contextSize(chatId).then((size) => {
      if (current) setMeasured({ chatId, size })
    })
    return () => {
      current = false
    }
  }, [chatId, settled, messages.length, last?.id, model])

  // Until the new chat's size arrives, show nothing rather than the last chat's.
  const size = measured && measured.chatId === chatId ? measured.size : null
  if (!chat || !size || size.level === 'ok' || dismissed === size.level) return null
  // A reply that failed for being too long already says this, with the same buttons.
  if (last?.status === 'error' && last.errorAction?.type === 'new-chat') return null
  const name = modelName(models, chat.model)
  const over = size.level === 'over'
  const state = useStore.getState()
  const compactable = canCompact(messages)
  const compact = (): void => {
    api.messages.compact(chat.id).catch((error: Error) => toast.error(error.message))
  }

  return (
    <div
      className={cn(
        // The buttons wrap under the text in the small window rather than squeezing it.
        'mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-1.5 text-xs',
        over
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400',
      )}
    >
      <TriangleAlertIcon className="size-3.5 shrink-0" />
      <span
        className="min-w-48 flex-1"
        title={`About ${size.tokens.toLocaleString()} of the ${size.limit.toLocaleString()} tokens ${name} can read (an estimate)`}
      >
        {over
          ? compactable
            ? `This chat is too long for ${name}. Its older messages will be summarised when you send.`
            : `This chat is too long for ${name} to read. Start a new chat, or switch to a model that reads more.`
          : `This chat is ${Math.round((size.tokens / size.limit) * 100)}% full for ${name}. ${compactable ? 'Older messages will be summarised soon.' : 'Soon it won’t fit.'}`}
      </span>
      <div className="ml-auto flex items-center gap-2">
        {compactable && (
          <Button size="sm" variant="outline" className="h-6" disabled={busy} onClick={compact}>
            Compact
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-6" onClick={() => void state.openChat(null)}>
          New chat
        </Button>
        {over && (
          <Button size="sm" variant="outline" className="h-6" onClick={() => state.openPalette('model')}>
            Switch model
          </Button>
        )}
        <button
          type="button"
          aria-label="Dismiss"
          className="rounded-full p-1 hover:bg-muted"
          onClick={() =>
            useStore.setState((s) => ({ dismissedWarnings: { ...s.dismissedWarnings, [chat.id]: size.level } }))
          }
        >
          <XIcon className="size-3" />
        </button>
      </div>
    </div>
  )
}
