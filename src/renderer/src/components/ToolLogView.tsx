import { useEffect, useState } from 'react'
import { ChevronRightIcon, WrenchIcon } from 'lucide-react'
import { timeAgo } from '@shared/format'
import { ALLOWED_BY, OUTCOMES, runSummary, TOOL_OUTPUT_KEPT } from '@shared/tool-log'
import type { ToolRun } from '@shared/types'
import { Loading } from '@/components/ui/spinner'
import { api, reportErrors } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { BackToChat } from './BackToChat'
import { EmptyState } from './EmptyState'

/**
 * The tool log (9.3): every tool call, newest first, in this chat or all of them, one tool or all.
 * Each row says what it did, how it ended and who let it run, and opens to its input and output.
 * See shared/tool-log.ts.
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
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pb-6">
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
          {chatId && (
            <button
              type="button"
              className="rounded-md border px-2 py-1 text-muted-foreground hover:text-foreground"
              onClick={() => setChatId(null)}
              title="Show every chat's tool runs"
            >
              {title(chatId)} ×
            </button>
          )}
          <select
            aria-label="Tool"
            value={toolName ?? ''}
            onChange={(e) => setToolName(e.target.value || null)}
            className="rounded-md border bg-background px-2 py-1"
          >
            <option value="">Every tool</option>
            {[...new Set([...names, ...(toolName ? [toolName] : [])])].map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        {!runs && <Loading />}
        {runs && runs.length === 0 && (
          <EmptyState
            icon={WrenchIcon}
            title={chatId ? 'No tool has run in this chat yet' : 'No tool has run yet'}
            hint="Each run will show here: what it was given, what it returned, and who let it run."
          />
        )}
        <div className={cn('flex flex-col divide-y rounded-xl border bg-card', !runs?.length && 'hidden')}>
          {(runs ?? []).map((run) => (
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
      </div>
    </div>
  )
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
  return (
    <div data-tool-call={run.toolCallId} className="text-xs">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted active:bg-pressed"
      >
        <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')} />
        <span className="min-w-0 flex-1 truncate">
          {runSummary(run)}
          {chat && <span className="text-muted-foreground"> · {chat}</span>}
        </span>
        <span
          className={cn(
            'shrink-0',
            run.outcome === 'error' && 'text-destructive',
            run.outcome === 'denied' && 'text-amber-700 dark:text-amber-400',
            run.outcome !== 'error' && run.outcome !== 'denied' && 'text-muted-foreground',
          )}
        >
          {OUTCOMES[run.outcome]}
        </span>
        <span
          className="w-16 shrink-0 text-right text-muted-foreground"
          title={new Date(run.startedAt).toLocaleString()}
        >
          {timeAgo(run.startedAt)}
        </span>
      </button>
      {open && (
        <div className="selectable space-y-2 border-t px-3 py-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span className="font-mono">{run.toolName}</span>
            {run.allowedBy && <span>{ALLOWED_BY[run.allowedBy]}</span>}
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
