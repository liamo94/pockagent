import { useEffect } from 'react'
import { CopyIcon, MessageSquarePlusIcon, MessagesSquareIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { reportErrors, api } from '@/lib/api'
import { copyText } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { Markdown } from './Markdown'
import { TAKES_ESC } from './ReadingAloud'

/**
 * A side question (/btw) above the composer: what you asked and the answer as it comes. Nothing in
 * it goes in the chat unless you add it. × or Esc closes it, stopping an answer that's still
 * coming; another /btw takes its place.
 */
export function AsideCard({ chatId, busy }: { chatId: string; busy: boolean }) {
  const aside = useStore((s) => s.asides[chatId])
  const closeAside = useStore((s) => s.closeAside)
  const shown = !!aside
  useEffect(() => {
    if (!shown) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || document.querySelector(TAKES_ESC)) return
      // From the composer or nothing focused. Elsewhere Esc is another's: an edit, the find bar,
      // a card waiting for your answer.
      const at = e.target instanceof Element ? e.target : null
      if (at && at !== document.body && !at.closest('[data-composer-input]')) return
      e.preventDefault()
      e.stopPropagation()
      closeAside(chatId)
    }
    // First, before the composer's own Esc and hiding the window.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [shown, chatId, closeAside])
  if (!aside) return null
  const done = aside.state === 'done'
  return (
    <div
      role="region"
      aria-label="Side question"
      className="mx-auto mb-2 flex max-h-72 max-w-reading flex-col rounded-lg border bg-card text-sm"
    >
      <div className="flex items-center gap-1.5 border-b py-1 pr-1 pl-2.5 text-xs">
        <MessagesSquareIcon className="size-3.5 shrink-0 text-brand" />
        <span className="shrink-0 font-medium">By the way</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={aside.question}>
          {aside.question}
        </span>
        {done && aside.text && (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Copy the answer"
              aria-label="Copy the answer"
              onClick={() => copyText(aside.text, 'Answer copied.')}
            >
              <CopyIcon />
            </Button>
            {/* Added, Claude Code or Codex would start its session over from the chat. */}
            {!aside.keepsSession && (
              <Button
                variant="ghost"
                size="xs"
                disabled={busy}
                title={busy ? 'Once the reply finishes' : 'Adds the question and answer to the chat'}
                onClick={() => reportErrors(api.messages.addAside(chatId, aside.id).then(() => closeAside(chatId)))}
              >
                <MessageSquarePlusIcon />
                Add to chat
              </Button>
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          title="Close (Esc)"
          aria-label="Close"
          onClick={() => closeAside(chatId)}
        >
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto px-3 py-2">
        {aside.text ? (
          <Markdown text={aside.text} streaming={aside.state === 'streaming'} />
        ) : aside.state === 'streaming' ? (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            Thinking about it…
          </span>
        ) : null}
        {aside.state === 'failed' && <p className="text-xs text-destructive">{aside.error}</p>}
        {aside.wantedTool && (
          <p className="mt-1 text-xs text-muted-foreground">
            It wanted to use a tool, which a side question can’t. Ask in the chat for that.
          </p>
        )}
      </div>
    </div>
  )
}
