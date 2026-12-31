import { useEffect, useRef, useState } from 'react'
import { ChartColumnIcon } from 'lucide-react'
import { isExtraKey, providerKind, providerLabel } from '@shared/accounts'
import { formatTokens } from '@shared/format'
import { spendingLabel } from '@shared/spending'
import type { ModelRef, UsageEntry } from '@shared/types'
import { chartScale, formatCost, type UsageTotal } from '@shared/usage-display'
import {
  costByChat,
  rangeStart,
  USAGE_RANGES,
  usageReport,
  type UsageBucket,
  type UsageRange,
  whyNoCost,
} from '@shared/usage-report'
import { Loading } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useSpending } from '@/hooks/useSpending'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { EmptyState } from './EmptyState'
import { Segmented } from './Segmented'
import { locale } from '@shared/locale'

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
  speech: 'Read aloud',
  'commit-message': 'Commit messages',
  btw: 'Side questions',
  image: 'Pictures',
  embedding: 'Embeddings',
}

/**
 * What a group cost (12.21): money when anything in it was priced, "Plan" when your plan covered
 * it, or a dash when nothing had a price (a model on this Mac, or one models.dev doesn't price).
 * Tokens have columns of their own, so this column is only ever money.
 */
function costCell(total: UsageTotal): { text: string; hint?: string } {
  if (total.cost !== null)
    return {
      text: `${total.estimated ? '~' : ''}${formatCost(total.cost)}`,
      ...(total.unpriced ? { hint: `${count(total.unpriced)} calls with no price aren’t in it.` } : {}),
    }
  if (total.apiCost > 0)
    return { text: 'Plan', hint: `On your plan. About ${formatCost(total.apiCost)} at API prices.` }
  return { text: 'No price', hint: 'Free on this Mac, Mock, or a model with no known price.' }
}

/** `tone`: amber nearing a spending limit, red past it. `note`: a line under the figure, saying why. */
function Stat({
  label,
  value,
  hint,
  note,
  tone = 'ok',
}: {
  label: string
  value: string
  hint?: string
  note?: string
  tone?: 'ok' | 'near' | 'over'
}) {
  return (
    <div title={hint} className={cn(note && 'max-w-64')}>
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
      {note && <div className="text-2xs text-muted-foreground">{note}</div>}
    </div>
  )
}

/** A key's swatch, in the bar's colour. */
const Swatch = ({ className }: { className: string }) => (
  <span aria-hidden className={cn('inline-block size-2 rounded-[2px] align-[0.05em]', className)} />
)

/**
 * One bar per day (or month), every one in the range, so gaps show as gaps (12.24): an empty day
 * has a faint tick. Each bar is what was sent in (grey) under what the model wrote out (red). Pointing at
 * a day, or ← → once the chart has the keyboard, says its numbers above the chart.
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
  const [active, setActive] = useState<number | null>(null)
  const value = (b: UsageBucket): number => (measure === 'cost' ? b.cost : b.tokens)
  const written = (b: UsageBucket): number => (measure === 'cost' ? b.outputCost : b.outputTokens)
  const most = Math.max(...buckets.map(value), 0)
  // The bars' scale is the top gridline's, so each line says what a bar that high is worth (12.21).
  const lines = chartScale(most)
  const max = lines.at(-1) ?? most
  // Only within the bars' scale: stretched to a limit far above them, they'd all be slivers.
  const line = limit !== null && max > 0 && limit <= max ? limit : null
  const date = (time: number): string =>
    new Date(time).toLocaleDateString(locale(), monthly ? { month: 'long' } : { month: 'short', day: 'numeric' })
  const amount = (n: number): string => (measure === 'cost' ? formatCost(n) : formatTokens(n))
  const used = buckets.filter((b) => b.calls > 0).length
  const unit = monthly ? 'month' : 'day'
  // A quiet stretch says so, rather than leaving one bar to speak for it.
  const quiet = buckets.length > 7 && used <= 3
  const shown = active === null ? null : buckets[active]
  const say = (b: UsageBucket): string =>
    b.calls === 0
      ? `${date(b.start)}: nothing used`
      : `${date(b.start)}: ${amount(value(b) - written(b))}${measure === 'tokens' ? ' tokens' : ''} in, ${amount(written(b))} out · ${b.calls === 1 ? '1 call' : `${count(b.calls)} calls`}`
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-2xs text-muted-foreground">
        <span className="flex items-baseline gap-3">
          <span className="font-medium text-foreground">
            {measure === 'cost' ? 'Spent' : 'Tokens'} each {unit}
          </span>
          <span>
            <Swatch className="bg-muted-foreground/75" /> In
          </span>
          <span>
            <Swatch className="bg-brand" /> Out
          </span>
        </span>
        <span className="tabular-nums" aria-live="polite">
          {shown
            ? say(shown)
            : [
                quiet && `Only ${used === 1 ? `1 ${unit}` : `${used} ${unit}s`} with use`,
                !quiet && most > 0 && `Most in a ${unit}: ${amount(most)}${measure === 'tokens' ? ' tokens' : ''}`,
                limit !== null && `Limit: ${formatCost(limit)}${line === null ? ', above every bar' : ''}`,
              ]
                .filter(Boolean)
                .join(' · ')}
        </span>
      </figcaption>
      <div
        role="group"
        tabIndex={0}
        aria-label={`${measure === 'cost' ? 'Spent' : 'Tokens'} each ${unit}. Left and right arrows go through them.`}
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[e.key]
          if (by === undefined) return
          e.preventDefault()
          const from = active ?? (by > 0 ? -1 : buckets.length)
          setActive(Math.min(buckets.length - 1, Math.max(0, from + by)))
        }}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="relative mt-2 ml-12 flex h-32 items-end gap-0.5 rounded-sm border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-4 focus-visible:ring-offset-background"
      >
        {lines.map((at) => (
          <div
            key={at}
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t border-border/70"
            style={{ bottom: `${(at / max) * 100}%` }}
          >
            <span className="absolute right-full mr-2 -translate-y-1/2 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
              {amount(at)}
            </span>
          </div>
        ))}
        {line !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-destructive/70"
            style={{ bottom: `${(line / max) * 100}%` }}
          />
        )}
        {buckets.map((b, i) => {
          const height = max > 0 && value(b) > 0 ? Math.max(2, (value(b) / max) * 128) : 0
          const top = value(b) > 0 ? Math.min(height, (written(b) / value(b)) * height) : 0
          return (
            // The column is the pointer's target, so a short bar is still easy to point at.
            <div
              key={b.start}
              aria-hidden
              onMouseEnter={() => setActive(i)}
              className={cn('flex h-full min-w-0 flex-1 flex-col justify-end', active === i && 'bg-muted/60')}
            >
              {height > 0 ? (
                <div className="flex flex-col overflow-hidden rounded-t-sm" style={{ height }}>
                  <div className="bg-brand" style={{ height: top }} />
                  {/* 75%: 3.3:1 against the page in light, 4.4:1 in dark, as a chart's marks need (12.30). */}
                  <div className="flex-1 bg-muted-foreground/75" />
                </div>
              ) : (
                <div className="mx-auto h-1 w-px bg-muted-foreground/30" />
              )}
            </div>
          )
        })}
      </div>
      <div className="ml-12 flex justify-between text-2xs text-muted-foreground tabular-nums">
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
  /** Not a chat of its own (deleted or temporary chats, together): quieter, and last. */
  quiet?: boolean
}

/** Only the first `most` rows, with a button for the rest, if given. No Cost column without `money` (12.24). */
function Table({ heading, rows, most, money }: { heading: string; rows: Row[]; most?: number; money: boolean }) {
  const [all, setAll] = useState(false)
  // Show all takes its button away, so the keyboard goes on to the first row it showed.
  const firstMore = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (all) (firstMore.current?.querySelector('button') ?? firstMore.current)?.focus()
  }, [all])
  if (rows.length === 0) return null
  const shown = all || most === undefined ? rows : rows.slice(0, most)
  return (
    // Fixed columns, the same in every table, so their figures line up from one to the next (12.21).
    <table className="w-full table-fixed text-sm">
      <colgroup>
        <col />
        <col className="w-16" />
        <col className="w-20" />
        <col className="w-20" />
        {money && <col className="w-20" />}
      </colgroup>
      <thead className="text-left text-2xs text-muted-foreground">
        <tr>
          <th className="pb-1 font-normal">{heading}</th>
          <th className="pb-1 text-right font-normal">Calls</th>
          <th className="pb-1 text-right font-normal">Tokens in</th>
          <th className="pb-1 text-right font-normal">Tokens out</th>
          {money && <th className="pb-1 text-right font-normal">Cost</th>}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {shown.map((row, i) => (
          <tr
            key={row.key}
            ref={i === most ? firstMore : undefined}
            tabIndex={i === most ? -1 : undefined}
            className={cn('border-t border-border/60', row.quiet && 'text-muted-foreground')}
          >
            <td className="truncate py-1 pr-3" title={row.name}>
              {row.open ? (
                <button type="button" onClick={row.open} className="text-left hover:underline">
                  {row.name}
                </button>
              ) : (
                row.name
              )}
            </td>
            <td className="py-1 text-right">{count(row.calls)}</td>
            <td className="py-1 text-right">{formatTokens(row.total.inputTokens)}</td>
            <td className="py-1 text-right">{formatTokens(row.total.outputTokens)}</td>
            {money && (
              <td className="py-1 text-right" title={costCell(row.total).hint}>
                {costCell(row.total).text}
              </td>
            )}
          </tr>
        ))}
        {shown.length < rows.length && (
          <tr className="border-t border-border/60">
            <td colSpan={money ? 5 : 4} className="py-1">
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
  const rangePicker = (
    <Segmented<UsageRange>
      label="Time"
      options={(Object.keys(USAGE_RANGES) as UsageRange[]).map((r) => ({ value: r, label: USAGE_RANGES[r] }))}
      value={range}
      onChange={setRange}
    />
  )
  // Nothing in the range had a price (12.24): no Cost column of dashes, and Spent says why once.
  const money = report !== null && report.total.cost !== null
  return (
    // One width for Usage and the tool log (12.24), its way back in the title bar.
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-5 py-5">
        {!report && (
          <>
            <div className="flex justify-end">{rangePicker}</div>
            <Loading />
          </>
        )}
        {report &&
          (report.calls === 0 ? (
            <>
              <div className="flex justify-end">{rangePicker}</div>
              <EmptyState
                icon={ChartColumnIcon}
                title="Nothing used in this time"
                hint="Every call to a model shows here: replies, titles and summaries."
              />
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
                <div className="flex flex-wrap gap-x-8 gap-y-2">
                  {money ? (
                    <Stat
                      label="Spent"
                      value={`${report.total.estimated ? '~' : ''}${formatCost(report.total.cost ?? 0)}`}
                      hint={
                        report.total.estimated
                          ? 'Partly estimated: some calls stopped before the provider counted them.'
                          : undefined
                      }
                    />
                  ) : (
                    // With no price in the range, what was used leads (12.30); why it cost nothing is its note.
                    <Stat
                      label="Tokens used"
                      value={formatTokens(report.total.inputTokens + report.total.outputTokens)}
                      note={`Not billed per token. ${whyNoCost(report)}`}
                    />
                  )}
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
                      hint={`${spendingLabel(spending)}. It warns at 80%; past it, tasks wait and a send asks first.`}
                      tone={spending.level}
                    />
                  )}
                  <Stat
                    label="Calls"
                    value={count(report.calls)}
                    hint="Every model call: replies, each step of the agent loop, titles, summaries and replays"
                  />
                </div>
                {rangePicker}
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
                money={money}
                rows={report.byProvider.map((p) => ({
                  key: p.providerId,
                  name: keyName(p.providerId),
                  calls: p.calls,
                  total: p.total,
                }))}
              />
              <Table
                heading="Model"
                money={money}
                rows={report.byModel.map((m) => ({
                  key: `${m.model.providerId}/${m.model.modelId}`,
                  name: nameOf(m.model),
                  calls: m.calls,
                  total: m.total,
                }))}
              />
              <Table
                heading="Chat"
                money={money}
                most={10}
                // Chats you can open first; the ones that are gone, together, after them.
                rows={[...byChat.filter((c) => c.kind === 'chat'), ...byChat.filter((c) => c.kind !== 'chat')].map(
                  (c) =>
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
                          name: c.kind === 'temporary' ? 'Temporary chats, together' : 'Deleted chats, together',
                          calls: c.calls,
                          total: c.total,
                          quiet: true,
                        },
                )}
              />
              <Table
                heading="For"
                money={money}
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
