import { createContext, memo, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CheckIcon, ClipboardPasteIcon, CopyIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { pasteBack } from '@/lib/commands'

/** The text is still streaming in, so its last code block may not be finished. */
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

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const streaming = useContext(Streaming)
  const code = children as { props?: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w-]+)/.exec(code?.props?.className ?? '')?.[1]
  const text = textOf(code?.props?.children).replace(/\n$/, '')
  return (
    <div className="overflow-hidden rounded-lg border bg-code-bg">
      <div className="flex items-center justify-between border-b px-3 py-1">
        <span className="text-xs text-muted-foreground">{language ?? 'code'}</span>
        <span className="flex items-center gap-0.5">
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
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">{children}</pre>
    </div>
  )
}

/**
 * Reply text: GitHub-flavoured Markdown with highlighted code. Links open in your browser.
 * Guessing a code block's language means trying every grammar, too slow to redo on each streamed
 * token, so it waits until `streaming` ends. Blocks that name their language highlight as they stream.
 * Code blocks can be copied, and pasted back once the text has finished.
 */
export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="markdown selectable">
      <Streaming value={streaming}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[[rehypeHighlight, { detect: !streaming, ignoreMissing: true }]]}
          components={{
            pre: CodeBlock,
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ),
          }}
        >
          {text}
        </ReactMarkdown>
      </Streaming>
    </div>
  )
})
