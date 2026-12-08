import { messageText } from './message-parts'
import { markdownToPlainText } from './plain-text'
import { estimateTextTokens } from './token-estimate'
import type { Message, Pin } from './types'

/**
 * Pinned context: text that goes with every request in a chat, in the system prompt, so it stays
 * in front of the model however long the chat gets (core/ai/context/build-context.ts). A pin is a
 * copy: editing it never changes the message it came from. See docs/concepts/context.md.
 */

/** How long a pin's name from a message's first line can be. */
const NAME_LENGTH = 40

/** A name for a pin of `message`: its first line, shortened, or what it is when it has none. */
export function pinName(message: Pick<Message, 'role' | 'parts'>): string {
  const first =
    markdownToPlainText(messageText(message))
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  if (!first) return message.role === 'user' ? 'Your message' : 'Reply'
  return first.length > NAME_LENGTH ? `${first.slice(0, NAME_LENGTH - 1).trimEnd()}…` : first
}

/** Roughly what a pin adds to every request, for its chip's hover. */
export const pinTokens = (pin: Pick<Pin, 'name' | 'text'>): number =>
  estimateTextTokens(`<pinned name="${pin.name}">\n${pin.text}\n</pinned>`)
