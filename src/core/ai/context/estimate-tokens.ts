import type { ModelMessage } from 'ai'
import type { ModelContext } from './build-context'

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
  const instructions = context.instructions ? estimateTextTokens(context.instructions) + MESSAGE_TOKENS : 0
  return context.messages.reduce((total, message) => total + messageTokens(message), instructions)
}

function messageTokens(message: ModelMessage): number {
  const content = message.content
  if (typeof content === 'string') return MESSAGE_TOKENS + estimateTextTokens(content)
  let total = MESSAGE_TOKENS
  for (const part of content) {
    switch (part.type) {
      case 'text':
      case 'reasoning':
        total += estimateTextTokens(part.text)
        break
      case 'image':
        total += IMAGE_TOKENS
        break
      case 'file':
        total += part.mediaType.startsWith('image/') ? IMAGE_TOKENS : fileTokens(part.data)
        break
      case 'tool-call':
        total += estimateTextTokens(part.toolName + JSON.stringify(part.input ?? null))
        break
      case 'tool-result':
        total += estimateTextTokens(JSON.stringify(part.output))
        break
      default:
        // Anything else is rare in a chat; count what it would look like written out.
        total += estimateTextTokens(JSON.stringify(part))
    }
  }
  return total
}

/** Files that aren't images are sent as their contents, so count them as text. */
function fileTokens(data: unknown): number {
  if (typeof data === 'string') return estimateTextTokens(data)
  if (data instanceof Uint8Array) return Math.ceil(data.byteLength / CHARS_PER_TOKEN)
  return 0 // a URL or a file the provider already has: we can't see inside
}
