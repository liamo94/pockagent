import {
  createContext,
  createElement,
  Fragment,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
  type Options,
  type UrlTransform,
} from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toast } from 'sonner'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
// Copying a selection with maths in it gives the maths' LaTeX, not KaTeX's pieces of text.
import 'katex/contrib/copy-tex'
import {
  CheckIcon,
  ChevronDownIcon,
  ClipboardPasteIcon,
  CopyIcon,
  GlobeIcon,
  Maximize2Icon,
  MessagesSquareIcon,
  PlayIcon,
  SparklesIcon,
  TriangleAlertIcon,
  WrapTextIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DiagramView } from './DiagramView'
import { PreviewDialog, PreviewFrame } from './Preview'
import { ReplyImage } from './ReplyImage'
import { api, reportErrors } from '@/lib/api'
import { copyText, pasteBack } from '@/lib/commands'
import { diagramBackground, diagramPng, drawDiagram, drawnAlready, useDiagramTheme } from '@/lib/mermaid'
import { previewUrl, previewUrlNow } from '@/lib/previews'
import { useFold, useStore, type StoreState } from '@/lib/store'
import { cn } from '@/lib/utils'
import { rehypeCodeLines } from '@shared/code-lines'
import { rehypeGuessLanguage } from '@/lib/code-language'
import { codeLinkPlace, parseCodeLink, type CodeLink } from '@shared/code-links'
import { currentChat, currentFolder } from '@shared/command-context'
import { EDITORS } from '@shared/editors'
import { providerKind } from '@shared/accounts'
import { HARNESSES } from '@shared/needs-harness'
import { parseDeepLink } from '@shared/deep-link'
import { skillOfHref, writtenSkill } from '@shared/skill-mentions'
import { openSkillFile } from '@/lib/skill-mentions'
import { checkLink, linkKind, rehypeCodeLinks, remarkBareDomains, type LinkCheck } from '@shared/links'
import { crossesBlocks, MarkdownBlocks } from '@shared/markdown-blocks'
import { normalizeMath, rehypeMathBlocks, remarkSettleMath } from '@shared/maths'
import {
  hasScripts,
  previewFirst,
  previewKey,
  previewKind,
  scriptsKey,
  webKey,
  type PreviewKind,
} from '@shared/html-preview'
import { diagramError, diagramKey, isMermaid, standaloneSvg } from '@shared/mermaid'
import { codeChunks, streamingCode } from '@shared/streaming-code'
import { rehypeTableColumns, tableAt, type TableCopies } from '@shared/tables'
import type { Element, ElementContent, Root } from 'hast'

/** This block is still streaming in, so its code may not be finished. */
const Streaming = createContext(false)
/** The Markdown being rendered, which react-markdown's node positions point into. */
const Source = createContext('')
/** The message the Markdown is in, so what you switch in it is kept (shared/open-folds.ts). */
const MessageId = createContext('')

/** Pulls plain text back out of rendered children: highlighted code for Copy and Paste, a link's text. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node.props as { children?: ReactNode }).children)
  }
  return ''
}

/**
 * Copies `text`; a function is only called on click, for text that's costly to make. `iconOnly`
 * drops the label, for tight spots; the label becomes the tooltip.
 */
export function CopyButton({
  text,
  label = 'Copy',
  name,
  iconOnly,
  bordered,
}: {
  text: string | (() => string)
  label?: string
  /** What VoiceOver calls it, where "Copy" alone wouldn't say what it copies (12.32). */
  name?: string
  iconOnly?: boolean
  /** Bordered, beside other bordered buttons (the inspector's Replay…, 12.21). */
  bordered?: boolean
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant={bordered ? 'outline' : 'quiet'}
      size={bordered ? 'xs' : iconOnly ? 'icon-action' : 'action'}
      aria-label={name ?? (iconOnly ? label : undefined)}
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

/**
 * Whether a line of the code in `pre` is too long for it: wider than the block, or wrapped.
 * `shown`: the code is on the page, not a diagram drawn from it; checked again when it comes back.
 */
function useTooLong(pre: RefObject<HTMLPreElement | null>, wrap: boolean, text: string, shown: boolean): boolean {
  const [tooLong, setTooLong] = useState(false)
  useLayoutEffect(() => {
    const element = pre.current
    // A diagram is showing instead of the code.
    if (!element) return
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
  }, [pre, wrap, text, shown])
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

/**
 * A code block as react-markdown gives it: `<pre>` with a highlighted `<code>` in it. A finished
 * Mermaid block is drawn (`MermaidBlock`), and HTML and SVG can be previewed (`PreviewBlock`).
 */
function CodeBlock({ children }: ComponentProps<'pre'>) {
  const streaming = useContext(Streaming)
  const code = children as { props?: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w-]+)/.exec(code?.props?.className ?? '')?.[1]
  const text = textOf(code?.props?.children).replace(/\n$/, '')
  if (isMermaid(language) && !streaming) return <MermaidBlock source={text}>{children}</MermaidBlock>
  const preview = previewKind(language, text)
  if (preview && !streaming)
    return (
      <PreviewBlock kind={preview} source={text}>
        {children}
      </PreviewBlock>
    )
  return (
    <CodeFrame language={language} text={text} streaming={streaming}>
      {children}
    </CodeFrame>
  )
}

/**
 * A code block's header (its language, Wrap, Copy and Paste) and `<pre>`, around its `<code>`.
 * A diagram puts its toggle in `controls`, its image menu in `actions`, an error in `note`, and
 * itself in `drawing`, which shows instead of the code.
 */
function CodeFrame({
  language,
  text,
  streaming,
  children,
  controls,
  actions,
  note,
  drawing,
}: {
  language?: string
  text: string
  streaming: boolean
  children: ReactNode
  controls?: ReactNode
  actions?: ReactNode
  note?: ReactNode
  drawing?: ReactNode
}) {
  const wrap = useStore((s) => s.settings?.wrapCode ?? false)
  const block = useRef<HTMLDivElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const tooLong = useTooLong(pre, wrap, text, !drawing)

  // Wrapping reflows every code block above this one too: keep the one you pressed Wrap on where it was.
  useLayoutEffect(() => {
    if (anchor?.block !== block.current) return
    holdInPlace(anchor.block, anchor.top)
    anchor = null
  }, [wrap])

  return (
    <div ref={block} className="wide overflow-hidden rounded-lg border bg-code-bg">
      <div data-no-find className="flex items-center justify-between border-b px-3 py-1">
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {language ?? 'code'}
          {controls}
        </span>
        <span className="flex items-center gap-0.5">
          {tooLong && !drawing && (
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
          {/* Named for what they act on (12.32): a reply's own Copy and Paste are just below. */}
          <CopyButton text={text} name="Copy the code" />
          {actions}
          {!streaming && (
            <Button
              title="Paste this code into the app you came from"
              aria-label="Paste the code"
              variant="quiet"
              size="action"
              onClick={() => pasteBack(text)}
            >
              <ClipboardPasteIcon className="size-3.5" /> Paste
            </Button>
          )}
        </span>
      </div>
      {note}
      {drawing ?? (
        <pre
          ref={pre}
          className={cn('overflow-x-auto px-3 py-2.5 font-mono text-xs leading-relaxed', wrap && 'code-wrap')}
        >
          {children}
        </pre>
      )}
    </div>
  )
}

/**
 * A finished ```` ```mermaid ```` block, drawn as a diagram (renderer/src/lib/mermaid.ts), with
 * Diagram and Code to switch to its source, kept per message in the store (shared/mermaid.ts).
 * Until it's drawn, and if it can't be, it shows as code; one that can't be says why. Click the
 * diagram to enlarge it. Copy and Paste give its source; the menu by Copy gives it as an image.
 */
function MermaidBlock({ source, children }: { source: string; children: ReactNode }) {
  const messageId = useContext(MessageId)
  const [showSource, setShowSource] = useFold(diagramKey(messageId, source))
  const theme = useDiagramTheme()
  const [drawn, setDrawn] = useState(() => drawnAlready(source, theme))
  const [enlarged, setEnlarged] = useState(false)
  useEffect(() => {
    let current = true
    void drawDiagram(source, theme).then((result) => current && setDrawn(result))
    return () => {
      current = false
    }
  }, [source, theme])
  const svg = drawn && 'svg' in drawn ? drawn.svg : null
  const error = drawn && 'error' in drawn ? drawn.error : null
  // Mermaid scales a diagram to fit the reply; a wide one shrank until its labels couldn't be read.
  // Never below 80% of its own size now: past that it scrolls sideways in its box (12.11).
  const drawing = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = drawing.current?.querySelector('svg')
    const width = element?.viewBox.baseVal?.width
    if (element && width) element.style.minWidth = `${Math.round(width * 0.8)}px`
  }, [svg, showSource])

  const saveAs = (name: string, mediaType: string, data: Uint8Array): void =>
    void api.attachments.saveAs({ kind: 'image', name, mediaType, data }).then(
      (saved) => saved && toast(`Saved ${saved}.`),
      (failed: Error) => toast.error(failed.message),
    )
  const png = (): Promise<Uint8Array> => diagramPng(svg!, diagramBackground())
  const toggle = (
    <span className="flex rounded-md bg-muted p-0.5" role="group" aria-label="Show as">
      {(['Diagram', 'Code'] as const).map((view) => {
        const on = (view === 'Code') === (showSource || !svg)
        return (
          <button
            key={view}
            type="button"
            aria-pressed={on}
            disabled={!svg}
            title={!svg && error ? 'This diagram couldn’t be drawn' : undefined}
            onClick={() => setShowSource(view === 'Code')}
            className={cn(
              'rounded-sm px-1.5 leading-5 disabled:opacity-50',
              on ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
            )}
          >
            {view}
          </button>
        )
      })}
    </span>
  )
  const imageMenu = svg && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          title="More ways to copy and save"
          aria-label="More ways to copy and save"
          variant="quiet"
          size="icon-action"
        >
          <ChevronDownIcon className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() =>
            void png()
              .then((image) => api.clipboard.writeImage(image))
              .then(
                () => toast('Diagram copied as an image.'),
                (failed: Error) => toast.error(failed.message),
              )
          }
        >
          Copy as image
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => saveAs('Diagram.svg', 'image/svg+xml', new TextEncoder().encode(standaloneSvg(svg)))}
        >
          Save as SVG…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void png().then((image) => saveAs('Diagram.png', 'image/png', image))}>
          Save as PNG…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  return (
    <div data-no-find>
      <CodeFrame
        language="mermaid"
        text={source}
        streaming={false}
        controls={toggle}
        actions={imageMenu}
        note={
          error && (
            // Red only in its icon, as an error card is (ErrorBox).
            <div title={error} className="flex items-start gap-1.5 border-b px-3 py-1.5 text-xs text-muted-foreground">
              <TriangleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0 text-destructive" />
              Couldn’t draw this diagram: {diagramError(error)}
            </div>
          )
        }
        drawing={
          svg && !showSource ? (
            <button
              type="button"
              title="Enlarge"
              aria-label="Enlarge the diagram"
              onClick={() => setEnlarged(true)}
              className="block w-full cursor-zoom-in bg-card px-3 py-3"
            >
              {/* Mermaid's own SVG, drawn with securityLevel 'strict', which sanitises it. */}
              <span
                ref={drawing}
                className="diagram flex justify-center-safe overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </button>
          ) : undefined
        }
      >
        {children}
      </CodeFrame>
      {svg && <DiagramView svg={svg} open={enlarged} onOpenChange={setEnlarged} />}
    </div>
  )
}

/**
 * A finished HTML or SVG block, with Preview and Code in its header. An SVG or a whole page shows
 * its preview first, a fragment its code (shared/html-preview.ts); switching is kept per message
 * in the store. The preview is a page main serves on its own origin, in a sandboxed frame
 * (Preview.tsx), kept off the network until you press Load from the web. Its scripts run once you
 * press Run scripts, and a link you click in it opens as a reply's link does.
 */
function PreviewBlock({ kind, source, children }: { kind: PreviewKind; source: string; children: ReactNode }) {
  const messageId = useContext(MessageId)
  const first = previewFirst(kind, source)
  const [switched, setSwitched] = useFold(previewKey(messageId, source))
  const [web, setWeb] = useFold(webKey(messageId, source))
  const scriptable = hasScripts(source)
  const [ran, setRan] = useFold(scriptsKey(messageId, source))
  const scripts = scriptable && ran
  const showPreview = first !== switched
  const [url, setUrl] = useState(() => previewUrlNow(kind, source, web, scripts))
  const [enlarged, setEnlarged] = useState(false)
  const { follow, dialog } = useOpenLink('preview')
  const openLink = (href: string, text: string): void => follow(href, checkLink(href, text))
  useEffect(() => {
    if (!showPreview) return
    let current = true
    void previewUrl(kind, source, web, scripts).then(
      (made) => current && setUrl(made),
      (failed: Error) => toast.error(failed.message),
    )
    return () => {
      current = false
    }
  }, [kind, source, web, scripts, showPreview])
  // Until the page for the new setting is ready, the old one stays.

  const toggle = (
    <span className="flex rounded-md bg-muted p-0.5" role="group" aria-label="Show as">
      {(['Preview', 'Code'] as const).map((view) => {
        const on = (view === 'Preview') === showPreview
        return (
          <button
            key={view}
            type="button"
            aria-pressed={on}
            onClick={() => setSwitched((view === 'Preview') !== first)}
            className={cn(
              'rounded-sm px-1.5 leading-5',
              on ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
            )}
          >
            {view}
          </button>
        )
      })}
    </span>
  )
  const previewActions = showPreview && (
    <>
      {scriptable && (
        <Button
          title={
            scripts
              ? 'Stop its scripts: show the page without running its code'
              : 'Run scripts: run this preview’s code, which can then reach the network'
          }
          aria-label="Run scripts"
          aria-pressed={scripts}
          variant="quiet"
          size="icon-action"
          className={cn(scripts && 'bg-muted text-foreground')}
          onClick={() => setRan(!scripts)}
        >
          <PlayIcon className="size-3.5" />
        </Button>
      )}
      <Button
        title={
          web
            ? 'Stop loading from the web: only what’s in the code'
            : 'Load from the web: let this preview fetch the styles, fonts and images it links to, and scripts once they run'
        }
        aria-label="Load from the web"
        aria-pressed={web}
        variant="quiet"
        size="icon-action"
        className={cn(web && 'bg-muted text-foreground')}
        onClick={() => setWeb(!web)}
      >
        <GlobeIcon className="size-3.5" />
      </Button>
      <Button
        title="Enlarge"
        aria-label="Enlarge the preview"
        variant="quiet"
        size="icon-action"
        disabled={!url}
        onClick={() => setEnlarged(true)}
      >
        <Maximize2Icon className="size-3.5" />
      </Button>
    </>
  )
  return (
    // ⌘F goes by how a block starts: it skips the code of one that starts as a preview (shared/find.ts).
    <div data-no-find={first || undefined}>
      <CodeFrame
        language={kind}
        text={source}
        streaming={false}
        controls={toggle}
        actions={previewActions}
        note={
          showPreview &&
          scriptable &&
          !scripts && (
            <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
              {web ? 'Its scripts are off.' : 'Its scripts are off, so it stays offline.'}
              <Button size="xs" variant="outline" onClick={() => setRan(true)}>
                Run scripts
              </Button>
            </div>
          )
        }
        drawing={
          showPreview ? (
            url ? (
              <PreviewFrame url={url} title={`Preview of the ${kind.toUpperCase()}`} fit onLink={openLink} />
            ) : (
              <div className="h-[150px] bg-white" />
            )
          ) : undefined
        }
      >
        {children}
      </CodeFrame>
      {url && <PreviewDialog url={url} open={enlarged} onOpenChange={setEnlarged} onLink={openLink} />}
      {dialog}
    </div>
  )
}

/** Highlighted code as React elements: spans with their classes and `--indent`. */
function toReact(nodes: ElementContent[]): ReactNode[] {
  return nodes.map((node, i) => {
    if (node.type === 'text') return node.value
    if (node.type !== 'element') return null
    const { className, style } = node.properties
    const indent = /--indent:\s*(\d+)/.exec(String(style ?? ''))?.[1]
    return createElement(
      node.tagName,
      {
        key: i,
        className: Array.isArray(className) ? className.join(' ') : undefined,
        style: indent ? ({ '--indent': indent } as CSSProperties) : undefined,
      },
      ...toReact(node.children),
    )
  })
}

// Made once: rehype-highlight sets up its own copy of highlight.js each time it's called.
const highlightTree = rehypeHighlight({ detect: false })
const splitCodeLines = rehypeCodeLines()
// rehype-highlight reports a language it doesn't know on the file; the code just stays plain.
const noFile = { message() {} } as unknown as Parameters<typeof highlightTree>[1]

/**
 * `code` highlighted as `language` and cut into `span.code-line`s, with the plugins a finished
 * block uses: what its `<code>` holds, for one run of a block that's still streaming in.
 */
function highlightCode(code: string, language?: string): ElementContent[] {
  const element: Element = {
    type: 'element',
    tagName: 'code',
    properties: { className: language ? [`language-${language}`] : [] },
    children: [{ type: 'text', value: code }],
  }
  const tree: Root = {
    type: 'root',
    children: [{ type: 'element', tagName: 'pre', properties: {}, children: [element] }],
  }
  highlightTree(tree, noFile)
  splitCodeLines(tree)
  return element.children
}

/** A run of a streaming code block's lines, highlighted once: it renders again only if it changes. */
const CodeChunk = memo(function CodeChunk({ code, language }: { code: string; language?: string }) {
  return toReact(highlightCode(code, language))
})

/**
 * A code block that's still streaming in, rendered in runs of lines (`codeChunks`) so only the last
 * run is highlighted again as it grows, not the whole block. Once it's finished, react-markdown
 * renders it whole, as any other block.
 */
function StreamingCode({ language, code }: { language?: string; code: string }) {
  const chunks = codeChunks(code)
  return (
    <CodeFrame language={/^[\w-]+/.exec(language ?? '')?.[0]} text={code.replace(/\n$/, '')} streaming>
      <code className={language ? `hljs language-${language}` : undefined}>
        {chunks.map((chunk, i) => (
          // The last run ends with a newline, as a finished block's code does.
          <CodeChunk
            key={i}
            language={language}
            code={i < chunks.length - 1 ? chunk : chunk.replace(/\n$/, '') + '\n'}
          />
        ))}
      </code>
    </CodeFrame>
  )
}

/** Whether a sideways-scrolling element has more to see to its left and to its right. */
function useScrollEdges(scroller: RefObject<HTMLDivElement | null>): { left: boolean; right: boolean } {
  const [edges, setEdges] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const element = scroller.current!
    const measure = (): void => {
      const left = element.scrollLeft > 1
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1
      setEdges((was) => (was.left === left && was.right === right ? was : { left, right }))
    }
    measure()
    element.addEventListener('scroll', measure, { passive: true })
    // The scroller resizes with the window; what's in it grows as a table streams in.
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    observer.observe(element.firstElementChild!)
    return () => {
      element.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [scroller])
  return edges
}

const NO_TABLE: TableCopies = { markdown: '', spreadsheet: '', csv: '' }

/**
 * A table that scrolls sideways when its columns can't fit, fading at the side with more. Under
 * it, while the pointer is over it, Copy and Paste: as the Markdown the model wrote, or from the
 * menus for a spreadsheet (tab-separated) or as CSV. Not while it's still streaming in.
 */
function TableBlock({ node, children }: ComponentProps<'table'> & ExtraProps) {
  const source = useContext(Source)
  const streaming = useContext(Streaming)
  const scroller = useRef<HTMLDivElement>(null)
  const edges = useScrollEdges(scroller)
  const offset = node?.position?.start.offset
  // Worked out on click: most tables are never copied.
  const copies = (): TableCopies => (offset == null ? NO_TABLE : (tableAt(source, offset) ?? NO_TABLE))
  return (
    <div className="wide group/table relative">
      <div className="relative overflow-hidden rounded-lg border">
        <div ref={scroller} className="overflow-x-auto">
          <table>{children}</table>
        </div>
        <div
          className={cn(
            'pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-background to-transparent transition-opacity',
            !edges.left && 'opacity-0',
          )}
        />
        <div
          className={cn(
            'pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-background to-transparent transition-opacity',
            !edges.right && 'opacity-0',
          )}
        />
      </div>
      {!streaming && offset != null && (
        <div
          data-no-find
          // In a row of its own under the table, shown on hover: floating below, it covered the next
          // paragraph or the reply's own buttons (12.11). Icons only, so under a reply's last table it
          // isn't a second "Copy ⌄ Paste ⌄" row above the reply's own (the review of Liam's list).
          className="flex h-6 items-center justify-end opacity-0 transition-opacity group-focus-within/table:opacity-100 group-hover/table:opacity-100 has-data-[state=open]:opacity-100"
        >
          <CopyButton text={() => copies().markdown} name="Copy the table" iconOnly />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                title="More ways to copy"
                aria-label="More ways to copy the table"
                variant="quiet"
                size="icon-action"
              >
                <ChevronDownIcon className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => copyText(copies().spreadsheet, 'Table copied for a spreadsheet.')}>
                Copy for a spreadsheet
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => copyText(copies().csv, 'Table copied as CSV.')}>
                Copy as CSV
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            title="Paste this table into the app you came from"
            aria-label="Paste the table"
            variant="quiet"
            size="icon-action"
            onClick={() => pasteBack(copies().markdown)}
          >
            <ClipboardPasteIcon className="size-3.5" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                title="More ways to paste"
                aria-label="More ways to paste the table"
                variant="quiet"
                size="icon-action"
              >
                <ChevronDownIcon className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => pasteBack(copies().spreadsheet)}>
                Paste for a spreadsheet
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => pasteBack(copies().csv)}>Paste as CSV</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  )
}

/** What a link does, under its address in the tooltip, when that isn't opening a web page. */
const DOES: Partial<Record<LinkCheck['kind'], string>> = {
  mail: 'Opens in your mail app',
  file: 'Shows the file in Finder',
  app: 'Opens in another app',
  blocked: 'This link can’t be opened',
}

/**
 * Opening a link as a reply's links open: a web page or a mail straight away, through main; one
 * that could mislead (shared/links.ts), or that opens another app, after asking in `dialog`.
 * `where` names what the link is in, for that question.
 */
function useOpenLink(where: 'reply' | 'preview'): {
  follow: (href: string, check: LinkCheck) => void
  dialog: ReactNode
} {
  // Set while asking: the link, and the app that would open it ('' for a web page, or when macOS doesn't say).
  const [asking, setAsking] = useState<{ href: string; check: LinkCheck; app: string } | null>(null)
  const open = (href: string): void => reportErrors(api.window.openLink(href))
  const follow = (href: string, check: LinkCheck): void => {
    if (check.kind === 'blocked') return
    if (check.kind === 'app')
      void api.window.linkApp(href).then(
        (app) => setAsking({ href, check, app }),
        () => setAsking({ href, check, app: '' }),
      )
    else if (check.warning) setAsking({ href, check, app: '' })
    else open(href)
  }
  const check = asking?.check
  const dialog = (
    <Dialog open={asking !== null} onOpenChange={(isOpen) => !isOpen && setAsking(null)}>
      {asking && check && (
        <DialogContent className="gap-3 bg-popover p-4 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {check.kind === 'app' ? `Open in ${asking.app || 'another app'}?` : `Open ${check.destination}?`}
            </DialogTitle>
            <DialogDescription>
              {check.warning ?? `A link in this ${where} wants to open another app.`}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs break-all">{check.address}</div>
          {/* For a link that could mislead, Cancel is the button to press, and has focus. */}
          <DialogFooter>
            <Button
              variant={check.warning ? 'default' : 'outline'}
              size="md"
              autoFocus={!!check.warning}
              onClick={() => setAsking(null)}
            >
              Cancel
            </Button>
            <Button
              variant={check.warning ? 'outline' : 'default'}
              size="md"
              className={cn(check.warning && 'order-first')}
              onClick={() => {
                setAsking(null)
                open(asking.href)
              }}
            >
              Open
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
  return { follow, dialog }
}

/**
 * Where a link to code in message `messageId` starts when it isn't absolute: the chat's own
 * worktree when a harness working in the folder wrote it, as it works there, else the chat's folder,
 * which a chat model is told about. A plan card's id is its tool call's, and only harnesses plan.
 */
const linkFolder = (s: StoreState, messageId: string): string | null => {
  const chat = currentChat(s)
  const worktree = chat?.worktree
  if (!chat?.worksInFolder || !worktree || typeof worktree !== 'object') return currentFolder(s)
  const model = (s.messages[chat.id] ?? []).find((m) => m.id === messageId)?.model
  const byHarness = model === undefined || (model !== null && HARNESSES.includes(providerKind(model.providerId)))
  return byHarness ? worktree.path : currentFolder(s)
}

/**
 * A link to code (shared/code-links.ts): opens the file at its line in the editor Settings picks,
 * with no asking, as an editor only shows a file (core/folders/open-with.ts). Hovering says which
 * file, line and editor.
 */
function CodeLinkView({ link, href, children }: { link: CodeLink; href: string; children: ReactNode }) {
  const messageId = useContext(MessageId)
  const from = useStore((s) => linkFolder(s, messageId))
  const editor = useStore((s) => s.settings?.editor ?? 'default')
  // Not a chat's message (What's New, a preview): a path there isn't one of yours, so it's text.
  if (!messageId) return <>{children}</>
  const open = (event: MouseEvent): void => {
    event.preventDefault()
    void api.folders
      .openCode(link.path, from, link.line, link.column)
      .catch((error: Error) => toast.error(error.message))
  }
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <a href={href} onClick={open} onAuxClick={(event) => event.preventDefault()}>
          {children}
        </a>
      </TooltipTrigger>
      <TooltipContent className="max-w-80">
        <div className="font-semibold break-all">{codeLinkPlace(link)}</div>
        <div className="opacity-80">
          {editor === 'default'
            ? 'Opens in your editor, or a document in its own app'
            : `Opens in ${EDITORS[editor].name}`}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A skill a message was sent with, named in it as `$name` (shared/skill-mentions.ts): it opens the
 * skill's SKILL.md in your editor, as ⌘-click on its link in the composer does.
 */
function SkillLinkView({ name, children }: { name: string; children: ReactNode }) {
  const open = (event: MouseEvent): void => {
    event.preventDefault()
    const state = useStore.getState()
    const folder = currentFolder(state)
    const chat = currentChat(state)
    api.skills
      .list(folder)
      .then(async (skills) => {
        // Codex's own, in a Codex chat (empty for any other model).
        const codex = chat && folder ? await api.skills.harness(chat.model, folder) : []
        const skill = [...skills.filter((s) => !s.shadowedBy), ...codex].find((s) => s.name === name)
        if (skill) openSkillFile(skill)
        else toast(`${writtenSkill(name)} isn’t one of your skills any more.`)
      })
      .catch((error: Error) => toast.error(error.message))
  }
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <a href="#" onClick={open} onAuxClick={(event) => event.preventDefault()}>
          <SparklesIcon aria-hidden className="mr-[0.2em] inline size-[0.8em] align-[-0.05em]" />
          {children}
        </a>
      </TooltipTrigger>
      <TooltipContent className="max-w-80">
        <div className="font-semibold">Skill sent with this message</div>
        <div className="opacity-80">Opens its SKILL.md</div>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A link in a reply. Hovering shows where it really goes. One that could mislead (shared/links.ts)
 * is marked ⚠, and it asks before opening, as does a link to another app (`useOpenLink`).
 */
function Link({ href = '', children }: ComponentProps<'a'> & ExtraProps) {
  const text = textOf(children)
  const check = useMemo(() => checkLink(href, text), [href, text])
  const { follow, dialog } = useOpenLink('reply')
  const deep = useMemo(() => parseDeepLink(href), [href])
  const code = useMemo(() => parseCodeLink(href), [href])
  const chatId = deep?.kind === 'chat' ? deep.id : null
  const chatTitle = useStore((s) => (chatId ? s.chats.find((c) => c.id === chatId && !c.deletedAt)?.title : undefined))
  // A skill a message named as `$name`: its SKILL.md. Before footnotes, as it starts with `#` too.
  const skill = skillOfHref(href)
  if (skill) return <SkillLinkView name={skill}>{children}</SkillLinkView>
  // A footnote's link, and its way back, move within the reply.
  if (href.startsWith('#')) return <a href={href}>{children}</a>
  if (code)
    return (
      <CodeLinkView link={code} href={href}>
        {children}
      </CodeLinkView>
    )
  // A link to one of your chats, like one you linked into a message (8.4), opens it here, with no
  // asking: all it can do is open a chat, and the chat you're in keeps its draft. Hovering says
  // which, and one whose text looks like a web address is marked, as it isn't one.
  if (chatId) {
    const open = (event: MouseEvent): void => {
      event.preventDefault()
      if (chatTitle === undefined) toast('That chat isn’t there any more.')
      else void useStore.getState().openChat(chatId)
    }
    const looksLikeAddress = /:\/\/|^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text.trim())
    return (
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <a href={href} onClick={open} onAuxClick={(event) => event.preventDefault()}>
            <MessagesSquareIcon aria-hidden className="mr-[0.2em] inline size-[0.8em] align-[-0.05em]" />
            {children}
            {looksLikeAddress && (
              <TriangleAlertIcon aria-label="Check where this goes" className="ml-0.5 inline size-3 text-amber-500" />
            )}
          </a>
        </TooltipTrigger>
        <TooltipContent className="max-w-80">
          <div className="font-semibold">{chatTitle ?? 'A chat that isn’t there any more'}</div>
          <div className="opacity-80">Opens this chat in pockagent</div>
          {looksLikeAddress && (
            <div className="mt-1 font-medium text-amber-700 dark:text-amber-300">
              It looks like a web address but opens one of your chats.
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    )
  }
  const click = (event: MouseEvent): void => {
    event.preventDefault()
    follow(href, check)
  }
  return (
    <>
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          {/* The href lets the link be focused and read out; clicks go through `click`. */}
          <a href={href} onClick={click} onAuxClick={(event) => event.preventDefault()}>
            {children}
            {check.warning && (
              <TriangleAlertIcon aria-label="Check where this goes" className="ml-0.5 inline size-3 text-amber-500" />
            )}
          </a>
        </TooltipTrigger>
        <TooltipContent className="max-w-80">
          <div className="font-semibold">{check.destination || check.address}</div>
          <div className="break-all opacity-80">{check.address}</div>
          {DOES[check.kind] && <div className="opacity-80">{DOES[check.kind]}</div>}
          {check.warning && <div className="mt-1 font-medium text-amber-700 dark:text-amber-300">{check.warning}</div>}
        </TooltipContent>
      </Tooltip>
      {dialog}
    </>
  )
}

/** An image in a reply: shown, or loaded on click if it's from the web (`ReplyImage`). */
function Image({ src, alt }: ComponentProps<'img'> & ExtraProps) {
  const messageId = useContext(MessageId)
  return <ReplyImage src={typeof src === 'string' ? src : ''} alt={alt ?? ''} messageId={messageId} />
}

/** Display maths, with a Copy LaTeX button while the pointer is over it. */
function MathBlock({ node, children }: { children?: ReactNode } & ExtraProps) {
  const tex = String(node?.properties.dataTex ?? '')
  return (
    <span className="math-block group/math relative block">
      {children}
      {/* A span, as display maths within a line is inside a <p>. */}
      {tex && (
        <span
          data-no-find
          className="absolute top-0 right-0 rounded-md bg-background opacity-0 transition-opacity group-focus-within/math:opacity-100 group-hover/math:opacity-100"
        >
          <CopyButton text={tex} label="Copy LaTeX" iconOnly />
        </span>
      )}
    </span>
  )
}

/**
 * Links keep any scheme, so another app's can ask before opening, and a path to code
 * (`src/app.ts:42`), which opens in your editor; script and data links go.
 * Images keep a `data:` address, which `ReplyImage` shows if it's an image.
 */
const urlTransform: UrlTransform = (url, key) =>
  key === 'href'
    ? url.startsWith('#') || parseCodeLink(url) || linkKind(url) !== 'blocked'
      ? url
      : ''
    : key === 'src' && /^data:image\//i.test(url)
      ? url
      : defaultUrlTransform(url)

// A site named in text without https:// (`example.com`) becomes a link too (remarkBareDomains).
const remarkPlugins: Options['remarkPlugins'] = [remarkGfm, remarkMath, remarkSettleMath, remarkBareDomains]
// Maths that doesn't parse shows as its source: quietly while its block streams in (it may only
// be half-written), in the error colour once it's done. KaTeX runs before the code plugins, so they
// never see maths, and after rehypeTableColumns, which should count a cell's LaTeX rather than the
// several copies of it KaTeX writes.
// Guessing a code block's language means trying every grammar, too slow to redo on each streamed
// token, so a block still streaming only highlights code that names its language. A finished one
// gets a guess only when it's a clear one (rehypeGuessLanguage); otherwise it stays plain.
// Inline code that's only a web address or a path to code becomes a link first (rehypeCodeLinks).
const rehypeStreaming: Options['rehypePlugins'] = [
  rehypeCodeLinks,
  rehypeTableColumns,
  [rehypeKatex, { errorColor: 'var(--muted-foreground)' }],
  rehypeMathBlocks,
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
  rehypeCodeLines,
]
const rehypeDone: Options['rehypePlugins'] = [
  rehypeCodeLinks,
  rehypeTableColumns,
  [rehypeKatex, { errorColor: 'var(--destructive)' }],
  rehypeMathBlocks,
  rehypeGuessLanguage,
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
  rehypeCodeLines,
]
const components = {
  pre: CodeBlock,
  table: TableBlock,
  a: Link,
  img: Image,
  // rehypeMathBlocks' own element; react-markdown's types only list HTML's.
  'math-block': MathBlock,
} as Components

/** One top-level block, or a whole reply that can't be split. Renders again only when its text changes. */
const Block = memo(function Block({ text: written, streaming }: { text: string; streaming: boolean }) {
  // \(…\) and \[…\] as remark-math reads maths (shared/maths.ts).
  const text = useMemo(() => normalizeMath(written), [written])
  return (
    <Streaming value={streaming}>
      <Source value={text}>
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={streaming ? rehypeStreaming : rehypeDone}
          components={components}
          urlTransform={urlTransform}
        >
          {text}
        </ReactMarkdown>
      </Source>
    </Streaming>
  )
})

/**
 * Reply text: GitHub-flavoured Markdown with maths, highlighted code and Mermaid diagrams. Links
 * say where they go and open through main (`Link`). It's rendered block by block
 * (shared/markdown-blocks.ts), so as a reply streams in, finished blocks stay as they are and only
 * the last one is parsed again. A finished code block gets its language guessed and its Paste
 * button straight away, and a diagram is drawn; the last one waits until `streaming` ends.
 * `messageId` keeps which diagrams show their source when the message is drawn again.
 */
export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  messageId = '',
}: {
  text: string
  streaming?: boolean
  messageId?: string
}) {
  return (
    <MessageId value={messageId}>
      <Blocks text={text} streaming={streaming} />
    </MessageId>
  )
})

function Blocks({ text, streaming }: { text: string; streaming: boolean }) {
  const [blocks] = useState(() => new MarkdownBlocks())
  if (crossesBlocks(text)) {
    return (
      <div data-find data-streaming={streaming || undefined} className="markdown selectable">
        <Block text={text} streaming={streaming} />
      </div>
    )
  }
  const { done, last } = blocks.split(text)
  // A code block streaming in is rendered a run of lines at a time, rather than whole every frame.
  // Once its closing fence is in, it's finished: render it as one, and what's after it on its own.
  const code = streaming ? streamingCode(last) : null
  return (
    <div data-find data-streaming={streaming || undefined} className="markdown selectable">
      {done.map((block, i) => (
        <Block key={i} text={block} streaming={false} />
      ))}
      {!code ? (
        <Block key={done.length} text={last} streaming={streaming} />
      ) : code.end === null ? (
        <StreamingCode key={done.length} language={code.language} code={code.code} />
      ) : (
        <Fragment key={done.length}>
          <Block text={last.slice(0, code.end)} streaming={false} />
          <Block text={last.slice(code.end)} streaming />
        </Fragment>
      )}
    </div>
  )
}
