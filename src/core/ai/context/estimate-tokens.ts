import type { ModelMessage } from 'ai'
import type { TokenBreakdown } from '@shared/types'
import { isInlinedFile, type ModelContext } from './build-context'

/**
 * A rough count of the tokens in a context, without asking the provider. Models read text as
 * tokens: chunks of a few characters, from a vocabulary each provider trains itself, so the exact
 * count depends on the model. For English, about four characters a token is close enough to tell
 * whether a chat is getting near the model's limit. Code and other languages run a bit higher.
 * See docs/concepts/tokens-and-cost.md.
 */

export const CHARS_PER_TOKEN = 4

/**
 * Images are priced by size: Anthropic charges about width × height / 750 tokens, up to about 1,600
 * for a full-size image, and OpenAI a few hundred to a thousand or so. We don't read the size, so
 * every image counts as a full-size one. Better to warn a little early than too late.
 */
export const IMAGE_TOKENS = 1600

/** Each message carries a few tokens of wrapping (its role and where it starts and ends). */
const MESSAGE_TOKENS = 4

/** A rough count of the tokens in some text. */
export const estimateTextTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN)

export function estimateTokens(context: ModelContext): number {
  return Object.values(estimateBreakdown(context)).reduce((a, b) => a + b, 0)
}

/**
 * Where a context's tokens go, by estimate: the system prompt, your messages, replies, tool calls
 * and their results, and attachments. Every request sends all of it again, so it shows what makes
 * a chat expensive.
 */
export function estimateBreakdown(context: ModelContext): TokenBreakdown {
  const breakdown: TokenBreakdown = { instructions: 0, user: 0, assistant: 0, tools: 0, attachments: 0 }
  if (context.instructions) breakdown.instructions += estimateTextTokens(context.instructions) + MESSAGE_TOKENS
  for (const message of context.messages) {
    const kind = KINDS[message.role]
    breakdown[kind] += MESSAGE_TOKENS
    if (typeof message.content === 'string') {
      breakdown[kind] += estimateTextTokens(message.content)
      continue
    }
    for (const part of message.content) {
      const attachment =
        part.type === 'image' || part.type === 'file' || (part.type === 'text' && isInlinedFile(part.text))
      breakdown[attachment ? 'attachments' : part.type === 'tool-call' ? 'tools' : kind] += partTokens(part)
    }
  }
  return breakdown
}

const KINDS: Record<ModelMessage['role'], keyof TokenBreakdown> = {
  system: 'instructions',
  user: 'user',
  assistant: 'assistant',
  tool: 'tools',
}

type Part = Exclude<ModelMessage['content'], string>[number]

function partTokens(part: Part): number {
  switch (part.type) {
    case 'text':
    case 'reasoning':
      return estimateTextTokens(part.text)
    case 'image':
      return IMAGE_TOKENS
    case 'file':
      return part.mediaType.startsWith('image/') ? IMAGE_TOKENS : fileTokens(part.data)
    case 'tool-call':
      return estimateTextTokens(part.toolName + JSON.stringify(part.input ?? null))
    case 'tool-result':
      return estimateTextTokens(JSON.stringify(part.output))
    default:
      // Anything else is rare in a chat; count what it would look like written out.
      return estimateTextTokens(JSON.stringify(part))
  }
}

/** Files that aren't images are sent as their contents, so count them as text. */
function fileTokens(data: unknown): number {
  if (typeof data === 'string') return estimateTextTokens(data)
  if (data instanceof Uint8Array) return Math.ceil(data.byteLength / CHARS_PER_TOKEN)
  return 0 // a URL or a file the provider already has: we can't see inside
}
