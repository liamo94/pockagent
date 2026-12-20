import { TriangleAlertIcon, XIcon } from 'lucide-react'
import { canCompact } from '@shared/compaction'
import { Button } from '@/components/ui/button'
import { runCommand } from '@/lib/commands'
import { modelName } from '@/lib/format'
import { useBusy, useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { locale } from '@shared/locale'

/**
 * The open chat's size when it's nearly too long for its model (from 80%), or already is, and the
 * warning hasn't been dismissed: when the bar shows. Null otherwise.
 */
export function useContextWarning() {
  const chat = useCurrentChat()
  const messages = useCurrentMessages()
  const dismissed = useStore((s) => (chat ? s.dismissedWarnings[chat.id] : undefined))
  // Until the new chat's size arrives, show nothing rather than the last chat's.
  const size = useStore((s) => (s.contextSize && s.contextSize.chatId === chat?.id ? s.contextSize.size : null))
  const last = messages.at(-1)
  if (!chat || !size || size.level === 'ok' || dismissed === size.level) return null
  // A reply that failed for being too long already says this, with the same buttons.
  if (last?.status === 'error' && last.errorAction?.type === 'new-chat') return null
  return size
}

/**
 * A bar above the composer when the chat is nearly too long for its model (from 80%), or already
 * is. Main measures the open chat whenever it's saved and sends the size. See
 * docs/concepts/tokens-and-cost.md and docs/concepts/compaction.md.
 */
export function ContextWarning() {
  const chat = useCurrentChat()
  const messages = useCurrentMessages()
  const models = useStore((s) => s.models)
  const busy = useBusy(chat?.id)
  const size = useContextWarning()
  if (!chat || !size) return null
  const name = modelName(models, chat.model)
  const over = size.level === 'over'
  const state = useStore.getState()
  const compactable = canCompact(messages)

  return (
    <div
      className={cn(
        // The buttons wrap under the text in the small window rather than squeezing it.
        'mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-1.5 text-xs',
        over
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400',
      )}
    >
      <TriangleAlertIcon className="size-3.5 shrink-0" />
      <span
        className="min-w-48 flex-1"
        title={`About ${size.tokens.toLocaleString(locale())} of the ${size.limit.toLocaleString(locale())} tokens ${name} can read (an estimate)`}
      >
        {over
          ? compactable
            ? `This chat is too long for ${name}. Its older messages will be summarised when you send.`
            : `This chat is too long for ${name} to read. Start a new chat, or switch to a model that reads more.`
          : `This chat is ${Math.round((size.tokens / size.limit) * 100)}% full for ${name}. ${compactable ? 'Older messages will be summarised soon.' : 'Soon it won’t fit.'}`}
      </span>
      <div className="ml-auto flex items-center gap-2">
        {compactable && (
          <Button size="xs" variant="outline" disabled={busy} onClick={() => runCommand('compact-chat')}>
            Compact
          </Button>
        )}
        <Button size="xs" variant="outline" onClick={() => runCommand('new-chat')}>
          New chat
        </Button>
        {over && (
          <Button size="xs" variant="outline" onClick={() => state.openPalette('model')}>
            Switch model
          </Button>
        )}
        <button
          type="button"
          aria-label="Dismiss"
          title="Dismiss"
          className="rounded-full p-1 hover:bg-muted active:bg-pressed"
          onClick={() => state.dismissWarning(chat.id, size.level)}
        >
          <XIcon className="size-3" />
        </button>
      </div>
    </div>
  )
}
