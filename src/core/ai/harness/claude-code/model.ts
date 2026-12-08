import type {
  EffortLevel,
  ModelInfo as CliModel,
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
import type { ModelInfo } from '@shared/types'
import { KnownError, type ErrorKind } from '../../errors'
import { PLAN_METADATA } from '../../usage'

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
  abortSignal?: AbortSignal
}) => ClaudeRun

export interface ClaudeRun {
  messages: AsyncIterable<SDKMessage>
  /**
   * The effort Claude Code will really use, which can be lower than asked (an organisation's
   * limit, say), or its own default when none was asked. Null when it sends none: a model without
   * effort. Undefined when it couldn't say.
   */
  effort: Promise<EffortLevel | null | undefined>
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
  const content = prompt.flatMap((turn) =>
    turn.role === 'user' || turn.role === 'assistant'
      ? joinText([text(`<${turn.role}>`), ...toBlocks(turn.content), text(`</${turn.role}>`)])
      : [],
  )
  return { system: [...system, TRANSCRIPT_NOTE].join('\n\n'), content }
}

const text = (value: string): Block => ({ type: 'text', text: value })

function toBlocks(parts: Extract<LanguageModelV4Prompt[number], { role: 'user' | 'assistant' }>['content']): Block[] {
  return parts.flatMap((part): Block[] => {
    if (part.type === 'text') return part.text ? [text(part.text)] : []
    if (part.type !== 'file') return [] // reasoning and tool parts: plain chat has none worth resending
    const name = part.filename ?? 'attachment'
    if (part.data.type === 'text') return [text(`<file name="${name}">\n${part.data.text}\n</file>`)]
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

/** A KnownError when Claude Code named the problem, otherwise a plain one that classifyError reads as text. */
const failure = (message: string, code: SDKAssistantMessage['error'] | undefined): Error => {
  const kind = code && KINDS[code]
  return kind ? new KnownError(kind, message) : new Error(message)
}

function usageOf(usage: {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}): LanguageModelV4Usage {
  const cacheRead = usage.cache_read_input_tokens ?? 0
  const cacheWrite = usage.cache_creation_input_tokens ?? 0
  const noCache = usage.input_tokens ?? 0
  return {
    inputTokens: { total: noCache + cacheRead + cacheWrite, noCache, cacheRead, cacheWrite },
    outputTokens: { total: usage.output_tokens, text: usage.output_tokens, reasoning: undefined },
    // As Anthropic counted it, with the split of writes by how long they last (it caches for an hour).
    raw: usage as JSONObject,
  }
}

const textOf = (message: SDKAssistantMessage): string =>
  message.message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')

/** Turns Claude Code's messages into AI SDK stream parts. Throws a readable error when the turn fails. */
export async function* toStreamParts(messages: AsyncIterable<SDKMessage>): AsyncGenerator<LanguageModelV4StreamPart> {
  yield { type: 'stream-start', warnings: [] }
  const open = new Set<string>()
  let turn = 0
  let streamedText = false
  let fullText = ''
  let problem: string | undefined
  let code: SDKAssistantMessage['error'] | undefined

  for await (const message of messages) {
    if (message.type === 'stream_event' && message.parent_tool_use_id === null) {
      const event = message.event
      if (event.type === 'message_start') turn++
      const id = `${turn}-${'index' in event ? event.index : 0}`
      if (event.type === 'content_block_start' && event.content_block.type === 'text') {
        open.add(id)
        yield { type: 'text-start', id }
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && open.has(id)) {
        streamedText = true
        yield { type: 'text-delta', id, delta: event.delta.text }
      } else if (event.type === 'content_block_stop' && open.delete(id)) {
        yield { type: 'text-end', id }
      }
    } else if (message.type === 'assistant' && message.parent_tool_use_id === null) {
      if (message.error) {
        code = message.error
        problem = PROBLEMS[message.error] ?? (textOf(message) || undefined)
      } else fullText += textOf(message)
    } else if (message.type === 'result') {
      if (message.subtype === 'success' && !message.is_error) {
        // Partial messages normally stream the text; fall back to the full reply if they didn't.
        if (!streamedText && fullText) {
          yield { type: 'text-start', id: 'reply' }
          yield { type: 'text-delta', id: 'reply', delta: fullText }
          yield { type: 'text-end', id: 'reply' }
        }
        yield {
          type: 'finish',
          usage: usageOf(message.usage),
          // Your plan covers it, but Claude Code says what it would have cost at API prices.
          providerMetadata: { [PLAN_METADATA]: { apiCost: message.total_cost_usd } },
          finishReason: {
            unified: message.stop_reason === 'max_tokens' ? 'length' : 'stop',
            raw: message.stop_reason ?? undefined,
          },
        }
        return
      }
      const detail = message.subtype === 'success' ? message.result : message.errors?.join('\n')
      throw failure(problem ?? (detail || 'Claude Code couldn’t answer.'), code)
    }
  }
  throw failure(problem ?? 'Claude Code stopped without replying.', code)
}

/** Claude Code as an AI SDK model, so chats, titles and streaming work as with any other provider. */
export class ClaudeCodeModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'claude-code'
  readonly supportedUrls = {}

  constructor(
    readonly modelId: string,
    private runClaude: RunClaude,
  ) {}

  async doStream(options: LanguageModelV4CallOptions) {
    const { system, content } = toClaudeInput(options.prompt)
    const asked = effortFor(options.reasoning)
    const thinkingOff = options.reasoning === 'none'
    const run = this.runClaude({ system, content, effort: asked, thinkingOff, abortSignal: options.abortSignal })
    // What it applied is the level sent, so the reply and the inspector say so when the CLI lowered it.
    // With thinking off, the effort it would apply doesn't matter.
    const applied = thinkingOff ? null : await run.effort
    const effort = applied === undefined ? asked : (applied ?? undefined)
    const parts = toStreamParts(run.messages)
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        try {
          const next = await parts.next()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        } catch (error) {
          controller.enqueue({ type: 'error', error })
          controller.close()
        }
      },
      async cancel() {
        await parts.return(undefined)
      },
    })
    // What Claude Code is handed, for the inspector's Wire tab: the system prompt and one message,
    // with the earlier turns wrapped inside it, and the effort it applied when there is one. Off
    // goes in Anthropic's words, as the CLI passes it on.
    const thinking = thinkingOff ? { thinking: { type: 'disabled' } } : {}
    return { stream, request: { body: { system, content, ...(effort ? { effort } : {}), ...thinking } } }
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream, request } = await this.doStream(options)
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
}
