import { estimateTextTokens } from './token-estimate'

/**
 * Memory across chats: facts you asked pockagent to keep, sent in the system prompt of every chat
 * that uses memory (core/ai/context/build-context.ts). A model remembers nothing between requests,
 * let alone between chats, so this is text the app saves and sends for you. See
 * docs/concepts/memory.md.
 */

/**
 * "Remember …" at the start of a message: what to keep, or null. "Remember that I use pnpm" keeps
 * "I use pnpm". A question ("remember when…?") isn't one, so it's left alone. The message is still
 * sent as you wrote it.
 */
export function rememberedFact(message: string): string | null {
  const match = /^\s*remember(?:\s+that)?\s*[:,-]?\s+([\s\S]+)$/i.exec(message)
  const fact = match?.[1]?.trim()
  if (!fact || fact.endsWith('?')) return null
  return fact[0]!.toUpperCase() + fact.slice(1)
}

/** Roughly what your memory adds to every request that sends it. */
export const memoryTokens = (facts: { text: string }[]): number =>
  facts.length === 0 ? 0 : estimateTextTokens(facts.map((f) => `- ${f.text}`).join('\n')) + 20
