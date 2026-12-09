import type { ReactNode } from 'react'
import { BrainIcon, ChevronRightIcon, LoaderCircleIcon, WrenchIcon } from 'lucide-react'
import { foldKey } from '@shared/open-folds'
import type { MessagePart, ReasoningPart, ReplyFormat, ToolPart, ToolState } from '@shared/types'
import { useFold } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'
import { StructuredReply } from './StructuredReply'

/**
 * A reply's parts in order: thinking, text, tool calls. See shared/message-parts.ts. Which thoughts
 * and tool calls are open is kept by `messageId` in the store, since the message list can drop the
 * message and draw it again.
 */
export function MessageParts({
  messageId,
  parts,
  streaming,
  format,
}: {
  messageId: string
  parts: MessagePart[]
  streaming: boolean
  /** A structured reply's shape: its text shows as one card (StructuredReply), after any thinking. */
  format?: ReplyFormat | null
}) {
  if (format) {
    const text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')
    return (
      <div className="flex flex-col gap-2">
        {parts.map((part, i) =>
          part.type === 'reasoning' && (part.text || (streaming && !text)) ? (
            <Reasoning key={i} fold={foldKey(messageId, i)} part={part} active={streaming && !text} />
          ) : null,
        )}
        {(text || !streaming) && (
          <StructuredReply messageId={messageId} text={text} format={format} streaming={streaming} />
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {parts.map((part, i) => {
        const last = i === parts.length - 1
        switch (part.type) {
          case 'text':
            return part.text ? (
              <Markdown key={i} text={part.text} streaming={streaming && last} messageId={messageId} />
            ) : null
          case 'reasoning':
            // A thought with nothing in it only shows while it's the latest thing: "Thinking…".
            return part.text || (streaming && last) ? (
              <Reasoning key={i} fold={foldKey(messageId, i)} part={part} active={streaming && last} />
            ) : null
          case 'tool':
            return <ToolCall key={i} fold={foldKey(messageId, i)} part={part} />
        }
      })}
    </div>
  )
}

/** Collapsed by default: the answer matters more than how the model got there. */
function Reasoning({ fold, part, active }: { fold: string; part: ReasoningPart; active: boolean }) {
  return (
    <Fold fold={fold}>
      <summary className="flex cursor-default items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground select-none">
        <ChevronRightIcon className="size-3.5 transition-transform group-open/fold:rotate-90" />
        <BrainIcon className="size-3.5" />
        {active ? 'Thinking…' : 'Thought'}
      </summary>
      <div className="selectable border-t px-3 py-2 whitespace-pre-wrap text-muted-foreground">{part.text}</div>
    </Fold>
  )
}

const TOOL_STATE: Record<ToolState, string> = {
  'awaiting-approval': 'Waiting for you',
  running: 'Running',
  done: 'Done',
  error: 'Failed',
  denied: 'Not allowed',
}

const pretty = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value, null, 2))

function ToolCall({ fold, part }: { fold: string; part: ToolPart }) {
  return (
    <Fold fold={fold}>
      <summary className="flex cursor-default items-center gap-1.5 px-2.5 py-1.5 select-none">
        <ChevronRightIcon className="size-3.5 text-muted-foreground transition-transform group-open/fold:rotate-90" />
        {part.state === 'running' ? (
          <LoaderCircleIcon className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <WrenchIcon className="size-3.5 text-muted-foreground" />
        )}
        <span className="font-mono">{part.toolName}</span>
        <span className={cn('ml-auto text-muted-foreground', part.state === 'error' && 'text-destructive')}>
          {TOOL_STATE[part.state]}
        </span>
      </summary>
      <div className="selectable space-y-2 border-t px-3 py-2 font-mono">
        <pre className="whitespace-pre-wrap">{pretty(part.input)}</pre>
        {part.error && <pre className="whitespace-pre-wrap text-destructive">{part.error}</pre>}
        {part.output !== undefined && (
          <pre className="whitespace-pre-wrap text-muted-foreground">{pretty(part.output)}</pre>
        )}
      </div>
    </Fold>
  )
}

/** A `<details>` whose open state is kept in the store under `fold`. */
function Fold({ fold, children }: { fold: string; children: ReactNode }) {
  const [open, setOpen] = useFold(fold)
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="group/fold rounded-lg border bg-card/50 text-xs"
    >
      {children}
    </details>
  )
}
