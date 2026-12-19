import { useEffect, useState } from 'react'
import { HourglassIcon, XIcon } from 'lucide-react'
import { cachesLikeAnthropic, cacheWarmth, COLD_NOTE_FROM, nextMessageCost } from '@shared/cache-warmth'
import { canCompact, latestSummary } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import { sameModel } from '@shared/model-ref'
import { formatTokens } from '@shared/format'
import { formatCost } from '@shared/usage-display'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useBusy, useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { useContextWarning } from './ContextWarning'

/**
 * Coming back to a long chat (6.20): when a big chat's prompt cache has gone cold, a note above the
 * composer says what the next message will cost, where you left off, and offers Compact or Move to
 * a new chat. Claude (on a key or OpenRouter) and OpenAI only: the caches we follow. It waits while the
 * chat's nearly-full warning shows, which offers Compact too, so the two never stack, and leaves a
 * chat too long to send to that warning. See docs/concepts/prompt-caching.md.
 */
export function ColdCacheNote() {
  const chat = useCurrentChat()
  const messages = useCurrentMessages()
  const ttl = useStore((s) => s.settings?.cacheTtl ?? '1h')
  const models = useStore((s) => s.models)
  const size = useStore((s) => (s.contextSize && s.contextSize.chatId === chat?.id ? s.contextSize.size : null))
  const busy = useBusy(chat?.id)
  const warned = useContextWarning() !== null
  const [now, setNow] = useState(Date.now)
  const [dismissed, setDismissed] = useState<Record<string, number>>({})
  const [recap, setRecap] = useState<{ chatId: string; text: string | null } | null>(null)

  const warmth = chat ? cacheWarmth(chat, messages, ttl, now) : null
  // Look again when a warm cache runs out, so the note appears while the chat is open.
  const until = warmth?.warm ? warmth.until : null
  useEffect(() => {
    if (until === null) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()) + 1000)
    return () => clearTimeout(timer)
  }, [until])

  // Only after a pause: a chat that has never had a reply on this model isn't coming back to anything.
  if (!chat || !warmth || warmth.warm || warmth.since === null || busy || warned) return null
  if (!size || size.tokens < COLD_NOTE_FROM || dismissed[chat.id] === warmth.since) return null
  // Too long to send as it is: the next message compacts first, or doesn't go, so its cost isn't this.
  if (size.level === 'over') return null

  const price = models.find((m) => sameModel(m, chat.model))?.price
  const cost = nextMessageCost(chat.model, size.tokens, price, ttl)
  const writes = cachesLikeAnthropic(chat.model)
  const tokens = `about ${formatTokens(size.tokens)} tokens`
  const summary = messages[latestSummary(messages)]
  const leftOff = summary ? messageText(summary) : recap?.chatId === chat.id ? recap.text : null
  const writing = recap?.chatId === chat.id && recap.text === null
  const askRecap = (): void => {
    setRecap({ chatId: chat.id, text: null })
    reportErrors(
      api.messages.recap(chat.id).then(
        (text) => setRecap({ chatId: chat.id, text }),
        (error: unknown) => {
          setRecap(null)
          throw error
        },
      ),
    )
  }

  return (
    <div className="mx-auto mb-2 flex max-w-reading flex-col gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-1.5 text-xs text-sky-800 dark:text-sky-300">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <HourglassIcon className="size-3.5 shrink-0" />
        <span className="min-w-48 flex-1">
          Welcome back. The cache has expired, so your next message {writes ? 'writes' : 'reads'} {tokens}{' '}
          {writes ? 'to it again' : 'at full price again'}
          {cost ? `: about ${formatCost(cost.cold)}, where it’d be ${formatCost(cost.warm)} while cached.` : '.'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {!summary && !leftOff && (
            <Button
              size="xs"
              variant="outline"
              disabled={writing}
              title="A small model reads the chat to write it, which costs a little too"
              onClick={askRecap}
            >
              {writing ? 'Writing…' : 'Where I left off'}
            </Button>
          )}
          {canCompact(messages) && (
            <Button size="xs" variant="outline" onClick={() => runCommand('compact-chat')}>
              Compact
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => runCommand('move-to-new-chat')}>
            Move to a new chat
          </Button>
          <button
            type="button"
            aria-label="Dismiss"
            title="Dismiss"
            className="rounded-full p-1 hover:bg-sky-500/10"
            onClick={() => setDismissed({ ...dismissed, [chat.id]: warmth.since! })}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      </div>
      {leftOff &&
        (summary ? (
          <details>
            <summary className="cursor-pointer">Where you left off</summary>
            <p className="mt-1 whitespace-pre-wrap text-foreground/80">{leftOff}</p>
          </details>
        ) : (
          <p className="whitespace-pre-wrap text-foreground/80">{leftOff}</p>
        ))}
    </div>
  )
}
