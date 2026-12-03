import { BrainIcon, ChevronRightIcon, LoaderCircleIcon, WrenchIcon } from 'lucide-react'
import type { MessagePart, ReasoningPart, ToolPart, ToolState } from '@shared/types'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'

/** A reply's parts in order: thinking, text, tool calls. See shared/message-parts.ts. */
export function MessageParts({ parts, streaming }: { parts: MessagePart[]; streaming: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      {parts.map((part, i) => {
        const last = i === parts.length - 1
        switch (part.type) {
          case 'text':
            return part.text ? <Markdown key={i} text={part.text} streaming={streaming && last} /> : null
          case 'reasoning':
            return <Reasoning key={i} part={part} active={streaming && last} />
          case 'tool':
            return <ToolCall key={i} part={part} />
        }
      })}
    </div>
  )
}

/** Collapsed by default: the answer matters more than how the model got there. */
function Reasoning({ part, active }: { part: ReasoningPart; active: boolean }) {
  return (
    <details className="group/fold rounded-lg border bg-card/50 text-xs">
      <summary className="flex cursor-default items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground select-none">
        <ChevronRightIcon className="size-3.5 transition-transform group-open/fold:rotate-90" />
        <BrainIcon className="size-3.5" />
        {active ? 'Thinking…' : 'Thought'}
      </summary>
      <div className="selectable border-t px-3 py-2 whitespace-pre-wrap text-muted-foreground">{part.text}</div>
    </details>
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

function ToolCall({ part }: { part: ToolPart }) {
  return (
    <details className="group/fold rounded-lg border bg-card/50 text-xs">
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
    </details>
  )
}
