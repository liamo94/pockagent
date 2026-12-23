/**
 * Pictures the model makes (14.6): the make_image tool's name, and what it hands back, which the
 * reply shows as the picture itself rather than as a tool row. See core/ai/tools/make-image.ts.
 */

import type { ModelPrice, ProviderId } from './types'

export const MAKE_IMAGE_TOOL = 'make_image'

/** An image model make_image can use, for Settings → Tools: by its provider, which picks it. */
export interface ImageMaker {
  providerId: ProviderId
  /** The provider's name, a key's included: "OpenAI · Work". */
  provider: string
  /** The model's: "GPT Image 2.6". */
  name: string
  price?: ModelPrice
}

/** What a picture costs, for Settings: by the picture, or by its tokens. */
export function pictureCost(price: ModelPrice | undefined): string {
  if (!price) return 'free'
  if (price.image) return `${Math.round(price.image * 100)} cents a picture`
  return 'a few cents a picture'
}

/** What a make_image call made: the picture, kept with the reply, and how it was asked for. */
export interface MadeImage {
  /** The picture, an attachment of the reply: `pockagent-attachment://<id>`. */
  attachmentId: string
  /** What the chat model asked for: the prompt it wrote. */
  prompt: string
  /** The prompt as the image model rewrote it, when it says it did. */
  revisedPrompt?: string
  /** The image model that drew it: "GPT Image 2.6". */
  model: string
  /** The picture it changed (14.7), when it was a change: an attachment's ID. */
  editedFrom?: string
}

/** A make_image call's output, saved or as a harness passed it back (JSON text), or null. */
export function madeImageOf(output: unknown): MadeImage | null {
  let value = output
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null) return null
  const { attachmentId, prompt, revisedPrompt, model, editedFrom } = value as Partial<MadeImage>
  if (typeof attachmentId !== 'string' || typeof prompt !== 'string' || typeof model !== 'string') return null
  return {
    attachmentId,
    prompt,
    model,
    ...(typeof revisedPrompt === 'string' && { revisedPrompt }),
    ...(typeof editedFrom === 'string' && { editedFrom }),
  }
}

/** A file name for a made picture, from the first words of its prompt: "A red fox in the snow". */
export function madeImageName(prompt: string): string {
  const words = prompt
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 8)
    .join(' ')
  const name = words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words
  return name || 'Picture'
}
