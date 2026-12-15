import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ScanSearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { providerKind } from '@shared/accounts'
import { diffPrompts, type DiffRow } from '@shared/prompt-diff'
import {
  cacheDiagnosisText,
  canReplay,
  describeCall,
  describeTranscription,
  previousRequest,
  replyOf,
  REQUEST_KINDS,
  requestTimings,
  sendsWholeChat,
  streamRows,
  type SentPart,
} from '@shared/requests'
import type { RecordedRequest, RequestSummary } from '@shared/types'
import { formatDuration } from '@shared/audio'
import { requestThinking } from '@shared/reasoning'
import { cacheHitLabel, cacheLabel, describeUsage, estimateLabel, usageLabel } from '@shared/usage-display'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { api, reportErrors } from '@/lib/api'
import { modelName } from '@/lib/format'
import { useRecording, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { BackToChat } from './BackToChat'
import { EmptyState } from './EmptyState'
import { ErrorBox, FieldError } from './ErrorBox'
import { CopyButton } from './Markdown'
import { ProviderLogo, useProviderLogo } from './ProviderLogo'
import { ReplayForm } from './ReplayForm'

/**
 * The inspector: every model request recorded this session (core/ai/recorder.ts), and for one of
 * them exactly what was sent and what came back. See docs/concepts/requests.md.
 */

type Tab = 'sent' | 'diff' | 'compare' | 'transcript' | 'wire' | 'stream'

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'sent', label: 'Sent', hint: 'What the AI SDK handed the provider: the prompt, tools and settings' },
  {
    id: 'diff',
    label: 'Diff',
    hint: 'What changed since the last request in this chat (or the one a replay replays), and how far its start matches',
  },
  { id: 'compare', label: 'Compare', hint: 'This replay’s reply beside the original’s' },
  { id: 'transcript', label: 'Transcript', hint: 'The text the transcription model sent back, and its timings' },
  { id: 'wire', label: 'Wire', hint: 'The body the provider sent over the network, in its own format' },
  { id: 'stream', label: 'Stream', hint: 'Every part of the reply as it arrived, with its time' },
]

/** A transcription sends a file, not a chat, and comes back whole: what it sent, and its transcript. */
const TRANSCRIPTION_TABS: Tab[] = ['sent', 'transcript', 'wire']

const json = (value: unknown): string => JSON.stringify(value, null, 2)
const count = (n: number): string => n.toLocaleString('en-US')
const ms = (n: number): string => (n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(1)} s`)
const clock = (time: number): string =>
  new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })

function Code({ children }: { children: string }) {
  return (
    <pre className="selectable overflow-x-auto rounded-lg border bg-code-bg px-3 py-2 font-mono text-xs whitespace-pre-wrap">
      {children}
    </pre>
  )
}

function RequestRow({ request, selected }: { request: RequestSummary; selected: boolean }) {
  const models = useStore((s) => s.models)
  const chat = useStore((s) => s.chats.find((c) => c.id === request.label.chatId))
  const cost = usageLabel(request.usage ?? null)
  const cacheHit = request.usage && cacheHitLabel(request.usage)
  const running = request.duration === undefined
  return (
    <button
      aria-current={selected || undefined}
      // The selected request in the accent tint, as the sidebar's open chat (12.21): muted grey didn't
      // show in dark.
      className={cn(
        'flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2 text-left hover:bg-muted active:bg-pressed',
        selected && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
      onClick={() => useStore.getState().inspectRequest(request.id)}
    >
      <span className="flex items-center gap-1.5">
        <span className="font-medium">{REQUEST_KINDS[request.label.kind]}</span>
        <span className="truncate text-muted-foreground">
          {request.label.fileName ?? modelName(models, request.model)}
        </span>
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {/* Audio is transcribed as you attach it, before a new chat exists, or for a saved prompt. */}
        {chat?.title ?? (request.label.chatId ? 'A deleted chat' : 'No chat yet')}
      </span>
      <span className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground tabular-nums">
        <span>{clock(request.startedAt)}</span>
        {running ? <span>· running</span> : <span>· {ms(request.duration!)}</span>}
        {cost && <span>· {cost}</span>}
        {cacheHit && <span>· {cacheHit}</span>}
      </span>
      {/* A line of its own, rather than wrapping onto one that starts with "·" (Review 2). */}
      {request.error && <span className="truncate text-xs text-destructive">{request.error}</span>}
    </button>
  )
}

function Breakpoint() {
  return (
    <span
      className="rounded-sm border px-1 text-2xs font-normal text-muted-foreground"
      title="A prompt cache breakpoint: the provider can cache everything up to the end of this message"
    >
      cache breakpoint
    </span>
  )
}

function Part({ part }: { part: SentPart }) {
  if ('text' in part) {
    return (
      <div className={cn('selectable whitespace-pre-wrap', part.type === 'reasoning' && 'text-muted-foreground')}>
        {part.text}
      </div>
    )
  }
  return (
    <div>
      <div className="text-xs text-muted-foreground">{part.type}</div>
      <Code>{json(part.detail)}</Code>
    </div>
  )
}

function SentTab({ request }: { request: RecordedRequest }) {
  const { settings, messages, tools } = describeCall(request.call)
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Settings</h3>
        {settings.length === 0 ? (
          <p className="text-muted-foreground">The provider’s defaults.</p>
        ) : (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
            {settings.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="selectable font-mono break-all">{json(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">
          Messages ({messages.length})
          {sendsWholeChat(request.label) && (
            <span className="font-normal"> · every reply sends the whole chat again</span>
          )}
        </h3>
        {messages.map((message, i) => (
          <div key={i} className="flex flex-col gap-1 rounded-lg border px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              {message.role}
              {message.breakpoint && <Breakpoint />}
            </div>
            {message.parts.map((part, j) => (
              <Part key={j} part={part} />
            ))}
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Tools ({tools.length})</h3>
        {tools.length === 0 && <p className="text-muted-foreground">None. The model can only write.</p>}
        {tools.map((tool) => (
          <details key={tool.name} className="rounded-lg border px-3 py-2">
            <summary className="cursor-default">
              <span className="font-mono">{tool.name}</span>
              {tool.description && <span className="text-muted-foreground"> · {tool.description}</span>}
            </summary>
            {tool.schema !== undefined && <Code>{json(tool.schema)}</Code>}
          </details>
        ))}
      </section>
    </div>
  )
}

/** What a transcription was sent: the audio, by its size, and any options. */
function TranscriptionSentTab({ request }: { request: RecordedRequest }) {
  const { audio, settings } = describeTranscription(request)
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Audio</h3>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
          {[
            ['File', audio.name],
            ['Type', audio.mediaType],
            ['Size', audio.size],
          ].map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="selectable font-mono break-all">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground">
          The file itself, not a prompt: a transcription model hears the audio and writes down the words.
        </p>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-muted-foreground">Settings</h3>
        {settings.length === 0 ? (
          <p className="text-muted-foreground">The provider’s defaults.</p>
        ) : (
          <Code>{json(Object.fromEntries(settings))}</Code>
        )}
      </section>
    </div>
  )
}

/** What a transcription sent back: the text, the language it heard, and each segment's timing. */
function TranscriptTab({ request }: { request: RecordedRequest }) {
  const { transcript } = describeTranscription(request)
  if (!transcript) return <p className="text-muted-foreground">Nothing has come back yet.</p>
  const facts = [
    transcript.language && `Heard ${transcript.language}`,
    transcript.seconds !== null && `${formatDuration(transcript.seconds)} of audio`,
    transcript.segments.length > 0 &&
      `${transcript.segments.length} ${transcript.segments.length === 1 ? 'segment' : 'segments'}`,
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">{facts.join(' · ')}</p>
      <div className="selectable rounded-lg border px-3 py-2 whitespace-pre-wrap">
        {transcript.text || <span className="text-muted-foreground">No words.</span>}
      </div>
      {transcript.segments.length > 0 && (
        <table className="w-full text-xs">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="w-28 pr-3 font-normal">When</th>
              <th className="font-normal">Said</th>
            </tr>
          </thead>
          <tbody>
            {transcript.segments.map((segment, i) => (
              <tr key={i} className="align-top">
                <td className="pr-3 text-muted-foreground tabular-nums">
                  {formatDuration(segment.start)}–{formatDuration(segment.end)}
                </td>
                <td className="selectable">{segment.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

const CHANGES: Record<DiffRow['change'], string> = {
  same: 'border-l-transparent',
  added: 'border-l-success',
  removed: 'border-l-destructive/60 text-muted-foreground',
}

/** The first line of a message's first part, to name it while it's folded. */
function preview(row: DiffRow): string {
  const [first] = row.parts
  if (!first) return ''
  return 'text' in first ? (first.text.trim().split('\n')[0] ?? '') : `[${first.type}]`
}

/** Where the start stops matching the last request, and how far its cache can be read. */
function Marker({ row, reachInMatch }: { row: DiffRow; reachInMatch: boolean }) {
  if (!row.matchEnds && !row.cacheReach) return null
  const text =
    row.matchEnds && row.cacheReach
      ? 'Same as the last request up to here, and its cache breakpoint was here, so everything above can be read from the cache.'
      : row.cacheReach
        ? 'The last request’s cache breakpoint: everything above can be read from the cache.'
        : `Same as the last request up to here.${reachInMatch ? '' : ' It marked no cache breakpoint in this part, so a cache read depends on the provider.'}`
  return (
    <div className="flex items-center gap-2 py-1 text-2xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      <span className="max-w-md text-center">{text}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}

type Loaded = RecordedRequest | null | undefined

/** Another recorded request in full: undefined while it loads, null once it's no longer kept. */
function useRecorded(id: string | null): Loaded {
  const [fetched, setFetched] = useState<{ id: string; request: Loaded }>({ id: '', request: undefined })
  useEffect(() => {
    if (!id) return
    let current = true
    void api.inspector.get(id).then((loaded) => current && setFetched({ id, request: loaded }))
    return () => {
      current = false
    }
  }, [id])
  return fetched.id === id ? fetched.request : undefined
}

function DiffTab({ request }: { request: RecordedRequest }) {
  const requests = useStore((s) => s.requests)
  const previousId = previousRequest(requests, request.id)?.id ?? null
  const previous = useRecorded(previousId)
  const diff = useMemo(() => (previous ? diffPrompts(previous, request) : null), [previous, request])

  if (!sendsWholeChat(request.label)) {
    return (
      <p className="text-muted-foreground">
        A {REQUEST_KINDS[request.label.kind].toLowerCase()} sends a prompt of its own, not the chat, so there’s nothing
        to compare.
      </p>
    )
  }
  const replay = request.label.kind === 'replay'
  if (replay && !previousId) return <p className="text-muted-foreground">The request this replays is no longer kept.</p>
  if (!previousId) {
    return (
      <p className="text-muted-foreground">
        This is the first request recorded for this chat, so there’s nothing to compare it with yet. Send another
        message and look at its request.
      </p>
    )
  }
  if (previous === null) {
    return (
      <p className="text-muted-foreground">
        {replay ? 'The request this replays' : 'The last request in this chat'} is no longer kept.
      </p>
    )
  }
  if (!previous || !diff) return null

  const messages = (n: number): string => (n === 1 ? '1 message' : `${n} messages`)
  const reachInMatch = diff.rows.some((r) => r.cacheReach)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p>
          Compared with the {REQUEST_KINDS[previous.label.kind].toLowerCase()} at {clock(previous.startedAt)}
          {replay ? ', which this replays' : ''}.{' '}
          {diff.matching > 0 ? `The first ${messages(diff.matching)} are the same.` : 'Nothing matches from the start.'}{' '}
          {messages(diff.added)} added, {diff.removed} removed.
        </p>
        <p className="text-xs text-muted-foreground">
          The system prompt counts as a message. The cache can only read the start that matches, up to the last
          request’s breakpoint, and only while the cache lasts and past the minimum length: Prompt cache above says what
          it did.
        </p>
        {diff.modelChanged && (
          <p className="text-xs">A different model. Each model has its own cache, so nothing is read back.</p>
        )}
        {(diff.tools.added.length > 0 || diff.tools.removed.length > 0) && (
          <p className="text-xs">
            Tools changed{diff.tools.added.length > 0 && `, added ${diff.tools.added.join(', ')}`}
            {diff.tools.removed.length > 0 && `, removed ${diff.tools.removed.join(', ')}`}. Tools come before the
            system prompt, so nothing after them matches.
          </p>
        )}
        {diff.settings.map((s) => (
          <p key={s.key} className="font-mono text-xs">
            {s.key}: {json(s.before) ?? 'unset'} → {json(s.after) ?? 'unset'}
          </p>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {diff.rows.map((row, i) => (
          <div key={i}>
            <details
              open={row.change === 'added'}
              className={cn('rounded-lg border border-l-2 px-3 py-1.5', CHANGES[row.change])}
            >
              <summary className="flex cursor-default items-center gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">{row.role}</span>
                {row.change !== 'same' && <span className="text-2xs text-muted-foreground">{row.change}</span>}
                {row.breakpoint && <Breakpoint />}
                <span className={cn('truncate', row.change === 'removed' && 'line-through')}>{preview(row)}</span>
              </summary>
              <div className="flex flex-col gap-1 pt-1">
                {row.parts.map((part, j) => (
                  <Part key={j} part={part} />
                ))}
              </div>
            </details>
            <Marker row={row} reachInMatch={reachInMatch} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** One side of Compare: a request's model, timings, usage, reply and thinking. */
function ReplyColumn({ heading, request }: { heading: string; request: RecordedRequest }) {
  const models = useStore((s) => s.models)
  const { firstWords, total } = requestTimings(request)
  const { text, reasoning } = replyOf(request)
  const { usage } = request
  const facts = [
    ['First words', firstWords !== null ? ms(firstWords) : '…'],
    ['Total', total !== null ? ms(total) : '…'],
    ['Tokens in', usage ? count(usage.inputTokens) : '…'],
    ['Tokens out', usage ? count(usage.outputTokens) : '…'],
    ['Thinking', usage?.reasoningTokens ? count(usage.reasoningTokens) : usage ? 'None' : '…'],
    ['Used', (usage && usageLabel(usage)) ?? '…'],
  ]
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div>
        <div className="font-medium">{heading}</div>
        <div className="text-xs text-muted-foreground">{modelName(models, request.model)}</div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </Fragment>
        ))}
      </dl>
      {request.error && <FieldError>{request.error}</FieldError>}
      {reasoning && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Thinking</summary>
          <p className="selectable mt-1 whitespace-pre-wrap text-muted-foreground">{reasoning}</p>
        </details>
      )}
      <div className="selectable rounded-lg border px-3 py-2 whitespace-pre-wrap">{text || '…'}</div>
    </div>
  )
}

/** A replay's reply beside the reply of the request it replays. */
function CompareTab({ request }: { request: RecordedRequest }) {
  const original = useRecorded(request.label.replays ?? null)
  if (original === null) return <p className="text-muted-foreground">The request this replays is no longer kept.</p>
  if (!original) return null
  return (
    <div className="grid grid-cols-2 gap-4">
      <ReplyColumn heading={`Original, ${clock(original.startedAt)}`} request={original} />
      <ReplyColumn heading="Replay" request={request} />
    </div>
  )
}

function WireTab({ request }: { request: RecordedRequest }) {
  const body = useMemo(() => (request.body === undefined ? null : json(request.body)), [request.body])
  if (body === null) return <p className="text-muted-foreground">This provider didn’t report the body it sent.</p>
  return (
    <div className="flex flex-col gap-1.5">
      {providerKind(request.model.providerId) === 'claude-code' && (
        <p className="text-muted-foreground">
          Claude Code runs the model through its own app, so this is what we hand it: a system prompt and one message,
          with the earlier turns wrapped inside it. What Claude Code sends Anthropic isn’t ours to see.
        </p>
      )}
      <div className="flex justify-end">
        <CopyButton text={body} label="Copy body" />
      </div>
      <Code>{body}</Code>
    </div>
  )
}

function StreamTab({ request }: { request: RecordedRequest }) {
  const rows = streamRows(request)
  if (rows.length === 0) return <p className="text-muted-foreground">Nothing has come back yet.</p>
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-muted-foreground">
        <tr>
          <th className="w-16 pr-3 text-right font-normal">At</th>
          <th className="w-36 pr-3 font-normal">Part</th>
          <th className="font-normal">What it carried</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {rows.map((row, i) => (
          <tr key={i} className="align-top">
            <td className="pr-3 text-right text-muted-foreground tabular-nums">{row.at}</td>
            <td className="pr-3">{row.type}</td>
            <td className="selectable break-all whitespace-pre-wrap">
              {row.text !== undefined && <span className="rounded-sm bg-muted">{row.text}</span>}
              {row.detail && <span className="text-muted-foreground">{JSON.stringify(row.detail)}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function RequestDetail({ request }: { request: RecordedRequest }) {
  const isReplay = request.label.kind === 'replay'
  const transcription = request.label.kind === 'transcription'
  // A replay opens on how its reply compares; only a replay has that tab.
  const [tab, setTab] = useState<Tab>(isReplay ? 'compare' : 'sent')
  const tabs = TABS.filter((t) =>
    transcription ? TRANSCRIPTION_TABS.includes(t.id) : t.id !== 'transcript' && (t.id !== 'compare' || isReplay),
  )
  const { run } = request.label
  const [replaying, setReplaying] = useState(false)
  const [kept, setKept] = useState(false)
  const keep = (): void => {
    setKept(true)
    api.inspector.keepReplay(request.id).then(
      () => toast('Kept as another version of the reply. ‹ › beside it in the chat switches between them.'),
      (error: Error) => {
        setKept(false)
        toast.error(error.message)
      },
    )
  }
  const models = useStore((s) => s.models)
  const providerName = useStore((s) => s.providers.find((p) => p.id === request.model.providerId)?.name)
  const logo = useProviderLogo(request.model.providerId)
  const { firstWords, total, tokensPerSecond } = requestTimings(request)
  const { usage, connection } = request
  const cost = usageLabel(usage ?? null)
  const thinking = requestThinking(request.call, request.body)
  const audioSeconds = usage?.audioSeconds
  const facts = transcription
    ? [
        total !== null && { label: 'Total', value: ms(total) },
        {
          label: 'Audio',
          value: audioSeconds ? formatDuration(audioSeconds) : 'Unknown',
          hint: 'How long the audio is',
        },
        usage && cost && { label: 'Used', value: cost, hint: describeUsage(usage) },
      ]
    : [
        // What the wait for the first words was made of (12.15): the connection, then the provider.
        connection?.connecting !== undefined && {
          label: 'Connecting',
          value: connection.connecting === null ? 'Already open' : ms(connection.connecting),
          hint:
            connection.connecting === null
              ? 'It used a connection that was open already: pockagent opens one when the window opens, and keeps it a minute'
              : 'Opening a connection to the provider: looking up its address (DNS), connecting (TCP) and agreeing on encryption (TLS)',
        },
        connection?.answered !== undefined && {
          label: 'Answer began',
          value: ms(connection.answered),
          hint: 'When the provider began its answer (its headers): it has the request. Until the first words it queues it, reads the prompt and, for a model that thinks, thinks',
        },
        firstWords !== null && {
          label: 'First words',
          value: ms(firstWords),
          hint: 'How long until the reply started',
        },
        total !== null && { label: 'Total', value: ms(total) },
        tokensPerSecond !== null && {
          label: 'Speed',
          value: `${Math.round(tokensPerSecond)} tokens/s`,
          hint: 'Output tokens a second, once words were arriving',
        },
        usage && { label: 'Tokens in', value: count(usage.inputTokens), hint: 'Everything sent, cached or not' },
        usage?.inputTokens &&
          request.estimate !== undefined && {
            label: 'Our estimate',
            value: estimateLabel(request.estimate, usage.inputTokens),
            hint: 'What pockagent guessed for the same request, at about four characters a token. It runs low on code and other languages. Claude Code counts its own prompt too, so its requests come out higher than the guess.',
          },
        usage && {
          label: 'Prompt cache',
          value: [cacheLabel(usage), cacheDiagnosisText(request.cacheDiagnosis)].filter(Boolean).join(' · '),
          hint: 'Tokens in read from the cache (sent before, and cheaper) and written to it (for the next request, and a little dearer). Anthropic caches nothing shorter than its minimum, 512 to 4,096 tokens by model. While recording, Anthropic also compares each reply’s request with the last one in the chat and says what changed first, which is why it missed.',
        },
        usage && { label: 'Tokens out', value: count(usage.outputTokens) },
        thinking && {
          label: 'Thinking',
          value: thinking,
          hint: 'The level this request asked for, and what the provider was sent once the AI SDK put it in its own words. A model without the level gets the nearest one below.',
        },
        usage && cost && { label: 'Used', value: cost, hint: describeUsage(usage) },
      ]
  const shown = facts.filter((fact): fact is { label: string; value: string; hint?: string } => !!fact)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium">
            {REQUEST_KINDS[request.label.kind]} · {modelName(models, request.model)}
          </div>
          {/* Its provider by name and logo, and the model's id as the API knows it (12.21). */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ProviderLogo logo={logo} className="size-3" />
            {providerName ?? request.model.providerId} · <span className="font-mono">{request.model.modelId}</span> ·{' '}
            {clock(request.startedAt)}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isReplay && run && request.duration === undefined && (
            <Button size="xs" variant="outline" onClick={() => reportErrors(api.inspector.stopReplay(run))}>
              Stop
            </Button>
          )}
          {isReplay && request.duration !== undefined && !request.error && (
            <Button
              size="xs"
              variant="outline"
              disabled={kept}
              title="Save this reply in the chat, beside the one it replays, as another version"
              onClick={keep}
            >
              {kept ? 'Kept' : 'Keep as reply'}
            </Button>
          )}
          {canReplay(request.label) && !replaying && (
            <Button
              size="xs"
              variant="outline"
              title="Send this request again with another model, reasoning level or system prompt"
              onClick={() => setReplaying(true)}
            >
              Replay…
            </Button>
          )}
          <CopyButton text={() => json(request)} label="Copy as JSON" bordered />
        </div>
      </div>
      {replaying && <ReplayForm request={request} onClose={() => setReplaying(false)} />}
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {shown.map((fact) => (
            <div key={fact.label} title={fact.hint}>
              <div className="text-2xs text-muted-foreground">{fact.label}</div>
              <div className="tabular-nums">{fact.value}</div>
            </div>
          ))}
        </div>
      )}
      {request.error && <ErrorBox>{request.error}</ErrorBox>}
      {/* Tabs that look like the app's other choices (Segmented), not a row of plain words (12.21).
          One stop for Tab, and ← → move between them, as tabs do. */}
      <div
        role="tablist"
        aria-label="What to show"
        className="flex w-fit gap-0.5 rounded-lg bg-muted p-0.5"
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
          if (!by) return
          e.preventDefault()
          const at = tabs.findIndex((t) => t.id === tab)
          const next = tabs[Math.min(tabs.length - 1, Math.max(0, at + by))]!
          setTab(next.id)
          document.getElementById(`inspector-tab-${next.id}`)?.focus()
        }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`inspector-tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="inspector-tab-panel"
            tabIndex={tab === t.id ? 0 : -1}
            title={t.hint}
            className={cn(
              'rounded-md px-3 py-1 text-xs',
              tab === t.id
                ? 'bg-card font-medium text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="inspector-tab-panel" role="tabpanel" aria-labelledby={`inspector-tab-${tab}`}>
        {tab === 'sent' && (transcription ? <TranscriptionSentTab request={request} /> : <SentTab request={request} />)}
        {tab === 'transcript' && <TranscriptTab request={request} />}
        {tab === 'diff' && <DiffTab request={request} />}
        {tab === 'compare' && <CompareTab request={request} />}
        {tab === 'wire' && <WireTab request={request} />}
        {tab === 'stream' && <StreamTab request={request} />}
      </div>
    </div>
  )
}

/** A page with nothing to list yet: the way back, and a message in the middle. */
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col p-2">
      <BackToChat className="px-2.5 py-1.5" />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">{children}</div>
    </div>
  )
}

function RecordingOff() {
  return (
    <Empty>
      <EmptyState
        icon={ScanSearchIcon}
        title="Record requests is off"
        hint="Turn it on, then send a message to see exactly what goes to the model and what comes back. Requests stay in memory and are forgotten when you quit."
        action={
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={false}
              onCheckedChange={(recordRequests) => void api.settings.update({ recordRequests })}
            />
            Record requests
          </label>
        }
      />
    </Empty>
  )
}

export function InspectorView() {
  const requests = useStore((s) => s.requests)
  const inspectedId = useStore((s) => s.inspectedRequestId)
  const inspected = useStore((s) => s.inspectedRequest)
  const unrecorded = useStore((s) => s.unrecordedReply)
  const recording = useRecording()
  // Nothing recorded stays in the UI once the inspector closes.
  useEffect(() => () => useStore.getState().forgetRequests(), [])
  if (!recording && requests.length === 0) return <RecordingOff />
  if (requests.length === 0) {
    return (
      <Empty>
        <EmptyState
          icon={ScanSearchIcon}
          title="Nothing recorded yet"
          hint="Send a message, and its request shows up here."
        />
      </Empty>
    )
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex w-72 shrink-0 flex-col gap-0.5 overflow-y-auto border-r p-2">
        <BackToChat className="px-2.5 py-1.5" />
        {[...requests].reverse().map((request) => (
          <RequestRow key={request.id} request={request} selected={request.id === inspectedId} />
        ))}
      </div>
      {unrecorded ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground">
          <p className="max-w-sm">
            This reply wasn’t recorded: it came before Record requests was on or the app last started, or more than 50
            requests ago. Pick another request on the left.
          </p>
        </div>
      ) : (
        inspected && <RequestDetail key={inspected.id} request={inspected} />
      )}
    </div>
  )
}
