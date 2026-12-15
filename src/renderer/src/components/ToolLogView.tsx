import { useEffect, useState } from 'react'
import { ChevronRightIcon, WrenchIcon, XIcon } from 'lucide-react'
import { dateGroup, timeAgo } from '@shared/format'
import { ALLOWED_BY, OUTCOMES, runSummary, TOOL_OUTPUT_KEPT } from '@shared/tool-log'
import type { ToolRun } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/spinner'
import { api, reportErrors } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MenuButton } from './MenuButton'
import { BackToChat } from './BackToChat'
import { EmptyState } from './EmptyState'

/**
 * The tool log (9.3): every tool call, newest first, in this chat or all of them, one tool or all.
 * A table across the page, grouped by day (12.21): each row says what it did, in which chat, who let
 * it run, how it ended and when, and opens to its input and output. See shared/tool-log.ts.
 */
export function ToolLogView() {
  const focus = useStore((s) => s.toolLogFocus)
  const chats = useStore((s) => s.chats)
  const models = useStore((s) => s.models)
  const [chatId, setChatId] = useState<string | null>(focus?.chatId ?? null)
  const [toolName, setToolName] = useState<string | null>(null)
  const [runs, setRuns] = useState<ToolRun[] | null>(null)
  const [open, setOpen] = useState<string | null>(focus?.toolCallId ?? null)

  useEffect(() => {
    let current = true
    const load = (): void =>
      reportErrors(
        api.tools
          .log({ ...(chatId && { chatId }), ...(toolName && { toolName }) })
          .then((list) => current && setRuns(list)),
      )
    load()
    // A run in any chat may belong in this list, so it keeps up.
    const stop = api.onEvent((event) => {
      if (event.type === 'tool-runs-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [chatId, toolName])

  // Opened from a call in a reply: show it, then let the list be.
  useEffect(() => {
    if (!focus?.toolCallId || !runs) return
    document.querySelector(`[data-tool-call="${CSS.escape(focus.toolCallId)}"]`)?.scrollIntoView({ block: 'center' })
    useStore.getState().openToolLog(null)
  }, [focus, runs])

  const title = (id: string): string => chats.find((c) => c.id === id)?.title ?? 'A deleted chat'
  const names = [...new Set((runs ?? []).map((r) => r.toolName))].sort()

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-2">
      <BackToChat className="px-2.5 py-1.5" />
      <div className="flex w-full flex-col gap-3 px-3 pb-6">
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
          {chatId && (
            <Button
              size="md"
              variant="outline"
              className="max-w-64"
              onClick={() => setChatId(null)}
              title="Show every chat's tool runs"
            >
              <span className="truncate">{title(chatId)}</span>
              <XIcon className="size-3.5 text-muted-foreground" />
            </Button>
          )}
          {/* Our own menu, not the system's, which looked foreign in dark (12.21). */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton aria-label="Tool">{toolName ?? 'Every tool'}</MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[60vh] overflow-y-auto">
              <DropdownMenuRadioGroup value={toolName ?? ''} onValueChange={(v) => setToolName(v || null)}>
                <DropdownMenuRadioItem value="">Every tool</DropdownMenuRadioItem>
                {[...new Set([...names, ...(toolName ? [toolName] : [])])].map((name) => (
                  <DropdownMenuRadioItem key={name} value={name} className="font-mono text-xs">
                    {name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {!runs && <Loading />}
        {runs && runs.length === 0 && (
          <EmptyState
            icon={WrenchIcon}
            title={chatId ? 'No tool has run in this chat yet' : 'No tool has run yet'}
            hint="Each run will show here: what it was given, what it returned, and who let it run."
          />
        )}
        {runs && runs.length > 0 && (
          <div className="rounded-xl border bg-card text-xs">
            {/* The column names, for the eye: each row's button names its parts for VoiceOver. */}
            <div aria-hidden className={cn(columns(!chatId), 'border-b px-3 py-1.5 text-2xs text-muted-foreground')}>
              <span />
              <span>Tool</span>
              {!chatId && <span>Chat</span>}
              <span>Allowed</span>
              <span>Result</span>
              <span className="text-right">When</span>
            </div>
            {byDay(runs).map((day) => (
              <div key={day.label} role="group" aria-label={day.label}>
                <div className="bg-muted/50 px-3 py-1 text-2xs font-medium text-muted-foreground">{day.label}</div>
                {day.runs.map((run) => (
                  <RunRow
                    key={run.id}
                    run={run}
                    open={open === run.toolCallId}
                    onToggle={() => setOpen(open === run.toolCallId ? null : run.toolCallId)}
                    chat={chatId ? null : title(run.chatId)}
                    model={modelName(models, run.model)}
                    onChat={() => setChatId(run.chatId)}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** The table's columns: open, tool, chat (unless it shows one chat's), who allowed it, how it ended, when. */
const columns = (withChat: boolean): string =>
  cn(
    'grid items-center gap-3',
    withChat
      ? 'grid-cols-[1rem_minmax(0,2fr)_minmax(0,1.4fr)_9rem_6rem_4.5rem]'
      : 'grid-cols-[1rem_minmax(0,1fr)_9rem_6rem_4.5rem]',
  )

/** Runs under Today, Yesterday and so on, newest first, as the sidebar groups chats. */
function byDay(runs: ToolRun[]): { label: string; runs: ToolRun[] }[] {
  const days: { label: string; runs: ToolRun[] }[] = []
  for (const run of runs) {
    const label = dateGroup(run.startedAt)
    const last = days.at(-1)
    if (last?.label === label) last.runs.push(run)
    else days.push({ label, runs: [run] })
  }
  return days
}

const pretty = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value, null, 2))

function RunRow({
  run,
  open,
  onToggle,
  chat,
  model,
  onChat,
}: {
  run: ToolRun
  open: boolean
  onToggle: () => void
  /** Its chat's title, when the list has every chat's. */
  chat: string | null
  model: string
  onChat: () => void
}) {
  // How long it ran, for one that did: a refused or stopped one only waited.
  const took = run.outcome === 'done' || run.outcome === 'error' ? run.finishedAt - run.startedAt : 0
  const allowed = run.allowedBy ? ALLOWED_BY[run.allowedBy] : null
  return (
    <div data-tool-call={run.toolCallId} className="text-xs">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        // The column names are only for the eye, so VoiceOver hears each part named.
        aria-label={[
          runSummary(run),
          chat && `in ${chat}`,
          allowed && `allowed: ${allowed}`,
          OUTCOMES[run.outcome],
          timeAgo(run.startedAt),
        ]
          .filter(Boolean)
          .join(', ')}
        className={cn(columns(chat !== null), 'w-full border-t px-3 py-2 text-left hover:bg-muted active:bg-pressed')}
      >
        <ChevronRightIcon className={cn('size-3.5 text-muted-foreground', open && 'rotate-90')} />
        {/* The tool's name in mono, as the chat's tool rows set it, with what it did. */}
        <span className="min-w-0 truncate">
          <span className="font-mono">{run.toolName}</span>
          {runSummary(run) !== run.toolName && <span className="text-muted-foreground"> · {runSummary(run)}</span>}
        </span>
        {chat !== null && <span className="min-w-0 truncate text-muted-foreground">{chat}</span>}
        <span className="truncate text-muted-foreground">{allowed ?? '—'}</span>
        <span
          className={cn(
            'truncate',
            run.outcome === 'error' && 'text-destructive',
            run.outcome === 'denied' && 'text-amber-700 dark:text-amber-400',
            run.outcome !== 'error' && run.outcome !== 'denied' && 'text-muted-foreground',
          )}
        >
          {OUTCOMES[run.outcome]}
        </span>
        <span className="text-right text-muted-foreground" title={new Date(run.startedAt).toLocaleString()}>
          {timeAgo(run.startedAt)}
        </span>
      </button>
      {open && (
        <div className="selectable space-y-2 border-t px-3 py-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span>{model}</span>
            {took > 0 && <span>{took < 1000 ? `${took} ms` : `${(took / 1000).toFixed(1)} s`}</span>}
            {chat && (
              <button type="button" className="underline-offset-2 hover:underline" onClick={onChat}>
                Only this chat
              </button>
            )}
          </div>
          {run.reason && <div>You said: {run.reason}</div>}
          <div>
            <div className="text-muted-foreground">Input</div>
            <pre className="max-h-40 overflow-auto font-mono whitespace-pre-wrap">{pretty(run.input)}</pre>
          </div>
          {run.error && <pre className="font-mono whitespace-pre-wrap text-destructive">{run.error}</pre>}
          {run.output !== null && (
            <div>
              <div className="text-muted-foreground">
                Output
                {run.outputLength > TOOL_OUTPUT_KEPT &&
                  ` · its first ${TOOL_OUTPUT_KEPT.toLocaleString('en-US')} of ${run.outputLength.toLocaleString('en-US')} characters (the whole is in the reply)`}
              </div>
              <pre className="max-h-60 overflow-auto font-mono whitespace-pre-wrap">{run.output}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
