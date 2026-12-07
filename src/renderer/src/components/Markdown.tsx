import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CheckIcon, ClipboardPasteIcon, CopyIcon, WrapTextIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { pasteBack } from '@/lib/commands'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { rehypeCodeLines } from '@shared/code-lines'
import { crossesBlocks, MarkdownBlocks } from '@shared/markdown-blocks'

/** This block is still streaming in, so its code may not be finished. */
const Streaming = createContext(false)

/** Pulls plain text back out of highlighted code, for the copy and paste buttons. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node.props as { children?: ReactNode }).children)
  }
  return ''
}

/** `iconOnly` drops the label, for tight spots; the label becomes the tooltip. */
/** Copies `text`; a function is only called on click, for text that's costly to make. */
export function CopyButton({
  text,
  label = 'Copy',
  iconOnly,
}: {
  text: string | (() => string)
  label?: string
  iconOnly?: boolean
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="quiet"
      size={iconOnly ? 'icon-action' : 'action'}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      onClick={() => {
        void navigator.clipboard.writeText(typeof text === 'function' ? text() : text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      {!iconOnly && (copied ? 'Copied' : label)}
    </Button>
  )
}

/** Whether a line of the code in `pre` is too long for it: wider than the block, or wrapped. */
function useTooLong(pre: RefObject<HTMLPreElement | null>, wrap: boolean, text: string): boolean {
  const [tooLong, setTooLong] = useState(false)
  useLayoutEffect(() => {
    const element = pre.current!
    const measure = (): void => {
      if (!wrap) return setTooLong(element.scrollWidth > element.clientWidth)
      // Wrapped, the code is taller than one line per line.
      const style = getComputedStyle(element)
      const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      const lines = element.querySelectorAll('.code-line').length
      setTooLong(height > (lines + 0.5) * parseFloat(style.lineHeight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [pre, wrap, text])
  return tooLong
}

/** The code block whose Wrap button was pressed, and where it was, to keep it there as code reflows. */
let anchor: { block: HTMLElement; top: number } | null = null

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}

/**
 * Scrolls so `block` is back at `top` on screen, now and for the next few frames: the list can
 * still move it after this render, as MessageList's virtualiser measures the messages above it.
 */
function holdInPlace(block: HTMLElement, top: number): void {
  const scroller = scrollParent(block)
  let frames = 0
  const correct = (): void => {
    const moved = block.getBoundingClientRect().top - top
    if (moved) scroller?.scrollBy(0, moved)
    if (++frames < 10) requestAnimationFrame(correct)
  }
  correct()
}

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const streaming = useContext(Streaming)
  const wrap = useStore((s) => s.settings?.wrapCode ?? false)
  const block = useRef<HTMLDivElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const code = children as { props?: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w-]+)/.exec(code?.props?.className ?? '')?.[1]
  const text = textOf(code?.props?.children).replace(/\n$/, '')
  const tooLong = useTooLong(pre, wrap, text)

  // Wrapping reflows every code block above this one too: keep the one you pressed Wrap on where it was.
  useLayoutEffect(() => {
    if (anchor?.block !== block.current) return
    holdInPlace(anchor.block, anchor.top)
    anchor = null
  }, [wrap])

  return (
    <div ref={block} className="overflow-hidden rounded-lg border bg-code-bg">
      <div data-no-find className="flex items-center justify-between border-b px-3 py-1">
        <span className="text-xs text-muted-foreground">{language ?? 'code'}</span>
        <span className="flex items-center gap-0.5">
          {tooLong && (
            <Button
              title={wrap ? 'Scroll long lines sideways, in every code block' : 'Wrap long lines, in every code block'}
              aria-label="Wrap long lines"
              aria-pressed={wrap}
              variant="quiet"
              size="icon-action"
              className={cn(wrap && 'bg-muted text-foreground')}
              onClick={() => {
                anchor = { block: block.current!, top: block.current!.getBoundingClientRect().top }
                void api.settings.update({ wrapCode: !wrap })
              }}
            >
              <WrapTextIcon className="size-3.5" />
            </Button>
          )}
          <CopyButton text={text} />
          {!streaming && (
            <Button
              title="Paste this code into the app you came from"
              variant="quiet"
              size="action"
              onClick={() => pasteBack(text)}
            >
              <ClipboardPasteIcon className="size-3.5" /> Paste
            </Button>
          )}
        </span>
      </div>
      <pre
        ref={pre}
        className={cn('overflow-x-auto px-3 py-2.5 font-mono text-[12.5px] leading-relaxed', wrap && 'code-wrap')}
      >
        {children}
      </pre>
    </div>
  )
}

const remarkPlugins = [remarkGfm]
// Guessing a code block's language means trying every grammar, too slow to redo on each streamed
// token, so a block still streaming only highlights code that names its language.
const highlightStreaming: Options['rehypePlugins'] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
  rehypeCodeLines,
]
const highlightDone: Options['rehypePlugins'] = [
  [rehypeHighlight, { detect: true, ignoreMissing: true }],
  rehypeCodeLines,
]
const components: Components = {
  pre: CodeBlock,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
}

/** One top-level block, or a whole reply that can't be split. Renders again only when its text changes. */
const Block = memo(function Block({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <Streaming value={streaming}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={streaming ? highlightStreaming : highlightDone}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </Streaming>
  )
})

/**
 * Reply text: GitHub-flavoured Markdown with highlighted code. Links open in your browser.
 * It's rendered block by block (shared/markdown-blocks.ts), so as a reply streams in, finished
 * blocks stay as they are and only the last one is parsed again. A finished code block gets its
 * language guessed and its Paste button straight away; the last one waits until `streaming` ends.
 */
export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const [blocks] = useState(() => new MarkdownBlocks())
  if (crossesBlocks(text)) {
    return (
      <div data-find className="markdown selectable">
        <Block text={text} streaming={streaming} />
      </div>
    )
  }
  const { done, last } = blocks.split(text)
  return (
    <div data-find className="markdown selectable">
      {done.map((block, i) => (
        <Block key={i} text={block} streaming={false} />
      ))}
      <Block key={done.length} text={last} streaming={streaming} />
    </div>
  )
})
