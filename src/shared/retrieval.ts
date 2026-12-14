import { CHARS_PER_TOKEN, roomToSend } from './token-estimate'
import type { AttachmentMeta, ModelLimits } from './types'

/**
 * Long documents (9.18): an attachment whose text would take more than a quarter of the model's
 * room isn't sent whole. The model gets its outline and searches it instead, with tools, or gets
 * the passages that match each message (core/ai/context/retrieval.ts). Both sides use this: the
 * request, and the chip that says so. See docs/concepts/retrieval.md.
 */

/** The share of the model's room one document's text may take before it's searched instead. */
export const SEARCH_SHARE = 0.25

/** About how many characters a word takes, spaces and punctuation included. */
const CHARS_PER_WORD = 6

/**
 * About how many tokens an attachment's text is, from what's known about it without reading it,
 * or 0 for one that isn't a document's text (an image, a folder, a chat, a skill).
 */
export function textTokensOf(a: Pick<AttachmentMeta, 'kind' | 'size' | 'pdf' | 'document' | 'audio' | 'page'>): number {
  const chars =
    a.kind === 'pdf'
      ? (a.pdf?.chars ?? 0)
      : a.kind === 'document'
        ? (a.document?.chars ?? 0)
        : a.kind === 'audio'
          ? (a.audio?.words ?? 0) * CHARS_PER_WORD
          : a.kind === 'page'
            ? (a.page?.words ?? 0) * CHARS_PER_WORD
            : a.kind === 'text'
              ? a.size
              : 0
  return Math.ceil(chars / CHARS_PER_TOKEN)
}

/** The most tokens a document's text can be and still go whole; Infinity when the model's limits aren't known. */
export const searchOver = (limits: ModelLimits | undefined): number =>
  limits ? Math.floor(roomToSend(limits) * SEARCH_SHARE) : Infinity

/** About what one passage costs: core/ai/context/retrieval.ts cuts them at about 1,600 characters. */
export const PASSAGE_TOKENS = 400

/** The share of the model's room the passages that go with one message may take, without tools. */
const PASSAGES_SHARE = 0.125

/**
 * How many passages go with each message for a model without tools (Review of Phase 9): up to 6,
 * fewer for a small model, so they take at most an eighth of its room. Apple's on-device model,
 * with about 6,000 tokens of room, gets 1; a 200K model gets 6.
 */
export const passagesPerMessage = (limits: ModelLimits | undefined): number =>
  limits ? Math.max(1, Math.min(6, Math.floor((roomToSend(limits) * PASSAGES_SHARE) / PASSAGE_TOKENS))) : 6

/** Whether an attachment goes as its outline, to be searched, rather than whole: unless you said to send all of it. */
export const isSearched = (
  a: Pick<AttachmentMeta, 'kind' | 'size' | 'pdf' | 'document' | 'audio' | 'page' | 'sendWhole'>,
  over: number,
): boolean => !a.sendWhole && textTokensOf(a) > over
