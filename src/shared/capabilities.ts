import { roomToSend } from './token-estimate'
import type { ContextSize, Message, ModelInfo } from './types'

/**
 * Capability checks: what a model can't take, found before the request goes rather than from the
 * provider's error after. Images to a model that can't see, a chat too long for a smaller model,
 * and pins that take too much of the window. See docs/concepts/context.md.
 */

/**
 * Whether a model can see images. Only a model the catalogue says can't is treated as blind:
 * missing means unknown, and an image that does reach a blind model fails loudly enough.
 */
export const seesImages = (model: Pick<ModelInfo, 'capabilities'> | null | undefined): boolean =>
  model?.capabilities?.vision !== false

/** What a model that can't see images gets in an image's place, so the chat still goes. */
export const unseenImageText = (name: string): string => `[${name}: an image this model can't see]`

/** Whether the messages a model is sent (those after the latest summary) have an image in them. */
export function sendsImages(messages: Pick<Message, 'role' | 'attachments'>[]): boolean {
  const from = messages.findLastIndex((m) => m.role === 'summary')
  return messages.slice(from + 1).some((m) => m.attachments.some((a) => a.kind === 'image'))
}

/**
 * What the model picker says about a model for the open chat, when it matters: it can't see the
 * chat's images, or the chat is too long for it, so switching would summarise it. Null when it's fine.
 */
export function modelFitNote(
  model: Pick<ModelInfo, 'capabilities' | 'limits'>,
  chat: { tokens: number | null; images: boolean },
): string | null {
  const notes = [
    chat.images && !seesImages(model) ? 'can’t see this chat’s images' : '',
    chat.tokens !== null && model.limits && chat.tokens > roomToSend(model.limits)
      ? 'too small for this chat: it’d be summarised'
      : '',
  ].filter(Boolean)
  if (notes.length === 0) return null
  const text = notes.join(', and ')
  return text[0]!.toUpperCase() + text.slice(1)
}

/** From this share of the room, the pinned strip warns that pins take a big part of every request. */
export const PINS_SHARE = 0.25

/**
 * How pins sit in the model's room. They go in the system prompt, which compaction can't shrink,
 * so a big pin is in every request however short the chat gets. 'big' from a quarter of the
 * room, 'too-big' when the system prompt (your instructions, memory and pins) alone doesn't fit:
 * no request can go until something's unpinned or the model changes.
 */
export function pinsLevel(size: Pick<ContextSize, 'limit' | 'pins'> | null): 'ok' | 'big' | 'too-big' {
  if (!size?.pins) return 'ok'
  if (size.pins.instructions > size.limit) return 'too-big'
  return size.pins.tokens >= size.limit * PINS_SHARE ? 'big' : 'ok'
}
