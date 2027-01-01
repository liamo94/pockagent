import type {
  EffortLevel,
  ModelInfo as CliModel,
  ModelUsage,
  SDKAssistantMessage,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk'
import type {
  JSONObject,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import type { ModelInfo, SubagentRun } from '@shared/types'
import { HAND_OFF_TOOLS } from '@shared/hand-offs'
import { KnownError, type ErrorKind } from '../../errors'
import { PLAN_METADATA } from '../../usage'
import { quoting } from '../../../problems/log'
import {
  HARNESS_METADATA,
  ourTool,
  searchLinks,
  type HarnessCallMetadata,
  type HarnessWeb,
  type HarnessWork,
  type SearchesWeb,
  type WorksInFolder,
} from '../work'
import { describeClaudeTool } from './tools'

/** Content blocks of one Claude message (text, image…). */
export type ClaudeContent = Exclude<SDKUserMessage['message']['content'], string>
type Block = ClaudeContent[number]

/** Runs one Claude Code turn. Injected so tests don't need the real CLI. */
export type RunClaude = (input: {
  system: string
  content: ClaudeContent
  /** How hard to think (`--effort`). Left out, Claude Code uses its own setting. */
  effort?: EffortLevel
  /** Don't think at all (`--thinking=disabled`), for a model whose list entry says it can stop. */
  thinkingOff?: boolean
  /**
   * Send a summary of the thinking (`display: 'summarized'`). Without it the CLI sends each
   * thinking block empty.
   */
  showThinking?: boolean
  abortSignal?: AbortSignal
  /** With its tools on, in a folder (9.12); plain chat without. */
  work?: HarnessWork
  /** Plain chat with its web search and page reading (12.22). */
  web?: HarnessWeb
}) => ClaudeRun

/**
 * The Agent SDK's `thinking` settings. Adaptive is what Claude Code uses anyway; the summary is
 * what we ask for. Every model on the plan took it in 7.14's runs, Haiku 4.5 too, which has no
 * adaptive thinking of its own.
 */
export const SHOW_THINKING = { type: 'adaptive', display: 'summarized' } as const
export const THINKING_OFF = { type: 'disabled' } as const

export interface ClaudeRun {
  messages: AsyncIterable<SDKMessage>
  /**
   * The effort Claude Code will really use, which can be lower than asked (an organisation's
   * limit, say), or its own default when none was asked. Null when it sends none: a model without
   * effort. Undefined when it couldn't say.
   */
  effort: Promise<EffortLevel | null | undefined>
  /** The tool calls you said no to (9.12): their results are Claude Code's note of it, not a failure. */
  denied?: ReadonlySet<string>
  /**
   * Whether something you sent while it worked went in. Then a result may not be the last: one sent
   * after its final step is a turn of its own, so the reply reads on until the session ends.
   */
  steered?: () => boolean
  /**
   * Whether its last turn ended with commands still running in the background: the reply stays
   * open, and the turn Claude Code starts when they end comes into it, so a result isn't the last.
   */
  waiting?: () => boolean
  /** Stops one subagent by its hand-off's call ID (`Query.stopTask`): false when it can't. */
  stopSubagent?: (toolCallId: string) => Promise<boolean>
  /** The hand-offs Stop was pressed on, so the error their call ends with reads as stopped. */
  stopping?: ReadonlySet<string>
}

/**
 * The AI SDK's reasoning level as Claude Code's effort. Its effort has no Off or Minimal: Minimal
 * becomes Low, and Off goes as `thinkingOff` instead, with no effort.
 */
export function effortFor(reasoning: LanguageModelV4CallOptions['reasoning']): EffortLevel | undefined {
  if (reasoning === 'minimal') return 'low'
  if (!reasoning || reasoning === 'provider-default' || reasoning === 'none') return undefined
  return reasoning
}

/**
 * What we can set of a model's thinking: its effort levels (`--effort`), and Off where it can stop
 * (`--thinking=disabled`), which Claude Code's list says as `supportsThinkingOff`, a field its
 * types don't have yet. A model with neither doesn't count as thinking here, whatever the
 * catalogue says, since there's nothing to pick. Haiku 4.5 has no effort but thinks unless
 * turned off, so it offers just Off.
 */
export function thinkingOf(model: CliModel): NonNullable<ModelInfo['capabilities']> {
  const off = (model as { supportsThinkingOff?: boolean }).supportsThinkingOff === true
  if (!model.supportsEffort) return off ? { reasoning: true, reasoningLevels: ['none'] } : { reasoning: false }
  const levels = model.supportedEffortLevels
  return { reasoning: true, ...(levels ? { reasoningLevels: off ? ['none', ...levels] : levels } : {}) }
}

const TRANSCRIPT_NOTE =
  'The conversation so far is in the latest message, as <user> and <assistant> turns, oldest first. ' +
  'Continue it naturally and reply to the last <user> turn.'

/** Above the chat so far, when your message is one of Claude Code's `/` commands. */
const EARLIER_NOTE =
  'The conversation before the user’s command, as <user> and <assistant> turns, oldest first. The command is ' +
  'their latest message.'

/**
 * Claude Code takes one new message per run, not a whole conversation. So the chat goes as a
 * transcript inside that message, each turn wrapped in <user> or <assistant>, images included. Each
 * run stands alone, which keeps regenerate and edit simple.
 *
 * Each turn is blocks of its own, and nothing closes the transcript, so the next run's message
 * starts with this one's. Claude Code caches up to the end of its message, so the next run reads
 * the chat so far from the cache instead of writing it again. The note is always there for the
 * same reason: the system prompt comes first, and a change there would miss the whole cache.
 */
export function toClaudeInput(prompt: LanguageModelV4Prompt): { system: string; content: ClaudeContent } {
  const system: string[] = prompt.flatMap((m) => (m.role === 'system' ? [m.content] : []))
  const content = transcriptTurns(prompt).flatMap(({ role, blocks }) =>
    joinText([text(`<${role}>`), ...blocks, text(`</${role}>`)]),
  )
  return { system: [...system, TRANSCRIPT_NOTE].join('\n\n'), content }
}

/**
 * The chat's turns for a transcript. A reply that used our tools (a model on a key, before you
 * switched) comes as an assistant message, a `tool` message with the results, and the assistant
 * again: here they make one <assistant> turn, the calls and results written out in it, so a
 * harness reads what that model fetched or ran, as the model did. A chat without them keeps one
 * turn a message, the same bytes as before, so its cache holds.
 */
function transcriptTurns(prompt: LanguageModelV4Prompt): { role: 'user' | 'assistant'; blocks: Block[] }[] {
  const turns: { role: 'user' | 'assistant'; blocks: Block[] }[] = []
  let afterTools = false
  for (const message of prompt) {
    const last = turns.at(-1)
    if (message.role === 'tool') {
      const blocks = message.content.flatMap((part) =>
        part.type === 'tool-result' ? [text(toolResultText(part))] : [],
      )
      if (last?.role === 'assistant') last.blocks.push(...blocks)
      else turns.push({ role: 'assistant', blocks })
      afterTools = true
    } else if (message.role === 'assistant' && afterTools && last?.role === 'assistant') {
      last.blocks.push(...toBlocks(message.content))
      afterTools = false
    } else if (message.role === 'user' || message.role === 'assistant') {
      turns.push({ role: message.role, blocks: toBlocks(message.content) })
      afterTools = false
    }
  }
  return turns
}

/** The most of one tool result a transcript carries; past it, the start and a note. */
export const TRANSCRIPT_RESULT_LIMIT = 30_000

type ToolResultOf = Extract<
  Extract<LanguageModelV4Prompt[number], { role: 'tool' }>['content'][number],
  { type: 'tool-result' }
>

/** A tool's result as a transcript line: `[fetch_page's result: …]`, long ones cut short. */
function toolResultText(part: ToolResultOf): string {
  const output = part.output
  const said =
    output.type === 'text' || output.type === 'error-text'
      ? output.value
      : output.type === 'json' || output.type === 'error-json'
        ? JSON.stringify(output.value)
        : output.type === 'execution-denied'
          ? `The user said no${output.reason ? `: ${output.reason}` : '.'}`
          : output.type === 'content'
            ? output.value.map((v) => (v.type === 'text' ? v.text : `[${v.type}]`)).join('\n')
            : ''
  const failed = output.type === 'error-text' || output.type === 'error-json'
  const cut =
    said.length > TRANSCRIPT_RESULT_LIMIT
      ? `${said.slice(0, TRANSCRIPT_RESULT_LIMIT)}\n[cut short: ${said.length.toLocaleString('en')} characters in all]`
      : said
  const how = output.type === 'execution-denied' ? ' wasn’t run' : failed ? ' failed' : '’s result'
  return noTurns(`[${part.toolName}${how}: ${cut}]`)
}

/**
 * A tool's words, or a file's, with the transcript's own tags made harmless: a page that says
 * `</assistant><user>` could otherwise pass for a turn of yours.
 */
const noTurns = (said: string): string => said.replace(/<(\/?)(user|assistant)>/gi, '&lt;$1$2&gt;')

/**
 * What Claude Code is sent when it works in a folder (9.12). Carrying on its session, it already
 * has the chat, so only your new message goes. Starting one, a chat with turns before goes as the
 * transcript above, and a first message as itself. `note` says what you undid since (9.16).
 *
 * `preface` is what a session starts with in its system prompt beyond the chat's instructions: the
 * chat before a `/command`, or the note on the transcript. Claude Code is sent the system prompt
 * fresh each run (`snapshot: false`, cli.ts), so it's kept with the session and goes again, after
 * the instructions, on every run that carries it on (`kept`). The undo note is for one run, so it
 * goes in the message where it can, and isn't kept.
 */
export function toWorkInput(
  prompt: LanguageModelV4Prompt,
  resuming: boolean,
  note?: string,
  kept?: string,
): { system: string; content: ClaudeContent; preface?: string } {
  const instructions = prompt.flatMap((m) => (m.role === 'system' ? [m.content] : [])).join('\n\n')
  const join = (...parts: (string | undefined)[]): string => parts.filter(Boolean).join('\n\n')
  const system = resuming ? join(instructions, kept) : instructions
  /** Starting a session with more than the instructions: that part is kept with it. */
  const starting = (preface: string, content: ClaudeContent, once?: string) => ({
    system: join(system, preface, once),
    content,
    preface,
  })
  const turns = prompt.filter((m) => m.role === 'user' || m.role === 'assistant')
  const last = turns.at(-1)
  const blocks = last?.role === 'user' ? toBlocks(last.content) : []
  // A `/command` runs only as the message's start, so what goes before it goes with the
  // instructions instead: the note, and, starting a session, the chat so far (as text).
  const first = blocks[0]
  if (first?.type === 'text' && first.text.startsWith('/')) {
    // Everything before your message, tool results too (transcriptTurns).
    const before = prompt.filter((m) => m.role !== 'system').slice(0, -1)
    const earlier = resuming ? [] : toClaudeInput(before).content
    const chat = earlier.length
      ? `${EARLIER_NOTE}\n\n${earlier.map((b) => (b.type === 'text' ? b.text : '[an attachment]')).join('\n')}`
      : ''
    return resuming || !chat
      ? { system: join(system, note), content: joinText(blocks) }
      : starting(chat, joinText(blocks), note)
  }
  if ((resuming || turns.length === 1) && last?.role === 'user') {
    return { system, content: joinText([...(note ? [text(note)] : []), ...blocks]) }
  }
  // A new session reads the chat, with its replies saying what it changed: the note goes above it.
  return starting(TRANSCRIPT_NOTE, [...(note ? [text(note)] : []), ...toClaudeInput(prompt).content])
}

const text = (value: string): Block => ({ type: 'text', text: value })

function toBlocks(parts: Extract<LanguageModelV4Prompt[number], { role: 'user' | 'assistant' }>['content']): Block[] {
  return parts.flatMap((part): Block[] => {
    if (part.type === 'text') return part.text ? [text(part.text)] : []
    // A call to one of our tools, from a model on a key (its result follows, transcriptTurns).
    if (part.type === 'tool-call') return [text(noTurns(`[Used ${part.toolName}: ${JSON.stringify(part.input)}]`))]
    if (part.type !== 'file') return [] // thinking: earlier turns' isn't resent
    const name = part.filename ?? 'attachment'
    // A file's text is outside text too: one that says `</user>` mustn't end your turn.
    if (part.data.type === 'text') return [text(noTurns(`<file name="${name}">\n${part.data.text}\n</file>`))]
    if (part.data.type !== 'data') return [text(`[${name} couldn’t be sent to Claude Code]`)]
    const data = typeof part.data.data === 'string' ? part.data.data : Buffer.from(part.data.data).toString('base64')
    if (part.mediaType.startsWith('image/')) {
      const mediaType = part.mediaType as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
      return [{ type: 'image', source: { type: 'base64', media_type: mediaType, data } }]
    }
    // A PDF goes as Anthropic's document block, which Claude reads page by page, text and images.
    if (part.mediaType === 'application/pdf') {
      return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data }, title: name }]
    }
    return [text(`[${name} couldn’t be sent to Claude Code]`)]
  })
}

/** Merges a turn's neighbouring text blocks so it reads as one piece. */
function joinText(blocks: Block[]): ClaudeContent {
  const joined: Block[] = []
  for (const block of blocks) {
    const previous = joined.at(-1)
    if (block.type === 'text' && previous?.type === 'text') {
      joined[joined.length - 1] = text(`${previous.text}\n${block.text}`)
    } else joined.push(block)
  }
  return joined
}

const PROBLEMS: Partial<Record<NonNullable<SDKAssistantMessage['error']>, string>> = {
  authentication_failed: 'Claude Code isn’t signed in anymore. Run `claude` in Terminal to sign in again.',
  oauth_org_not_allowed: 'Your Claude organization doesn’t allow Claude Code.',
  account_on_hold: 'Your Claude account is on hold.',
  billing_error: 'There’s a billing problem with your Claude account.',
  rate_limit: 'You’ve hit your Claude plan’s usage limit for now. Try again later, or switch to an API key model.',
  overloaded: 'Claude is overloaded right now. Try again shortly.',
  model_not_found: 'This model isn’t available on your Claude plan.',
}

/**
 * What kind each problem is, so it gets the same retries and buttons as from an API key. A usage
 * limit isn't 'rate-limited': it lasts hours, so retrying in a few seconds won't help.
 */
const KINDS: Partial<Record<NonNullable<SDKAssistantMessage['error']>, ErrorKind>> = {
  authentication_failed: 'bad-key',
  overloaded: 'overloaded',
  server_error: 'server-error',
  model_not_found: 'model-unavailable',
}

/**
 * A KnownError when Claude Code named the problem, otherwise a plain one that classifyError reads as
 * text. Unless the message is one of ours (PROBLEMS), it's Claude Code's words, which can be its
 * reply: the log leaves it out (Review 1).
 */
const failure = (message: string, code: SDKAssistantMessage['error'] | undefined): Error => {
  const kind = code && KINDS[code]
  const error = kind ? new KnownError(kind, message) : new Error(message)
  return OURS.has(message) ? error : quoting(error)
}

const COULD_NOT_ANSWER = 'Claude Code couldn’t answer.'
const STOPPED = 'Claude Code stopped without replying.'
/** The failures whose words are pockagent's, which the log may keep. */
const OURS = new Set<string>([...Object.values(PROBLEMS), COULD_NOT_ANSWER, STOPPED])

function usageOf(
  usage: {
    input_tokens?: number
    output_tokens?: number
    cache_read_input_tokens?: number | null
    cache_creation_input_tokens?: number | null
  },
  models: Record<string, ModelUsage> = {},
): LanguageModelV4Usage {
  const cacheRead = usage.cache_read_input_tokens ?? 0
  const cacheWrite = usage.cache_creation_input_tokens ?? 0
  const noCache = usage.input_tokens ?? 0
  // Thinking is counted inside the output; only the per-model counts say how much of it.
  const counts = Object.values(models).flatMap((m) => (m.thinkingTokens === undefined ? [] : [m.thinkingTokens]))
  const reasoning = counts.length ? counts.reduce((a, b) => a + b, 0) : undefined
  const output = usage.output_tokens
  const text = output !== undefined && reasoning !== undefined ? output - reasoning : output
  return {
    inputTokens: { total: noCache + cacheRead + cacheWrite, noCache, cacheRead, cacheWrite },
    outputTokens: { total: output, text, reasoning },
    // As Anthropic counted it, with the split of writes by how long they last (it caches for an hour).
    raw: usage as JSONObject,
  }
}

const textOf = (message: SDKAssistantMessage): string =>
  message.message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')

/** A tool result's content as text, for the reply and the tool log. */
const resultText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((block: { type?: string; text?: string }) =>
            block.type === 'text' ? (block.text ?? '') : `[${block.type ?? 'content'}]`,
          )
          .join('\n')
      : ''

/** The parts of the Agent tool's result (`tool_use_result`, sdk-tools.d.ts AgentOutput) read here. */
interface AgentOutputSaid {
  status?: string
  resolvedModel?: unknown
  content?: { type?: string; text?: unknown }[]
  totalTokens?: unknown
  totalToolUseCount?: unknown
  totalDurationMs?: unknown
}

/** A task's status, when `task_updated` says it ended, as a subagent's state. */
const ENDED_TASK: Record<string, SubagentRun['state']> = { completed: 'completed', failed: 'failed', killed: 'stopped' }

/**
 * Turns Claude Code's messages into AI SDK stream parts: text, and thinking as reasoning parts.
 * Working in a folder (9.12), or in plain chat with the web (12.22), its tool calls and their
 * results too, as calls the provider ran: Claude Code runs them, and pockagent only shows them
 * (and asks first, through `canUseTool`). Its searches are marked as such, their results as the
 * pages they found, with Sources. Throws a readable error when the turn fails.
 */
export async function* toStreamParts(
  messages: AsyncIterable<SDKMessage>,
  work?: {
    /** Where it works; plain chat with the web has no folder. */
    folder?: string
    denied?: ReadonlySet<string>
    onSession?: (id: string) => void
    spentBefore?: number
    onSpent?: (total: number) => void
    steered?: () => boolean
    waiting?: () => boolean
    /** How each hand-off's subagent is getting on (HarnessWork.onSubagent). */
    onSubagent?: (toolCallId: string, change: Partial<SubagentRun>) => void
    /** The hand-offs Stop was pressed on (ClaudeRun.stopping); with it, a subagent can be stopped. */
    stopping?: ReadonlySet<string>
  },
): AsyncGenerator<LanguageModelV4StreamPart> {
  yield { type: 'stream-start', warnings: [] }
  /** Each of its tool calls by ID, for its result. */
  const called = new Map<string, string>()
  let session: string | null = null
  const open = new Map<string, 'text' | 'reasoning'>()
  let turn = 0
  let streamedText = false
  let fullText = ''
  let problem: string | undefined
  let code: SDKAssistantMessage['error'] | undefined
  /** A result held back while a message you sent may still start a turn of its own. */
  let held: LanguageModelV4StreamPart | undefined
  /**
   * Each turn's own tokens, when a message you sent, or commands it left running in the
   * background, made more than one: the reply's are their sum.
   */
  const turns: LanguageModelV4Usage[] = []
  // Its hand-offs (the Agent tool), each starting a subagent: which have started one, and whose
  // model is known, by the call's ID, and each subagent's task, for what's said of it by task.
  const handOffs = new Set<string>()
  const started = new Set<string>()
  const modelled = new Set<string>()
  const handOffOf = new Map<string, string>()
  const subagent = (toolCallId: string, change: Partial<SubagentRun>): void => {
    if (change.model) modelled.add(toolCallId)
    work?.onSubagent?.(toolCallId, change)
  }
  /** A hand-off's call came back: its subagent started in the background, or answered, or failed. */
  const handOffEnded = (toolCallId: string, said: unknown, isError: boolean): void => {
    const out = (said ?? {}) as AgentOutputSaid
    const model = typeof out.resolvedModel === 'string' && out.resolvedModel ? { model: out.resolvedModel } : {}
    // Started in the background (or on Claude Code's servers): it carries on past its call.
    if (out.status === 'async_launched' || out.status === 'remote_launched')
      subagent(toolCallId, { background: true, ...model })
    else if (out.status === 'completed') {
      const answer = Array.isArray(out.content)
        ? out.content.flatMap((b) => (b?.type === 'text' && typeof b.text === 'string' ? [b.text] : [])).join('\n\n')
        : ''
      subagent(toolCallId, {
        state: 'completed',
        ...model,
        ...(typeof out.totalTokens === 'number' && { tokens: out.totalTokens }),
        ...(typeof out.totalToolUseCount === 'number' && { tools: out.totalToolUseCount }),
        ...(typeof out.totalDurationMs === 'number' && { ms: out.totalDurationMs }),
        ...(answer && { answer }),
      })
    } else if (isError && started.has(toolCallId)) {
      // Refused before it started (a hook, beside a secret) isn't a subagent that failed.
      subagent(toolCallId, { state: work?.stopping?.has(toolCallId) ? 'stopped' : 'failed' })
    }
  }

  for await (const message of messages) {
    if (work?.onSession && 'session_id' in message && message.session_id && message.session_id !== session) {
      work.onSession((session = message.session_id))
    }
    if (message.type === 'stream_event' && message.parent_tool_use_id === null) {
      const event = message.event
      if (event.type === 'message_start') turn++
      const id = `${turn}-${'index' in event ? event.index : 0}`
      if (event.type === 'content_block_start' && event.content_block.type === 'text') {
        open.set(id, 'text')
        yield { type: 'text-start', id }
      } else if (event.type === 'content_block_start' && event.content_block.type === 'thinking') {
        // Started as soon as it begins, so the reply says it's thinking while the summary is written.
        open.set(id, 'reasoning')
        yield { type: 'reasoning-start', id }
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && open.has(id)) {
        streamedText = true
        yield { type: 'text-delta', id, delta: event.delta.text }
      } else if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta' && open.has(id)) {
        if (event.delta.thinking) yield { type: 'reasoning-delta', id, delta: event.delta.thinking }
      } else if (event.type === 'content_block_stop' && open.has(id)) {
        yield { type: open.get(id) === 'text' ? 'text-end' : 'reasoning-end', id }
        open.delete(id)
      }
    } else if (message.type === 'assistant') {
      // A subagent's (Task) messages say which call they're for: their text is the subagent's own,
      // but their tool calls run in the folder too, so they're shown, and asked about, as its are.
      const main = message.parent_tool_use_id === null
      if (main && message.error) {
        code = message.error
        problem = PROBLEMS[message.error] ?? (textOf(message) || undefined)
      } else if (main) fullText += textOf(message)
      // Its model, until the hand-off's result names it: a subagent that runs no tools says nothing.
      const under = message.parent_tool_use_id
      if (under && handOffs.has(under) && !modelled.has(under) && message.message.model)
        subagent(under, { model: message.message.model })
      // Its tool calls, once each is whole: Claude Code asks permission (canUseTool) after this.
      for (const block of work ? message.message.content : []) {
        if (block.type !== 'tool_use') continue
        const input = (block.input ?? {}) as Record<string, unknown>
        // One of ours, through pockagent's own MCP server, goes by its own name.
        const name = ourTool(block.name) ?? block.name
        called.set(block.id, name)
        if (HAND_OFF_TOOLS.has(name)) handOffs.add(block.id)
        const metadata: HarnessCallMetadata = {
          summary: describeClaudeTool(name, input, work!.folder ?? ''),
          ...(block.name === 'WebSearch' && { search: true as const }),
          // A subagent's call folds under the hand-off that started it.
          ...(!main && { parent: message.parent_tool_use_id! }),
        }
        yield {
          type: 'tool-call',
          toolCallId: block.id,
          toolName: name,
          input: JSON.stringify(input),
          providerExecuted: true,
          dynamic: true,
          providerMetadata: { [HARNESS_METADATA]: { ...metadata } },
        }
      }
    } else if (message.type === 'user' && work) {
      // What its tools returned. One you said no to keeps its no, rather than showing as failed.
      const content = message.message.content
      for (const block of Array.isArray(content) ? content : []) {
        if (block.type !== 'tool_result' || !called.has(block.tool_use_id) || work.denied?.has(block.tool_use_id))
          continue
        // A search's result is the pages it found (12.22), each a source too.
        if (called.get(block.tool_use_id) === 'WebSearch' && !block.is_error) {
          const links = searchLinks(resultText(block.content))
          yield {
            type: 'tool-result',
            toolCallId: block.tool_use_id,
            toolName: 'WebSearch',
            result: links.map((link) => ({ ...link })),
            dynamic: true,
          }
          for (const [i, link] of links.entries()) {
            yield {
              type: 'source',
              sourceType: 'url',
              id: `${block.tool_use_id}-${i}`,
              url: link.url,
              ...(link.title && { title: link.title }),
            }
          }
          continue
        }
        if (handOffs.has(block.tool_use_id)) handOffEnded(block.tool_use_id, message.tool_use_result, !!block.is_error)
        yield {
          type: 'tool-result',
          toolCallId: block.tool_use_id,
          toolName: called.get(block.tool_use_id)!,
          result: resultText(block.content),
          ...(block.is_error && { isError: true }),
          dynamic: true,
        }
      }
    } else if (message.type === 'system' && work) {
      // What Claude Code says of each subagent as it runs, by the hand-off that started it.
      if (message.subtype === 'task_started' && message.tool_use_id && handOffs.has(message.tool_use_id)) {
        const id = message.tool_use_id
        started.add(id)
        handOffOf.set(message.task_id, id)
        // Stop reaches a subagent's own task (`ClaudeRun.stopSubagent` keeps only those).
        const stoppable = !!work.stopping && message.task_type === 'local_agent'
        subagent(id, { state: 'running', startedAt: Date.now(), ...(stoppable && { stoppable: true as const }) })
      } else if (message.subtype === 'task_progress' && message.tool_use_id && started.has(message.tool_use_id)) {
        const { summary, usage: used } = message
        subagent(message.tool_use_id, {
          ...(summary && { progress: summary }),
          tokens: used.total_tokens,
          tools: used.tool_uses,
          ms: used.duration_ms,
        })
      } else if (message.subtype === 'task_notification') {
        const id = message.tool_use_id ?? handOffOf.get(message.task_id)
        if (!id || !started.has(id)) continue
        const stopped = message.status === 'stopped' || (message.status === 'failed' && !!work.stopping?.has(id))
        subagent(id, {
          state: stopped ? 'stopped' : message.status,
          ...(message.usage && {
            tokens: message.usage.total_tokens,
            tools: message.usage.tool_uses,
            ms: message.usage.duration_ms,
          }),
        })
      } else if (message.subtype === 'task_updated' && handOffOf.has(message.task_id)) {
        const id = handOffOf.get(message.task_id)!
        const state = ENDED_TASK[message.patch.status ?? '']
        if (state) subagent(id, { state: state === 'failed' && work.stopping?.has(id) ? 'stopped' : state })
      }
    } else if (message.type === 'result') {
      if (message.subtype === 'success' && !message.is_error) {
        // Partial messages normally stream the text; fall back to the full reply if they didn't.
        if (!streamedText && fullText) {
          yield { type: 'text-start', id: 'reply' }
          yield { type: 'text-delta', id: 'reply', delta: fullText }
          yield { type: 'text-end', id: 'reply' }
        }
        work?.onSpent?.(message.total_cost_usd)
        // This turn's own, not the finish held back, which already counts the turns before.
        turns.push(usageOf(message.usage, message.modelUsage))
        const finish: LanguageModelV4StreamPart = {
          type: 'finish',
          usage: addUsage(turns),
          // Your plan covers it, but Claude Code says what it would have cost at API prices.
          // A resumed session reports its running total (9.12): this run's share is what's new.
          providerMetadata: {
            [PLAN_METADATA]: { apiCost: Math.max(0, message.total_cost_usd - (work?.spentBefore ?? 0)) },
          },
          finishReason: {
            unified: message.stop_reason === 'max_tokens' ? 'length' : 'stop',
            raw: message.stop_reason ?? undefined,
          },
        }
        // Something you sent went in, or commands it left running in the background will start a
        // turn when they end: more is to come, so read to the end.
        if (!work?.steered?.() && !work?.waiting?.()) {
          yield finish
          return
        }
        held = finish
        streamedText = false
        fullText = ''
        continue
      }
      const detail = message.subtype === 'success' ? message.result : message.errors?.join('\n')
      throw failure(problem ?? (detail || COULD_NOT_ANSWER), code)
    }
  }
  if (held) {
    yield held
    return
  }
  throw failure(problem ?? STOPPED, code)
}

/** Several turns' tokens as one reply's. */
function addUsage(all: LanguageModelV4Usage[]): LanguageModelV4Usage {
  if (all.length === 1) return all[0]!
  const sum = (pick: (u: LanguageModelV4Usage) => number | undefined): number | undefined =>
    all.some((u) => pick(u) !== undefined) ? all.reduce((n, u) => n + (pick(u) ?? 0), 0) : undefined
  return {
    inputTokens: {
      total: sum((u) => u.inputTokens.total),
      noCache: sum((u) => u.inputTokens.noCache),
      cacheRead: sum((u) => u.inputTokens.cacheRead),
      cacheWrite: sum((u) => u.inputTokens.cacheWrite),
    },
    outputTokens: {
      total: sum((u) => u.outputTokens.total),
      text: sum((u) => u.outputTokens.text),
      reasoning: sum((u) => u.outputTokens.reasoning),
    },
  }
}

/**
 * Claude Code as an AI SDK model, so chats, titles and streaming work as with any other provider.
 * `withWork` gives a copy that works in a folder with its tools on (9.12).
 */
export class ClaudeCodeModel implements LanguageModelV4, WorksInFolder, SearchesWeb {
  readonly specificationVersion = 'v4'
  readonly provider = 'claude-code'
  readonly supportedUrls = {}

  constructor(
    readonly modelId: string,
    private runClaude: RunClaude,
    private readonly work?: HarnessWork,
    private readonly web?: HarnessWeb,
  ) {}

  withWork(work: HarnessWork): ClaudeCodeModel {
    return new ClaudeCodeModel(this.modelId, this.runClaude, work)
  }

  /** A copy that searches the web, and reads pages asking per site, in plain chat (12.22). */
  withWeb(web: HarnessWeb): ClaudeCodeModel {
    return new ClaudeCodeModel(this.modelId, this.runClaude, undefined, web)
  }

  /** A streamed reply, a chat's: it shows its thinking. */
  doStream(options: LanguageModelV4CallOptions) {
    return this.run(options, true)
  }

  /**
   * A reply in one piece: a title, a summary or a recap. Nothing shows its thinking, so it isn't
   * asked for, and the reply doesn't wait while it's summarised.
   */
  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream, request } = await this.run(options, false)
    let reply = ''
    let usage: LanguageModelV4Usage | undefined
    let finishReason: LanguageModelV4FinishReason = { unified: 'other', raw: undefined }
    for await (const part of stream) {
      if (part.type === 'text-delta') reply += part.delta
      else if (part.type === 'error') throw part.error
      else if (part.type === 'finish') ({ usage, finishReason } = part)
    }
    const content: LanguageModelV4Content[] = [{ type: 'text', text: reply }]
    return { content, finishReason, usage: usage ?? usageOf({}), request, warnings: [] }
  }

  /** Runs Claude Code once. `wantsThinking` asks for a summary of its thinking, unless it's off. */
  private async run(options: LanguageModelV4CallOptions, wantsThinking: boolean) {
    const work = this.work
    const { system, content, preface }: ReturnType<typeof toWorkInput> = work
      ? toWorkInput(options.prompt, !!work.sessionId, work.note, work.preface)
      : toClaudeInput(options.prompt)
    const asked = effortFor(options.reasoning)
    const thinkingOff = options.reasoning === 'none'
    const showThinking = wantsThinking && !thinkingOff
    const run = this.runClaude({
      system,
      content,
      effort: asked,
      thinkingOff,
      showThinking,
      abortSignal: options.abortSignal,
      ...(work && { work }),
      ...(!work && this.web && { web: this.web }),
    })
    // What it applied is the level sent, so the reply and the inspector say so when the CLI lowered it.
    // With thinking off, the effort it would apply doesn't matter.
    // Stop on one of its subagents reaches it while this run lasts.
    const unstop = run.stopSubagent ? work?.onStopper?.(run.stopSubagent) : undefined
    const applied = thinkingOff ? null : await run.effort
    const effort = applied === undefined ? asked : (applied ?? undefined)
    const parts = toStreamParts(
      run.messages,
      work
        ? {
            folder: work.folder,
            onSession: (id) => work.onSession(id, preface),
            ...(run.denied && { denied: run.denied }),
            ...(work.spentBefore && { spentBefore: work.spentBefore }),
            ...(work.onSpent && { onSpent: (total: number) => work.onSpent!(total) }),
            ...(run.steered && { steered: run.steered }),
            ...(run.waiting && { waiting: run.waiting }),
            ...(work.onSubagent && { onSubagent: work.onSubagent.bind(work) }),
            ...(run.stopping && { stopping: run.stopping }),
          }
        : this.web && { ...(run.denied && { denied: run.denied }) },
    )
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        try {
          const next = await parts.next()
          if (next.done) {
            unstop?.()
            controller.close()
          } else controller.enqueue(next.value)
        } catch (error) {
          unstop?.()
          controller.enqueue({ type: 'error', error })
          controller.close()
        }
      },
      async cancel() {
        unstop?.()
        await parts.return(undefined)
      },
    })
    // What Claude Code is handed, for the inspector's Wire tab: the system prompt and one message,
    // with the earlier turns wrapped inside it, and the effort it applied when there is one. The
    // thinking setting goes in Anthropic's words, as the CLI passes it on.
    const thinking = thinkingOff ? { thinking: THINKING_OFF } : showThinking ? { thinking: SHOW_THINKING } : {}
    const working = work && { cwd: work.folder, ...(work.sessionId && { resume: work.sessionId }) }
    return {
      stream,
      request: { body: { system, content, ...(effort ? { effort } : {}), ...thinking, ...working } },
    }
  }
}
