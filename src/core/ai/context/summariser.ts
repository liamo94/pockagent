import { generateText, type ModelMessage, type ToolResultPart } from 'ai'
import { sameModel } from '@shared/model-ref'
import { leastThinking } from '@shared/reasoning'
import type { ModelRef, TokenUsage } from '@shared/types'
import { pickSmallModel } from '@shared/model-picks'
import type { ProviderRegistry } from '../models/registry'
import { PROMPTS } from '../prompts'
import { fromSdkUsage, NO_USAGE, sumUsage, withPrice } from '../usage'
import { roomToSend } from './context-window'
import { CHARS_PER_TOKEN } from './estimate-tokens'

/**
 * Summarising: a small, cheap model reads a run of messages and writes down what matters, so a
 * few hundred words can stand in for the exact conversation. Compaction, Copy summary and Move to
 * a new chat use it. A chat too long for the small model is read in chunks, each summary folding in
 * the one before, rather than sent to a bigger model: a thinner summary beats a surprise bill.
 * See docs/concepts/context.md#summarising.
 */

/** Room for a few paragraphs. The prompt asks for less. */
const SUMMARY_TOKENS = 2000

/** The estimate is rough, so the transcript only fills this share of the model's room. */
const SAFE_SHARE = 0.9

export interface Summary {
  text: string
  /** The model that wrote it. */
  model: ModelRef
  usage: TokenUsage
}

const LABELS: Record<ModelMessage['role'], string | null> = {
  system: null,
  user: 'User',
  assistant: 'Assistant',
  tool: 'Tool',
}

export class Summariser {
  constructor(private providers: Pick<ProviderRegistry, 'languageModel' | 'models' | 'listedModels'>) {}

  /**
   * Summarises `messages`, as buildContext makes them, with a small model from the chat's
   * provider. `previous` is an earlier summary of what came before them, to fold in. Messages that
   * don't fit the model in one go are summarised a chunk at a time (chunkMessages), each chunk
   * folding in the summary so far.
   */
  async summarise(input: {
    chatId: string
    chatModel: ModelRef
    messages: ModelMessage[]
    previous?: string
    signal?: AbortSignal
    /** A recap of where you left off (6.20) rather than a summary to stand in for the chat. */
    recap?: boolean
    /** What you asked it to keep (`/compact the API decisions`), after its instructions. */
    keep?: string
  }): Promise<Summary> {
    const kind = input.recap ? 'recap' : 'summary'
    const instructions = input.keep ? `${PROMPTS[kind]}\n\n${keepLine(input.keep)}` : PROMPTS[kind]
    const model = pickSmallModel(await this.providers.listedModels(), input.chatModel)
    // The chat's own model, when that's the one, may not be listed (OpenRouter's), but has limits.
    const info = (await this.providers.models()).find((m) => sameModel(m, model))
    // A model with no known limit counts as having room for anything.
    const room = info?.limits ? roomToSend(info.limits) : Infinity
    const maxChars = (Math.floor(room * SAFE_SHARE) - tokensIn(instructions)) * CHARS_PER_TOKEN
    const language = await this.providers.languageModel(model, { kind, chatId: input.chatId })
    let summary = input.previous
    let usage = NO_USAGE
    // Each chunk leaves room for the summary so far, which is at most SUMMARY_TOKENS long.
    for (const chunk of chunkMessages(input.messages, maxChars - SUMMARY_TOKENS * CHARS_PER_TOKEN)) {
      const result = await generateText({
        model: language,
        instructions,
        prompt: transcript(chunk, summary, maxChars),
        reasoning: leastThinking(info),
        maxOutputTokens: SUMMARY_TOKENS,
        abortSignal: input.signal,
      })
      summary = result.text.trim()
      if (!summary) throw new Error('The summary came back empty.')
      usage = sumUsage(usage, withPrice(fromSdkUsage(result.usage), info?.price))
    }
    return { text: summary!, model, usage }
  }
}

const tokensIn = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN)

/** What you asked a summary to keep, as a line after its instructions: yours, so not fenced. */
export const keepLine = (keep: string): string =>
  `The user asked the summary to keep this in particular, in full detail: ${keep}`

/**
 * Messages in runs that each fit `maxChars` of transcript, oldest first, for summarising a chat
 * too long to read in one go. A message too long on its own is a run by itself (transcript keeps
 * its end). Never fewer than one run, so an empty chat still gets one call.
 */
export function chunkMessages(messages: ModelMessage[], maxChars: number): ModelMessage[][] {
  // A model with little room still gets a fair run each time.
  const budget = Math.max(maxChars, 2000)
  const runs: ModelMessage[][] = [[]]
  let used = 0
  for (const message of messages) {
    const size = textOf(message).length + 12 // the label and the blank line after it
    if (used + size > budget && runs.at(-1)!.length > 0) {
      runs.push([])
      used = 0
    }
    runs.at(-1)!.push(message)
    used += size
  }
  return runs
}

/**
 * The conversation as plain text, for a model to read as a document rather than carry on. With
 * `maxChars`, turns are left out until the rest fits: the newest are kept, and so is the first,
 * which usually says what the chat is for.
 */
export function transcript(messages: ModelMessage[], previous?: string, maxChars = Infinity): string {
  const head = previous ? `<earlier_summary>\n${previous}\n</earlier_summary>\n\n` : ''
  const turns = messages.flatMap((m) => {
    const label = LABELS[m.role]
    const text = label ? textOf(m) : ''
    return text ? [`${label}: ${text}`] : []
  })

  const cut = '[Some messages were left out here to fit.]\n\n'
  let room = maxChars - head.length - cut.length - '<conversation>\n\n</conversation>'.length
  // An earlier summary already covers the start. Otherwise keep the first turn, if it's short.
  const first = !previous && turns.length > 1 && turns[0]!.length + 2 <= room / 4 ? `${turns[0]}\n\n` : ''
  room -= first.length
  const kept: string[] = []
  for (const turn of turns.slice(first ? 1 : 0).toReversed()) {
    if (turn.length + 2 <= room) {
      kept.unshift(turn)
      room -= turn.length + 2
    } else {
      // Even the newest turn is too long: keep its end, which is usually what matters.
      if (kept.length === 0 && room > 0) kept.unshift(`…${turn.slice(-(room - 1))}`)
      break
    }
  }
  const leftOut = (first ? 1 : 0) + kept.length < turns.length || kept[0]?.startsWith('…') ? cut : ''
  return `${head}<conversation>\n${first}${leftOut}${kept.join('\n\n')}\n</conversation>`
}

function textOf(message: ModelMessage): string {
  if (typeof message.content === 'string') return message.content.trim()
  return message.content
    .map((part) => {
      switch (part.type) {
        case 'text':
          return part.text.trim()
        case 'image':
          return '[an image]'
        case 'file':
          return part.mediaType.startsWith('image/') ? '[an image]' : `[a ${part.mediaType} file]`
        case 'tool-call':
          return `[used the ${part.toolName} tool: ${JSON.stringify(part.input ?? null)}]`
        case 'tool-result':
          return `[${part.toolName} returned: ${resultText(part)}]`
        default:
          // Thinking from earlier turns, and anything rarer, isn't part of the conversation.
          return ''
      }
    })
    .filter(Boolean)
    .join('\n')
}

/** Tool results can be long; the summary only needs their gist. */
function resultText(part: ToolResultPart): string {
  const { output } = part
  const text =
    output.type === 'text' || output.type === 'error-text'
      ? output.value
      : output.type === 'execution-denied'
        ? 'the user said no'
        : JSON.stringify('value' in output ? output.value : output)
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text
}
