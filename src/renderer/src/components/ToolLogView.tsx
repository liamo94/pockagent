import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftIcon, WrenchIcon, XIcon } from 'lucide-react'
import { dateGroup, timeAgo } from '@shared/format'
import { OUTCOMES, runSummary, stoppedWhy, TOOL_OUTPUT_KEPT, whoAllowed } from '@shared/tool-log'
import type { ToolRun } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Loading } from '@/components/ui/spinner'
import { api, reportErrors } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useRecording, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MenuButton } from './MenuButton'
import { EmptyState } from './EmptyState'
import { locale } from '@shared/locale'

/**
 * The tool log (9.3): every tool call, newest first, in this chat or all of them, one tool or all.
 * Laid out as the inspector is (12.30): the runs on the left, grouped by day, and the one you pick
 * on the right, with what it was given and returned, who let it run, how it ended, and its chat.
 * The small window shows the list, then a run on its own page. See shared/tool-log.ts.
 */
export function ToolLogView() {
  const focus = useStore((s) => s.toolLogFocus)
  const expanded = useStore((s) => s.expanded)
  const [chatId, setChatId] = useState<string | null>(focus?.chatId ?? null)
  const [toolName, setToolName] = useState<string | null>(null)
  const [runs, setRuns] = useState<ToolRun[] | null>(null)
  const [picked, setPicked] = useState<string | null>(focus?.toolCallId ?? null)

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

  // Opened from a call in a reply: that one's picked; then the list is yours.
  useEffect(() => {
    if (!focus || !runs) return
    if (focus.toolCallId)
      document.querySelector(`[data-tool-call="${CSS.escape(focus.toolCallId)}"]`)?.scrollIntoView({ block: 'center' })
    useStore.getState().openToolLog(null)
  }, [focus, runs])

  // The expanded window always shows a run, the newest unless you picked one, so the page is never
  // a strip of rows in an empty pane (12.30). The small window shows the list until you pick.
  const run = runs?.find((r) => r.toolCallId === picked) ?? (expanded ? runs?.[0] : undefined)
  const names = [...new Set((runs ?? []).map((r) => r.toolName))].sort()
  const filterChat = chatId ? (runs?.[0]?.chat?.title ?? 'This chat') : null

  if (!expanded && run)
    return (
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="px-3 pt-3">
          <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>
            <ArrowLeftIcon className="size-3.5" /> All runs
          </Button>
        </div>
        <RunDetail run={run} onlyThisChat={chatId ? null : () => setChatId(run.chatId)} />
      </div>
    )

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className={cn('flex min-h-0 flex-col', expanded ? 'w-96 shrink-0 border-r' : 'min-w-0 flex-1')}>
        <div className="flex items-center gap-2 border-b p-2 text-xs">
          {chatId && (
            <Button
              size="md"
              variant="outline"
              className="min-w-0 shrink"
              onClick={() => setChatId(null)}
              aria-label={`Chat: ${filterChat}. Show every chat’s`}
              title="Show every chat's tool runs"
            >
              <span className="text-muted-foreground">Chat:</span>
              <span className="truncate">{filterChat}</span>
              <XIcon className="size-3.5 text-muted-foreground" />
            </Button>
          )}
          {/* Our own menu, not the system's, which looked foreign in dark (12.21). */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton className="shrink-0" aria-label={`Tool: ${toolName ?? 'every tool'}`}>
                <span className="text-muted-foreground">Tool:</span> {toolName ?? 'Every tool'}
              </MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[60vh] overflow-y-auto">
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
          {runs && runs.length > 0 && (
            <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
              {runs.length === 1 ? '1 run' : `${runs.length.toLocaleString('en-US')} runs`}
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!runs && <Loading />}
          {runs && runs.length === 0 && (
            <EmptyState
              icon={WrenchIcon}
              title={chatId ? 'No tool has run in this chat yet' : 'No tool has run yet'}
              hint="Each time a model uses a tool, it shows here: what it was given and returned, and who let it run."
            />
          )}
          {runs &&
            byDay(runs).map((day) => (
              <div key={day.label} role="group" aria-label={day.label} className="flex flex-col gap-0.5">
                <div className="px-2.5 pt-2 pb-1 text-2xs font-medium text-muted-foreground">{day.label}</div>
                {day.runs.map((r) => (
                  <RunRow
                    key={r.id}
                    run={r}
                    selected={r === run}
                    withChat={!chatId}
                    onPick={() => setPicked(r.toolCallId)}
                  />
                ))}
              </div>
            ))}
        </div>
      </div>
      {expanded && run && (
        <div className="flex min-w-0 flex-1 overflow-y-auto">
          <RunDetail key={run.id} run={run} onlyThisChat={chatId ? null : () => setChatId(run.chatId)} />
        </div>
      )}
    </div>
  )
}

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
const clock = (time: number): string =>
  new Date(time).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })

/** Its chat's name, as the log read it (12.30): a deleted one keeps its title. */
const chatName = (run: ToolRun): string =>
  run.chat ? `${run.chat.title}${run.chat.deleted ? ' (deleted)' : ''}` : 'A chat that’s gone'

/** How it ended, coloured only when it's worth a look: a failure red, a refusal amber. */
function Outcome({ run }: { run: ToolRun }) {
  return (
    <span
      className={cn(
        run.outcome === 'error' && 'text-destructive',
        run.outcome === 'denied' && 'text-amber-700 dark:text-amber-400',
      )}
    >
      {OUTCOMES[run.outcome]}
    </span>
  )
}

/** A run in the list, in two lines as the inspector's requests (12.30): what it did, then how and where. */
function RunRow({
  run,
  selected,
  withChat,
  onPick,
}: {
  run: ToolRun
  selected: boolean
  /** The list has every chat's runs, so each says its chat. */
  withChat: boolean
  onPick: () => void
}) {
  const allowed = whoAllowed(run)
  return (
    <button
      type="button"
      data-tool-call={run.toolCallId}
      aria-current={selected || undefined}
      onClick={onPick}
      className={cn(
        'flex w-full flex-col gap-0.5 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted active:bg-pressed',
        selected && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <span className="flex w-full items-baseline gap-1.5">
        <span className="min-w-0 flex-1 truncate font-medium">{runSummary(run)}</span>
        <span
          className="shrink-0 text-muted-foreground tabular-nums"
          title={new Date(run.startedAt).toLocaleString(locale())}
        >
          {clock(run.startedAt)}
        </span>
      </span>
      <span className="w-full truncate text-muted-foreground">
        <Outcome run={run} /> · {allowed.label}
        {withChat && ` · ${chatName(run)}`}
      </span>
    </button>
  )
}

/** One run in full (12.30): what it did, its facts, why it stopped, and what went in and came out. */
function RunDetail({ run, onlyThisChat }: { run: ToolRun; onlyThisChat: (() => void) | null }) {
  const models = useStore((s) => s.models)
  const recording = useRecording()
  const expanded = useStore((s) => s.expanded)
  const allowed = whoAllowed(run)
  const why = stoppedWhy(run)
  // How long it ran, for one that did: a refused or stopped one only waited.
  const took = run.outcome === 'done' || run.outcome === 'error' ? run.finishedAt - run.startedAt : 0
  const facts: { label: string; value: ReactNode; hint?: string }[] = [
    { label: 'Result', value: <Outcome run={run} />, ...(why && { hint: why }) },
    // What "Didn't ask" or "Always allowed" means is its hover; the result's why is said in full.
    { label: 'Allowed', value: <span title={allowed.hint}>{allowed.label}</span> },
    ...(took > 0 ? [{ label: 'Took', value: took < 1000 ? `${took} ms` : `${(took / 1000).toFixed(1)} s` }] : []),
    { label: 'Model', value: modelName(models, run.model) },
  ]
  const openChat = async (): Promise<void> => {
    await useStore.getState().openChat(run.chatId)
    useStore.getState().showMessage(run.messageId)
  }
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium break-words">{runSummary(run)}</div>
          <div className="text-xs text-muted-foreground">
            {/* The tool's name, unless what it did is just that. */}
            {runSummary(run) !== run.toolName && <span className="font-mono">{run.toolName} · </span>}
            {chatName(run)} ·{' '}
            <span title={new Date(run.startedAt).toLocaleString(locale())}>{timeAgo(run.startedAt)}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {onlyThisChat && (
            <Button size="xs" variant="outline" onClick={onlyThisChat} title="Show only this chat's runs">
              Only this chat
            </Button>
          )}
          {/* A deleted chat can't be opened; its runs stay until it's erased. */}
          {!run.chat?.deleted && run.chat && (
            <Button size="xs" variant="outline" onClick={() => void openChat()} title="Open the reply that ran it">
              Open chat
            </Button>
          )}
          {/* The inspector needs the expanded window, and has only what Record requests kept. */}
          {expanded && recording && (
            <Button
              size="xs"
              variant="outline"
              title="The request the model asked for it in, if it was recorded"
              onClick={() => useStore.getState().openInspector(run.messageId)}
            >
              Inspect the request
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {facts.map((fact) => (
          <div key={fact.label}>
            <div className="text-2xs text-muted-foreground">{fact.label}</div>
            <div className="text-xs tabular-nums">{fact.value}</div>
            {/* Why a run stopped, said in full rather than only on hover (12.30). */}
            {fact.hint && <div className="max-w-64 text-2xs text-muted-foreground">{fact.hint}</div>}
          </div>
        ))}
      </div>
      {run.reason && <p className="text-xs">You said: {run.reason}</p>}
      {run.error && (
        <pre className="selectable rounded-lg border border-destructive/40 px-3 py-2 font-mono text-xs whitespace-pre-wrap text-destructive">
          {run.error}
        </pre>
      )}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Given</h3>
        <Code>{pretty(run.input)}</Code>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Returned</h3>
        {run.output !== null ? (
          <>
            <Code>{run.output}</Code>
            {run.outputLength > TOOL_OUTPUT_KEPT && (
              <p className="text-2xs text-muted-foreground">
                Its first {TOOL_OUTPUT_KEPT.toLocaleString('en-US')} of {run.outputLength.toLocaleString('en-US')}{' '}
                characters. The whole is in the reply.
              </p>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{nothingBack(run)}</p>
        )}
      </section>
    </div>
  )
}

/** Why a run returned nothing: it never ran, didn't finish, failed, or had nothing to say. */
function nothingBack(run: ToolRun): string {
  if (run.outcome === 'denied' || (run.outcome === 'stopped' && run.allowedBy === null))
    return 'Nothing: it didn’t run.'
  if (run.outcome === 'stopped') return 'Nothing: it didn’t finish.'
  if (run.outcome === 'error') return 'Nothing: it failed.'
  return 'Nothing: it returned no output.'
}

/** As the inspector sets what was sent. */
function Code({ children }: { children: string }) {
  return (
    <pre className="selectable max-h-96 overflow-auto rounded-lg border bg-code-bg px-3 py-2 font-mono text-xs whitespace-pre-wrap">
      {children}
    </pre>
  )
}
