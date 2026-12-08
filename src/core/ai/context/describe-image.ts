import { generateText, type LanguageModel } from 'ai'
import type { ReasoningLevel } from '@shared/types'
import { PROMPTS } from '../prompts'

/**
 * Describing images: a model that can see writes down what an image shows, once, when you ask, and
 * a model that can't see gets that description in the image's place (build-context.ts), rather than
 * a line saying there was one. It's the same idea as transcription: turn an input a model can't
 * take into text it can. See docs/concepts/context.md.
 */

/** The most a description runs to: a dense chart or screenshot needs room, but not a reply's worth. */
const MAX_DESCRIPTION_TOKENS = 1500

export async function describeImage(
  model: LanguageModel,
  image: { mediaType: string; data: Uint8Array },
  reasoning: ReasoningLevel,
): Promise<string> {
  const { text } = await generateText({
    model,
    reasoning,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'file', data: image.data, mediaType: image.mediaType },
          { type: 'text', text: PROMPTS.describeImage },
        ],
      },
    ],
    maxOutputTokens: MAX_DESCRIPTION_TOKENS,
  })
  return text.trim()
}
