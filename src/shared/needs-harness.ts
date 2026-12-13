import { providerKind } from './accounts'
import type { Chat, MessagePart, ModelInfo } from './types'

/**
 * Noticing when a chat needs a harness (9.17). A chat model can't change files, so in a chat
 * linked to a folder, the system prompt asks it to end a reply that needed changes there with
 * this marker. It's the model's own signal, not a guess from your wording; pockagent takes it out
 * and shows a note offering Claude Code, which can make the changes.
 */
export const NEEDS_HARNESS_MARKER = '[[needs-harness]]'

/** The providers that can work in a chat's folder with their own tools: Claude Code (9.12), Codex (9.13). */
export const HARNESSES: string[] = ['claude-code', 'codex']

/**
 * Text without the marker. A reply that ends partway into it (still streaming, or stopped there)
 * loses that part too, from `[[n` on, so `[[needs-har` never shows.
 */
export function withoutMarker(text: string): string {
  const whole = text.includes(NEEDS_HARNESS_MARKER) ? text.replaceAll(NEEDS_HARNESS_MARKER, '').trimEnd() : text
  for (let length = NEEDS_HARNESS_MARKER.length - 1; length >= 3; length--) {
    if (whole.endsWith(NEEDS_HARNESS_MARKER.slice(0, length))) return whole.slice(0, -length).trimEnd()
  }
  return whole
}

/** A reply's parts without the marker, and whether it was there. */
export function takeMarker(parts: MessagePart[]): { parts: MessagePart[]; found: boolean } {
  let found = false
  const taken = parts.map((part) => {
    if (part.type !== 'text') return part
    const text = withoutMarker(part.text)
    if (text === part.text) return part
    found ||= part.text.includes(NEEDS_HARNESS_MARKER)
    return { ...part, text }
  })
  return { parts: taken, found }
}

/**
 * The model "Continue in Claude Code" (or Codex) moves a chat to: the harness model you used last
 * in any chat, if it's still there, else Claude Code's Sonnet, else the first harness model. Null
 * when neither is connected.
 */
export function harnessModel(
  chats: Pick<Chat, 'model' | 'lastActiveAt'>[],
  models: Pick<ModelInfo, 'providerId' | 'modelId' | 'name'>[],
): Pick<ModelInfo, 'providerId' | 'modelId' | 'name'> | null {
  const offered = models.filter((m) => HARNESSES.includes(providerKind(m.providerId)))
  const used = chats
    .filter((c) => HARNESSES.includes(providerKind(c.model.providerId)))
    .toSorted((a, b) => b.lastActiveAt - a.lastActiveAt)
    .map((c) => offered.find((m) => m.providerId === c.model.providerId && m.modelId === c.model.modelId))
    .find(Boolean)
  const sonnet = offered.find((m) => providerKind(m.providerId) === 'claude-code' && m.modelId === 'sonnet')
  return used ?? sonnet ?? offered[0] ?? null
}
