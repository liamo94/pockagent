import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider'
import { streamText, wrapLanguageModel, type ToolSet } from 'ai'
import type { ModelRef, ReasoningLevel } from '@shared/types'
import type { ModelContext } from './context/build-context'
import { PROMPTS } from './prompts'

/**
 * A side question (/btw, as in Claude Code): the chat's model answers it with the whole chat in
 * view, and nothing is added to the chat. It's the request the chat's next reply would send (or,
 * mid-reply, the one in flight) with the question after it: the same system prompt, messages,
 * tools, tool choice and thinking settings. Anthropic refuses a request with tool calls in its
 * messages and no tools, and the tools are the start of what it caches, so with all of it the
 * same, the provider reads the chat from its cache. The question says to answer without tools,
 * and a tool call ends the answer. See docs/concepts/context.md.
 */

/** How many requests in flight are kept, at most: each is the whole chat, files included. */
const KEEP = 4

/**
 * Each running reply's request in flight, by chat and model (side by side, the other model's
 * reply is a request of its own), in memory only and only until its reply ends.
 */
export class RequestsInFlight {
  private calls = new Map<string, LanguageModelV4CallOptions>()

  /**
   * The model, keeping each call made through it as the chat's request in flight on `ref`.
   * Outermost, so it's kept before the cache marks, which the side question gets again.
   */
  wrap(model: LanguageModelV4, chatId: string, ref: ModelRef): LanguageModelV4 {
    return wrapLanguageModel({
      model,
      middleware: {
        specificationVersion: 'v4',
        transformParams: async ({ params }) => {
          this.keep(key(chatId, ref), params)
          return params
        },
      },
    })
  }

  /** The chat's request in flight on `ref`, or null. */
  get(chatId: string, ref: ModelRef): LanguageModelV4CallOptions | null {
    return this.calls.get(key(chatId, ref)) ?? null
  }

  /** Forgets the chat's request on `ref` once its reply ends, or all of the chat's. */
  forget(chatId: string, ref?: ModelRef): void {
    if (ref) this.calls.delete(key(chatId, ref))
    else for (const k of [...this.calls.keys()]) if (k.startsWith(`${chatId}\n`)) this.calls.delete(k)
  }

  private keep(k: string, params: LanguageModelV4CallOptions): void {
    this.calls.delete(k)
    this.calls.set(k, callOnly(params))
    while (this.calls.size > KEEP) this.calls.delete(this.calls.keys().next().value!)
  }
}

/** A call without what belongs to the one that sent it, not to the request: its signal and headers. */
function callOnly(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const call = { ...params }
  delete call.abortSignal
  delete call.headers
  return call
}

const key = (chatId: string, ref: ModelRef): string => `${chatId}\n${ref.providerId}/${ref.modelId}`

/** Thrown to stop the request `callFor` only wanted to see. */
const SEEN = new Error('Seen, not sent.')

/**
 * The call the AI SDK makes of `context`, `tools` and `reasoning` on `model`, as a reply's first
 * step makes it, without sending it: a side question's when the chat has sent nothing since
 * pockagent started.
 */
export async function callFor(
  model: LanguageModelV4,
  context: ModelContext,
  tools: ToolSet | undefined,
  reasoning: ReasoningLevel,
): Promise<LanguageModelV4CallOptions> {
  let seen: LanguageModelV4CallOptions | null = null
  const looking = wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: async ({ params }) => {
        seen = params
        throw SEEN
      },
    },
  })
  const result = streamText({
    model: looking,
    instructions: context.instructions,
    messages: context.messages,
    tools,
    reasoning,
    maxRetries: 0,
    onError: () => {},
  })
  for await (const part of result.fullStream) if (part.type === 'error' && part.error !== SEEN) throw part.error
  if (!seen) throw new Error('The side question couldn’t be made.')
  return callOnly(seen)
}

/**
 * `prompt` cut back to before the first tool call still waiting on its result, which a provider
 * refuses. A guard: the chat's requests give every call its result, and one in flight was sent
 * before its own calls came. A provider's own (its search) has its result already.
 */
export function answeredOnly(prompt: LanguageModelV4Prompt): LanguageModelV4Prompt {
  const answered = new Set(
    prompt.flatMap((m) =>
      m.role === 'tool' || m.role === 'assistant'
        ? m.content.flatMap((p) => (p.type === 'tool-result' ? [p.toolCallId] : []))
        : [],
    ),
  )
  const waiting = prompt.findIndex(
    (m) =>
      m.role === 'assistant' &&
      m.content.some((p) => p.type === 'tool-call' && !p.providerExecuted && !answered.has(p.toolCallId)),
  )
  return waiting === -1 ? prompt : prompt.slice(0, waiting)
}

/** The side question as the message after the chat: what it's for, then what you asked. */
export const sideQuestionText = (question: string): string => `${PROMPTS.sideQuestion}\n\n${question.trim()}`

/**
 * The chat's request with the side question after it, everything else the same but the shape a
 * reply had to fit (structured output), which was that reply's, not the answer's.
 */
export function sideQuestionCall(call: LanguageModelV4CallOptions, question: string): LanguageModelV4CallOptions {
  const rest = { ...call }
  delete rest.responseFormat
  return {
    ...rest,
    prompt: [
      ...answeredOnly(call.prompt),
      { role: 'user', content: [{ type: 'text', text: sideQuestionText(question) }] },
    ],
  }
}

/** How a side question's answer ended. */
export interface SideAnswer {
  text: string
  /** It asked for a tool, which ended the answer there. */
  wantedTool: boolean
}

/**
 * Reads an answer's stream, telling `onText` the text so far as it grows. A call for a tool that
 * pockagent would have to run ends it (`wantedTool`); a harness's own, which it runs itself, and a
 * provider's search don't. Thinking isn't shown.
 */
export async function readAnswer(
  parts: AsyncIterable<LanguageModelV4StreamPart> | ReadableStream<LanguageModelV4StreamPart>,
  onText: (text: string) => void,
  stop: () => void,
): Promise<SideAnswer> {
  let text = ''
  for await (const part of parts as AsyncIterable<LanguageModelV4StreamPart>) {
    if (part.type === 'text-delta') {
      text += part.delta
      onText(text)
    } else if (
      (part.type === 'tool-call' || part.type === 'tool-input-start') &&
      !part.providerExecuted &&
      !part.dynamic
    ) {
      stop()
      return { text: text.trim(), wantedTool: true }
    } else if (part.type === 'error') throw part.error
  }
  return { text: text.trim(), wantedTool: false }
}

/**
 * Asks `model` the side question with `call`, the chat's last request (sideQuestionCall). `model`
 * is the chat's, made for a 'btw' call, so it's metered, recorded and gets its cache breakpoint.
 */
export async function askAside(
  model: LanguageModelV4,
  call: LanguageModelV4CallOptions,
  question: string,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<SideAnswer> {
  const ends = new AbortController()
  const abortSignal = AbortSignal.any([signal, ends.signal])
  const { stream } = await model.doStream({ ...sideQuestionCall(call, question), abortSignal })
  return readAnswer(stream, onText, () => ends.abort())
}
