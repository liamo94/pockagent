import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import type { RunHelper } from './helper'

/**
 * Apple Intelligence's on-device model, through the helper's `respond` (7.13), which runs it with
 * Apple's Foundation Models framework. The chat goes as its turns, which the framework takes as a
 * transcript, and the reply streams back. Images go too on macOS 27, whose model sees them (9.23);
 * other files are named, not sent. A reply shape is held to its schema (guided generation). See
 * docs/concepts/harnesses.md.
 */

/** What `respond` takes. */
export interface AppleRequest {
  instructions: string | null
  /** Each of your turns' images go as base64, before its text (9.23). */
  turns: { role: 'user' | 'assistant'; text: string; images?: string[] }[]
  maxTokens: number | null
  temperature: number | null
  schema: unknown
}

/** Asks for the rest of a cut-off reply: the framework answers only a message of yours. */
const CARRY_ON = 'Carry on from exactly where your last reply stopped.'

/** The chat as `respond` takes it. */
export function appleRequest(options: LanguageModelV4CallOptions): AppleRequest {
  const system = options.prompt.flatMap((m) => (m.role === 'system' ? [m.content] : []))
  const turns: AppleRequest['turns'] = options.prompt.flatMap((m) => {
    if (m.role !== 'user' && m.role !== 'assistant') return []
    const images = m.role === 'user' ? imagesOf(m.content) : []
    return [{ role: m.role, text: textOf(m.content), ...(images.length > 0 && { images }) }]
  })
  if (turns.at(-1)?.role !== 'user') turns.push({ role: 'user', text: CARRY_ON })
  const format = options.responseFormat
  return {
    instructions: system.length ? system.join('\n\n') : null,
    turns,
    maxTokens: options.maxOutputTokens ?? null,
    temperature: options.temperature ?? null,
    schema: format?.type === 'json' ? (format.schema ?? null) : null,
  }
}

type TurnParts = Extract<LanguageModelV4Prompt[number], { role: 'user' | 'assistant' }>['content']

/** An image the helper can send: its bytes, which buildContext gives it, as base64. */
const imageData = (part: TurnParts[number]): string | null =>
  part.type === 'file' && part.mediaType.startsWith('image/') && part.data.type === 'data'
    ? typeof part.data.data === 'string'
      ? part.data.data
      : Buffer.from(part.data.data).toString('base64')
    : null

/** A turn's images, in order. buildContext sends them only to a model that sees (macOS 27's). */
const imagesOf = (parts: TurnParts): string[] => parts.flatMap((part) => imageData(part) ?? [])

/** A turn's text, with a text file inlined and any other file named, since it can't go. */
const textOf = (parts: TurnParts): string =>
  parts
    .flatMap((part) => {
      if (part.type === 'text') return part.text ? [part.text] : []
      if (part.type !== 'file' || imageData(part) !== null) return []
      const name = part.filename ?? 'attachment'
      if (part.data.type === 'text') return [`<file name="${name}">\n${part.data.text}\n</file>`]
      return [`[${name} can’t be sent to Apple Intelligence]`]
    })
    .join('\n')

/** Roughly, for a macOS before 26.4, whose framework can't count. */
const estimate = (text: string): number => Math.ceil(text.length / 4)

export class AppleModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'apple'
  readonly supportedUrls = {}

  constructor(
    readonly modelId: string,
    private run: RunHelper,
  ) {}

  async doStream(options: LanguageModelV4CallOptions) {
    const request = appleRequest(options)
    const lines = this.run('respond', request, options.abortSignal)[Symbol.asyncIterator]()
    // The first line says it started, so a model that can't answer fails here, as a call should.
    const first = await lines.next()
    const asked = first.value?.inputTokens
    const input =
      typeof asked === 'number' ? asked : estimate(JSON.stringify(request.turns) + (request.instructions ?? ''))
    let written = ''
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async start(controller) {
        controller.enqueue({ type: 'stream-start', warnings: [] })
        controller.enqueue({ type: 'text-start', id: 'reply' })
        try {
          for (let next = await lines.next(); !next.done; next = await lines.next()) {
            const line = next.value
            if (line.type === 'delta' && typeof line.text === 'string') {
              written += line.text
              controller.enqueue({ type: 'text-delta', id: 'reply', delta: line.text })
            } else if (line.type === 'done') {
              const output = typeof line.outputTokens === 'number' ? line.outputTokens : estimate(written)
              // It stops at the longest reply without saying so: reaching it means it was cut off.
              const cut = request.maxTokens !== null && output >= request.maxTokens
              const finishReason: LanguageModelV4FinishReason = { unified: cut ? 'length' : 'stop', raw: undefined }
              controller.enqueue({ type: 'text-end', id: 'reply' })
              controller.enqueue({ type: 'finish', finishReason, usage: usageOf(input, output) })
            }
          }
          controller.close()
        } catch (error) {
          controller.error(error)
        }
      },
      async cancel() {
        await lines.return?.()
      },
    })
    // What the inspector shows as the request: what the helper was given.
    return { stream, request: { body: request } }
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream, request } = await this.doStream(options)
    let text = ''
    let usage = usageOf(0, 0)
    let finishReason: LanguageModelV4FinishReason = { unified: 'stop', raw: undefined }
    for await (const part of stream) {
      if (part.type === 'text-delta') text += part.delta
      else if (part.type === 'finish') ({ usage, finishReason } = part)
    }
    const content: LanguageModelV4Content[] = [{ type: 'text', text }]
    return { content, finishReason, usage, request, warnings: [] }
  }
}

const usageOf = (input: number, output: number): LanguageModelV4Usage => ({
  inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: output, text: output, reasoning: undefined },
})
