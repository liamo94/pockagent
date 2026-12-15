import { useEffect, useRef, useState } from 'react'
import { ChartColumnIcon } from 'lucide-react'
import { isExtraKey, providerKind, providerLabel } from '@shared/accounts'
import { formatTokens } from '@shared/format'
import { spendingLabel } from '@shared/spending'
import type { ModelRef, UsageEntry } from '@shared/types'
import { formatCost, type UsageTotal } from '@shared/usage-display'
import {
  costByChat,
  rangeStart,
  USAGE_RANGES,
  usageReport,
  type UsageBucket,
  type UsageRange,
} from '@shared/usage-report'
import { Loading } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useSpending } from '@/hooks/useSpending'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { BackToChat } from './BackToChat'
import { EmptyState } from './EmptyState'

/**
 * The usage dashboard: every model call's tokens and cost (the usage log, core/ai/usage-meter.ts),
 * added up by day, model, chat (11.5) and what it was for. See docs/concepts/tokens-and-cost.md.
 */

const count = (n: number): string => n.toLocaleString('en-US')

/** What each kind of call is, as a heading for its row. */
const KINDS: Record<UsageEntry['kind'], string> = {
  reply: 'Replies',
  continue: 'Continued replies',
  title: 'Titles',
  summary: 'Summaries',
  recap: 'Recaps',
  replay: 'Replays',
  transcription: 'Transcriptions',
  description: 'Image descriptions',
}

/** What a group cost: money when it was priced, else tokens, with a plan's API-price note. */
function spent(total: UsageTotal): string {
  if (total.cost !== null) return `${total.estimated ? '~' : ''}${formatCost(total.cost)}`
  return `${formatTokens(total.inputTokens + total.outputTokens)} tokens`
}

/** `tone`: amber nearing a spending limit, red past it. */
function Stat({
  label,
  value,
  hint,
  tone = 'ok',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'ok' | 'near' | 'over'
}) {
  return (
    <div title={hint}>
      <div className="text-2xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'text-lg tabular-nums',
          tone === 'near' && 'text-amber-700 dark:text-amber-400',
          tone === 'over' && 'text-destructive',
        )}
      >
        {value}
      </div>
    </div>
  )
}

/**
 * One bar per day (or month). Bars are a single series, so one color and no legend; each says
 * what it is on hover.
 */
function Bars({
  buckets,
  measure,
  monthly,
  limit,
}: {
  buckets: UsageBucket[]
  measure: 'cost' | 'tokens'
  monthly: boolean
  /** A spending limit for each bar (a daily one on days, a monthly one on months), drawn as a line. */
  limit: number | null
}) {
  const value = (b: UsageBucket): number => (measure === 'cost' ? b.cost : b.tokens)
  const max = Math.max(...buckets.map(value), 0)
  // Only within the bars' scale: stretched to a limit far above them, they'd all be slivers.
  const line = limit !== null && max > 0 && limit <= max ? limit : null
  const date = (time: number): string =>
    new Date(time).toLocaleDateString(undefined, monthly ? { month: 'short' } : { month: 'short', day: 'numeric' })
  const amount = (n: number): string => (measure === 'cost' ? formatCost(n) : `${formatTokens(n)} tokens`)
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="flex justify-between text-2xs text-muted-foreground">
        <span>
          {measure === 'cost' ? 'Spent' : 'Tokens'} each {monthly ? 'month' : 'day'}
        </span>
        <span className="tabular-nums">
          {max > 0 && `Most: ${amount(max)}`}
          {limit !== null && ` · Limit: ${formatCost(limit)}${line === null ? ', above every bar' : ''}`}
        </span>
      </figcaption>
      <div className="relative flex h-32 items-end gap-0.5 border-b border-border">
        {line !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-destructive/70"
            style={{ bottom: `${(line / max) * 100}%` }}
          />
        )}
        {buckets.map((b) => (
          // The hover target is the whole column, so a short bar is still easy to point at.
          <div
            key={b.start}
            className="group flex h-full min-w-0 flex-1 items-end"
            title={`${date(b.start)}: ${amount(value(b))} · ${b.calls === 1 ? '1 call' : `${count(b.calls)} calls`}`}
          >
            <div
              className="w-full rounded-t-sm bg-primary group-hover:opacity-80"
              style={{ height: max > 0 && value(b) > 0 ? `max(2px, ${(value(b) / max) * 100}%)` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-2xs text-muted-foreground tabular-nums">
        <span>{buckets[0] && date(buckets[0].start)}</span>
        <span>{buckets.at(-1) && date(buckets.at(-1)!.start)}</span>
      </div>
    </figure>
  )
}

/** A table row. One with `open` names a chat, which its name opens (11.5). */
interface Row {
  key: string
  name: string
  calls: number
  total: UsageTotal
  open?: () => void
}

/** Only the first `most` rows, with a button for the rest, if given. */
function Table({ heading, rows, most }: { heading: string; rows: Row[]; most?: number }) {
  const [all, setAll] = useState(false)
  // Show all takes its button away, so the keyboard goes on to the first row it showed.
  const firstMore = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (all) (firstMore.current?.querySelector('button') ?? firstMore.current)?.focus()
  }, [all])
  if (rows.length === 0) return null
  const shown = all || most === undefined ? rows : rows.slice(0, most)
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-2xs text-muted-foreground">
        <tr>
          <th className="pb-1 font-normal">{heading}</th>
          <th className="pb-1 text-right font-normal">Calls</th>
          <th className="pb-1 text-right font-normal">Tokens in</th>
          <th className="pb-1 text-right font-normal">Tokens out</th>
          <th className="pb-1 text-right font-normal">Spent</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {shown.map((row, i) => (
          <tr
            key={row.key}
            ref={i === most ? firstMore : undefined}
            tabIndex={i === most ? -1 : undefined}
            className="border-t border-border/60"
          >
            <td className="py-1 pr-3">
              {row.open ? (
                <button type="button" onClick={row.open} className="text-left hover:underline">
                  {row.name}
                </button>
              ) : (
                <span className="text-muted-foreground">{row.name}</span>
              )}
            </td>
            <td className="py-1 text-right">{count(row.calls)}</td>
            <td className="py-1 text-right">{formatTokens(row.total.inputTokens)}</td>
            <td className="py-1 text-right">{formatTokens(row.total.outputTokens)}</td>
            <td
              className="py-1 text-right"
              title={
                row.total.apiCost ? `On your plan. About ${formatCost(row.total.apiCost)} at API prices.` : undefined
              }
            >
              {spent(row.total)}
            </td>
          </tr>
        ))}
        {shown.length < rows.length && (
          <tr className="border-t border-border/60">
            <td colSpan={5} className="py-1">
              <button
                type="button"
                onClick={() => setAll(true)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Show all {count(rows.length)}
              </button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

export function UsageView() {
  const [range, setRange] = useState<UsageRange>('month')
  // Kept with the range they were loaded for, so a slow load for the last range can't stand in.
  const [loaded, setLoaded] = useState<{ range: UsageRange; entries: UsageEntry[] } | null>(null)
  const models = useStore((s) => s.models)
  const providers = useStore((s) => s.providers)
  const accounts = useStore((s) => s.settings?.accounts)
  const limit = useStore((s) => s.settings?.spendingLimit ?? null)
  const spending = useSpending()

  useEffect(() => {
    let current = true
    const load = (): void => {
      void api.usage.list(rangeStart(range)).then((entries) => current && setLoaded({ range, entries }))
    }
    load()
    // Every call while it's open adds to it, so it keeps up.
    const stop = api.onEvent((event) => {
      if (event.type === 'usage-changed') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [range])

  const chats = useStore((s) => s.chats)
  const report = loaded?.range === range ? usageReport(loaded.entries, range) : null
  // What each chat cost (11.5), in the same range; a chat that's gone has nothing to open.
  const byChat = report ? costByChat(report.entries, (id) => chats.some((c) => c.id === id)) : []
  const openChat = (chatId: string): void => {
    const { setView, openChat } = useStore.getState()
    setView('chat')
    void openChat(chatId)
  }
  const keyName = (id: string): string => providerLabel(id, providers, accounts ?? {})
  // A model is named with its key once its provider has more than one (8.16a).
  const twoKeys = (id: string): boolean =>
    Object.keys(accounts ?? {}).some((other) => isExtraKey(other) && providerKind(other) === providerKind(id))
  const nameOf = (model: ModelRef): string =>
    twoKeys(model.providerId) ? `${modelName(models, model)} · ${keyName(model.providerId)}` : modelName(models, model)
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-2">
      <BackToChat className="px-2.5 py-1.5" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-3 pb-6">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex gap-1 rounded-lg border p-0.5 text-xs">
            {(Object.keys(USAGE_RANGES) as UsageRange[]).map((r) => (
              <button
                key={r}
                type="button"
                className={cn(
                  'rounded-md px-2 py-1',
                  r === range ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => setRange(r)}
              >
                {USAGE_RANGES[r]}
              </button>
            ))}
          </div>
        </div>
        {!report && <Loading />}
        {report &&
          (report.calls === 0 ? (
            <EmptyState
              icon={ChartColumnIcon}
              title="Nothing used in this time"
              hint="Every call to a model shows here: replies, titles and summaries."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-x-8 gap-y-2">
                <Stat
                  label="Spent"
                  value={report.total.cost !== null ? spent(report.total) : 'Nothing'}
                  hint={
                    report.total.cost === null
                      ? 'Every call was on your plan, or on a model with no known price.'
                      : report.total.estimated
                        ? 'Partly estimated: some calls stopped before the provider counted them.'
                        : undefined
                  }
                />
                {report.total.apiCost > 0 && (
                  <Stat
                    label="On your plan"
                    value={`~${formatCost(report.total.apiCost)}`}
                    hint="What your plan's calls would have cost at API prices. Your plan covers them."
                  />
                )}
                <Stat label="Tokens in" value={formatTokens(report.total.inputTokens)} />
                <Stat label="Tokens out" value={formatTokens(report.total.outputTokens)} />
                {spending && (
                  <Stat
                    label={spending.limit.per === 'day' ? 'Limit today' : 'Limit this month'}
                    value={`${Math.floor(spending.share * 100)}%`}
                    hint={`${spendingLabel(spending)}. It warns at 80% and past it; calls still go.`}
                    tone={spending.level}
                  />
                )}
                <Stat
                  label="Calls"
                  value={count(report.calls)}
                  hint="Every model call: replies, each step of the agent loop, titles, summaries and replays"
                />
              </div>
              <Bars
                buckets={report.buckets}
                measure={report.measure}
                monthly={range === '12-months'}
                limit={
                  report.measure === 'cost' && limit && (limit.per === 'month') === (range === '12-months')
                    ? limit.amount
                    : null
                }
              />
              <Table
                heading="Account"
                rows={report.byProvider.map((p) => ({
                  key: p.providerId,
                  name: keyName(p.providerId),
                  calls: p.calls,
                  total: p.total,
                }))}
              />
              <Table
                heading="Model"
                rows={report.byModel.map((m) => ({
                  key: `${m.model.providerId}/${m.model.modelId}`,
                  name: nameOf(m.model),
                  calls: m.calls,
                  total: m.total,
                }))}
              />
              <Table
                heading="Chat"
                most={10}
                rows={byChat.map((c) =>
                  c.kind === 'chat'
                    ? {
                        key: c.chatId,
                        name: chats.find((x) => x.id === c.chatId)?.title ?? 'Chat',
                        calls: c.calls,
                        total: c.total,
                        open: () => openChat(c.chatId),
                      }
                    : {
                        key: c.kind,
                        name: c.kind === 'temporary' ? 'Temporary chats' : 'Deleted chats',
                        calls: c.calls,
                        total: c.total,
                      },
                )}
              />
              <Table
                heading="For"
                rows={report.byKind.map((k) => ({
                  key: k.kind,
                  name: KINDS[k.kind],
                  calls: k.calls,
                  total: k.total,
                }))}
              />
              <p className="text-xs text-muted-foreground">
                Every model call, including titles, summaries, replays and replies you regenerated or edited away, at
                the price when it was made. Usage from before this log started is from the replies and summaries saved
                in your chats. Tokens in add up fast: every reply sends the whole chat again.
              </p>
            </>
          ))}
      </div>
    </div>
  )
}
