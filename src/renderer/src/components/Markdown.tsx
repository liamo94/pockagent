import { memo, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Pulls plain text back out of highlighted code, for the copy button. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node.props as { children?: ReactNode }).children)
  }
  return ''
}

/** `iconOnly` drops the label, for tight spots; the label becomes the tooltip. */
export function CopyButton({ text, label = 'Copy', iconOnly }: { text: string; label?: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      className={cn(
        'flex items-center gap-1 rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground',
        iconOnly ? 'p-1' : 'px-1.5 py-0.5',
      )}
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      {!iconOnly && (copied ? 'Copied' : label)}
    </button>
  )
}

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const code = children as { props?: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w-]+)/.exec(code?.props?.className ?? '')?.[1]
  return (
    <div className="overflow-hidden rounded-lg border bg-code-bg">
      <div className="flex items-center justify-between border-b px-3 py-1">
        <span className="text-xs text-muted-foreground">{language ?? 'code'}</span>
        <CopyButton text={textOf(code?.props?.children).replace(/\n$/, '')} />
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">{children}</pre>
    </div>
  )
}

/**
 * Reply text: GitHub-flavoured Markdown with highlighted code. Links open in your browser.
 * Guessing a code block's language means trying every grammar, too slow to redo on each streamed
 * token, so it waits until `streaming` ends. Blocks that name their language highlight as they stream.
 */
export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="markdown selectable">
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
    </div>
  )
})
