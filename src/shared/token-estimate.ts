import { PICTURES_A_FILE } from './documents'
import { formatTokens } from './format'
import type { AttachmentInput, ContextSize, ModelLimits } from './types'

/**
 * The rough token count both sides use: main to measure a chat (core/ai/context/estimate-tokens.ts)
 * and the composer to count what you're typing. Models read text as tokens: chunks of a few
 * characters, from a vocabulary each provider trains itself, so the exact count depends on the
 * model. For English, about four characters a token is close enough to tell whether a chat is
 * getting near the model's limit. Code and other languages run a bit higher. See
 * docs/concepts/tokens-and-cost.md.
 */

export const CHARS_PER_TOKEN = 4

/**
 * Images are priced by size: Anthropic charges about width × height / 750 tokens, up to about 1,600
 * for a full-size image, and OpenAI a few hundred to a thousand or so. We don't read the size, so
 * every image counts as a full-size one. Better to warn a little early than too late.
 */
export const IMAGE_TOKENS = 1600

/**
 * A PDF sent as a file goes as each page's text and an image of the page. Anthropic puts that at
 * 1,500 to 3,000 tokens a page, so count near the top, as for images.
 */
export const PDF_PAGE_TOKENS = 2500

/** The most one request can send, leaving room for the reply. */
export function roomToSend({ context, input, output }: ModelLimits): number {
  if (input) return input
  // The reply has to fit in the window too, and the AI SDK asks Anthropic for the model's longest
  // reply (max_tokens) by default, so that much is kept free.
  const room = context - (output ?? 0)
  return room > 0 ? room : context
}

/**
 * About what a long document that's searched rather than sent whole costs a request (9.18): its
 * outline, and the passages that go with a message or that the model reads.
 */
export const SEARCHED_TOKENS = 3000

/** Each message carries a few tokens of wrapping (its role and where it starts and ends). */
export const MESSAGE_TOKENS = 4

/** From this share of the room, the UI warns that the chat is getting full. */
export const NEAR_LIMIT = 0.8

/** A rough count of the tokens in some text. */
export const estimateTextTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN)

/**
 * A message you haven't sent yet, as buildContext will send it: images as images, text files
 * inlined as `<file name="…">` blocks (about 20 characters around the file's), Office files as
 * their text, audio as its transcript, and PDFs as files where `pdfAsFile` says so, otherwise as their text (shared/pdf.ts).
 * For a model that `seesImages`, a Word or PowerPoint file's pictures count too, up to a file's
 * cap, unless you turned them off (8.10).
 */
export function estimateDraft(
  text: string,
  attachments: Pick<AttachmentInput, 'kind' | 'name' | 'data' | 'pdf' | 'document' | 'audio' | 'noPictures'>[],
  pdfAsFile: (index: number) => boolean = () => false,
  seesImages = false,
  /** A document's text over this many tokens is searched, not sent whole (searchOver, 9.18). */
  searchedOver = Infinity,
  /** What an image costs this model (ModelLimits.imageTokens: Apple's, 9.23). */
  imageTokens = IMAGE_TOKENS,
): number {
  if (!text.trim() && attachments.length === 0) return 0
  const whole = (chars: number, name: string): number => Math.ceil((chars + name.length + 20) / CHARS_PER_TOKEN)
  const wrapped = (chars: number, name: string): number => {
    const tokens = whole(chars, name)
    return tokens > searchedOver ? SEARCHED_TOKENS : tokens
  }
  return attachments.reduce(
    (total, a, i) => {
      if (a.kind === 'image') return total + imageTokens
      // An Office file goes as its text; until main has read it, its zipped size is a guess.
      if (a.kind === 'document') {
        const pictures =
          seesImages && !a.noPictures ? (a.document?.pictures?.filter((p) => !p.unreadable).length ?? 0) : 0
        return (
          total +
          wrapped(a.document?.chars ?? a.data.byteLength, a.name) +
          Math.min(pictures, PICTURES_A_FILE) * IMAGE_TOKENS
        )
      }
      // Audio goes as its transcript; until it has one, it adds nothing.
      if (a.kind === 'audio') return total + (a.audio ? wrapped(a.audio.transcript.length, a.name) : 0)
      if (a.kind === 'folder' || a.kind === 'chat' || a.kind === 'skill')
        return total + whole(a.data.byteLength, a.name)
      if (a.kind !== 'pdf') return total + wrapped(a.data.byteLength, a.name)
      // Until main has read it, guess one page.
      const pdf = a.pdf ?? { pages: 1, chars: 0 }
      return total + (pdfAsFile(i) ? pdf.pages * PDF_PAGE_TOKENS : wrapped(pdf.chars + pdf.pages * 12, a.name))
    },
    MESSAGE_TOKENS + estimateTextTokens(text.trim()),
  )
}

/**
 * The composer's counter: the chat and what you're typing, against what the model can read
 * ("12K / 136K"). Without a known limit, just your message ("~200"). Null when there's nothing to count.
 */
export function composerCount(input: {
  chat: ContextSize | null
  draft: number
  modelName: string
}): { label: string; title: string; level: ContextSize['level'] } | null {
  const { chat, draft, modelName } = input
  const count = (n: number): string => n.toLocaleString('en-US')
  if (!chat) {
    if (!draft) return null
    return { label: `~${formatTokens(draft)}`, title: `About ${count(draft)} tokens in your message`, level: 'ok' }
  }
  const total = chat.tokens + draft
  const share = total / chat.limit
  return {
    label: `${formatTokens(total)} / ${formatTokens(chat.limit)}`,
    title: [
      draft
        ? `About ${count(total)} tokens: the chat (${count(chat.tokens)}) and your message (${count(draft)})`
        : `About ${count(total)} tokens in the chat`,
      `${modelName} can read ${count(chat.limit)}. Every reply sends all of it again.`,
      'An estimate. ⌘K → Chat info says where it goes.',
    ].join('\n'),
    level: share >= 1 ? 'over' : share >= NEAR_LIMIT ? 'near' : 'ok',
  }
}
