import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from 'lucide-react'
import { currentMessages } from '@shared/command-context'
import { findMatches, messagePieces, type TextPiece } from '@shared/find'
import type { Message } from '@shared/types'
import { Button } from '@/components/ui/button'
import { findInputRef, useStore } from '@/lib/store'

/** Elements that end a run of text, so a match can't join the end of one to the start of the next. */
const BLOCKS = 'p, li, pre, td, th, h1, h2, h3, h4, h5, h6, blockquote, [data-find]'
/** Text in a message that isn't the chat's: button labels like "Copy", a code block's language. */
// KaTeX's maths reads as scattered letters, so it isn't searched (shared/find.ts leaves it out too).
const SKIP = 'button, [aria-hidden="true"], [data-no-find], .katex, .katex-error'

/**
 * Every match for `query` on the page within `scope`, as DOM ranges, in order. Only the text
 * marked `data-find` (your messages, and replies' Markdown) is searched, the same text
 * `messagePieces` reads, so the page and the count agree.
 */
function findRanges(scope: Element, query: string): Range[] {
  const nodes: Text[] = []
  const pieces: TextPiece[] = []
  const blocks = new Map<Element, number>()
  for (const root of scope.querySelectorAll('[data-find]')) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (node.parentElement?.closest(SKIP)) continue
      const block = node.parentElement?.closest(BLOCKS) ?? root
      if (!blocks.has(block)) blocks.set(block, blocks.size)
      nodes.push(node)
      pieces.push({ text: node.data, block: blocks.get(block)! })
    }
  }
  return findMatches(pieces, query).map(({ start, end }) => {
    const range = new Range()
    range.setStart(nodes[start[0]]!, start[1])
    range.setEnd(nodes[end[0]]!, end[1])
    return range
  })
}

const listRoot = (): Element | null => document.querySelector('[data-message-list]')
const messageElement = (id: string): Element | null =>
  document.querySelector(`[data-message-list] [data-message-id="${CSS.escape(id)}"]`)

/** A match: the message it's in, and which of that message's matches it is. */
interface Hit {
  messageId: string
  nth: number
}

/** How many times `query` is in each message, kept per message so a streaming reply only recounts itself. */
const counts = new WeakMap<Message, { query: string; count: number }>()
function countIn(message: Message, query: string): number {
  const cached = counts.get(message)
  if (cached?.query === query) return cached.count
  const count = findMatches(messagePieces(message), query).length
  counts.set(message, { query, count })
  return count
}

/** Every match in the chat, in order, whether its message is on the page or not. */
const findHits = (messages: Message[], query: string): Hit[] =>
  query
    ? messages.flatMap((m) => Array.from({ length: countIn(m, query) }, (_, nth) => ({ messageId: m.id, nth })))
    : []

/**
 * ⌘F: finds text in the open chat and marks it with the CSS Custom Highlight API, which colours
 * ranges of the page without changing it. Enter (or ⌘G) goes to the next match, ⇧ the previous.
 * Only the messages near the screen are on the page, so the matches are counted in the messages'
 * text (`messagePieces`); going to one keeps its message on the page (`foundMessageId`), then
 * scrolls to it.
 */
export function FindBar() {
  const closeFind = useStore((s) => s.closeFind)
  const setFoundMessage = useStore((s) => s.setFoundMessage)
  const messages = useStore(currentMessages)
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  /** Counts changes to the page, so the highlights follow messages scrolling on and off it. */
  const [page, setPage] = useState(0)
  /** Scroll to the current match once its message is on the page. */
  const reveal = useRef(false)
  const hits = useMemo(() => findHits(messages, query), [messages, query])
  const count = hits.length
  const at = count ? Math.min(current, count - 1) : 0
  const hit = hits[at]

  // Look again whenever the page changes (a reply streaming in, messages scrolling into view), at
  // most once a frame. It doesn't scroll, so you stay on the match you're reading.
  useEffect(() => {
    const root = listRoot()
    if (!root || !query) return
    let frame = 0
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPage((n) => n + 1))
    })
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [query])

  useEffect(() => setFoundMessage(hit?.messageId ?? null), [hit?.messageId, setFoundMessage])

  useEffect(() => {
    const root = listRoot()
    const element = hit && messageElement(hit.messageId)
    const ranges = element ? findRanges(element, query) : []
    const range = hit && (ranges[hit.nth] ?? ranges.at(-1))
    CSS.highlights.set('find', new Highlight(...(root && query ? findRanges(root, query) : [])))
    CSS.highlights.set('find-current', new Highlight(...(range ? [range] : [])))
    if (range && reveal.current) {
      reveal.current = false
      range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    }
  }, [hit, query, page])
  useEffect(
    () => () => {
      CSS.highlights.delete('find')
      CSS.highlights.delete('find-current')
    },
    [],
  )

  const goTo = (index: number): void => {
    setCurrent(index)
    reveal.current = true
  }
  const step = (by: 1 | -1): void => {
    if (count) goTo((at + by + count) % count)
  }

  return (
    <div className="flex items-center gap-1.5 border-b px-3 py-1.5">
      <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={findInputRef}
        autoFocus
        value={query}
        placeholder="Find in chat"
        aria-label="Find in chat"
        onChange={(e) => {
          setQuery(e.target.value)
          goTo(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // Or Esc would also hide the window.
            e.stopPropagation()
            closeFind()
          } else if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || (e.code === 'KeyG' && e.metaKey)) {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
      />
      {query && (
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
          {count ? `${at + 1} of ${count}` : 'No matches'}
        </span>
      )}
      <Button
        variant="quiet"
        size="icon-action"
        aria-label="Previous match"
        title="Previous match (⇧↩)"
        disabled={!count}
        onClick={() => step(-1)}
      >
        <ChevronUpIcon className="size-3.5" />
      </Button>
      <Button
        variant="quiet"
        size="icon-action"
        aria-label="Next match"
        title="Next match (↩)"
        disabled={!count}
        onClick={() => step(1)}
      >
        <ChevronDownIcon className="size-3.5" />
      </Button>
      <Button variant="quiet" size="icon-action" aria-label="Close" title="Close (⎋)" onClick={closeFind}>
        <XIcon className="size-3.5" />
      </Button>
    </div>
  )
}
