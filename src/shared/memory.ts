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

/** The model's remember tool (9.21), by name: the reply shows its call as a chip with Undo. */
export const REMEMBER_TOOL = 'remember'

/** What the remember tool tells the model it saved. */
export const savedText = (fact: string): string => `Saved to the user’s memory: “${fact}”.`

/** The fact a remember call saved, from what it said, for the chip; null when it saved nothing new. */
export function rememberedOf(output: unknown): string | null {
  return typeof output === 'string' ? (/^Saved to the user’s memory: “([\s\S]*)”\.$/.exec(output)?.[1] ?? null) : null
}
