import type { ImageModelV4, SharedV4ProviderOptions } from '@ai-sdk/provider'
import { generateImage } from 'ai'
import type { ModelPrice, ModelRef, TokenUsage } from '@shared/types'
import { describeError } from './errors'
import type { LogUsage } from './usage-meter'

/**
 * Image generation: text in, a picture out, from a model made only for that. Chat models like
 * Claude write words, not pictures, so a chat makes one by calling the make_image tool
 * (tools/make-image.ts): the chat model writes a detailed prompt from the conversation, and an image
 * model (OpenAI's, Gemini's or SpaceXSI's) draws it. An image model has its own AI SDK type and call
 * (`generateImage`), takes no conversation, only the one prompt, and is priced by the picture or by
 * its picture's tokens. Changing a picture (14.7) is the same call with the picture sent in beside
 * the prompt, which then says what to change. See docs/concepts/image-generation.md.
 */

/** An image model you can use, with what to log its pictures under. */
export interface ImageChoice {
  model: ImageModelV4
  ref: ModelRef
  /** What Settings calls it: "GPT Image 2.6". */
  name: string
  price?: ModelPrice
  options?: SharedV4ProviderOptions
}

/** The shapes a picture can be: the model picks by what's asked for, square when nothing is. */
export const IMAGE_SHAPES = ['square', 'portrait', 'landscape'] as const
export type ImageShape = (typeof IMAGE_SHAPES)[number]

/** Each shape as an aspect ratio, which every image model takes (a size in pixels isn't). */
const RATIOS: Record<ImageShape, `${number}:${number}`> = { square: '1:1', portrait: '2:3', landscape: '3:2' }

export interface MadePicture {
  data: Uint8Array
  mediaType: string
  /**
   * The prompt as the image model rewrote it, when it says: some rewrite what they're given before
   * drawing (DALL·E 3 always did).
   */
  revisedPrompt?: string
  usage: TokenUsage
}

/**
 * Makes one picture of `prompt` with `choice`, and logs what it cost under `chatId` (14.6); with
 * `from`, changes that picture as `prompt` says (14.7), keeping its shape unless `shape` is given.
 * Throws a sentence to show: the provider's refusal (a prompt its safety system turned down), or
 * why the call failed.
 */
export async function makePicture(
  input: {
    choice: ImageChoice
    prompt: string
    shape?: ImageShape
    from?: Uint8Array
    chatId: string
    signal?: AbortSignal
  },
  log: LogUsage,
  now: () => number = Date.now,
): Promise<MadePicture> {
  const { choice, prompt, signal, from } = input
  // A picture being changed keeps its own shape unless asked for another.
  const shape = input.shape ?? (from ? undefined : 'square')
  let result: Awaited<ReturnType<typeof generateImage>>
  try {
    result = await generateImage({
      model: choice.model,
      prompt: from ? { text: prompt, images: [from] } : prompt,
      ...(shape && { aspectRatio: RATIOS[shape] }),
      ...(choice.options && { providerOptions: choice.options }),
      ...(signal && { abortSignal: signal }),
      // One more try for a busy or failing server (a 429 or 5xx), not two: each try that works is
      // charged. A refusal (a 400) is never tried again, as it wouldn't get better.
      maxRetries: 1,
    })
  } catch (error) {
    if (signal?.aborted) throw new Error('Stopped before the picture was made.', { cause: error })
    throw new Error(`${choice.name} couldn’t make it. ${describeError(error)}`, { cause: error })
  }
  const usage = pictureUsage(result.usage, choice.price)
  log({ at: now(), chatId: input.chatId, kind: 'image', model: choice.ref, usage })
  return {
    data: result.image.uint8Array,
    mediaType: result.image.mediaType,
    ...revised(result.providerMetadata),
    usage,
  }
}

/**
 * What a picture used, with its price: the tokens when the provider counted them (OpenAI and Gemini
 * do, and charge by them), and the picture itself, which a model priced by the picture charges for.
 */
export function pictureUsage(
  counted: { inputTokens?: number | undefined; outputTokens?: number | undefined } | undefined,
  price: ModelPrice | undefined,
): TokenUsage {
  return {
    inputTokens: counted?.inputTokens ?? 0,
    outputTokens: counted?.outputTokens ?? 0,
    images: 1,
    ...(price && { price }),
  }
}

/** The prompt as the provider rewrote it, from its metadata (OpenAI's `revisedPrompt`). */
function revised(metadata: unknown): { revisedPrompt?: string } {
  if (typeof metadata !== 'object' || metadata === null) return {}
  for (const provider of Object.values(metadata as Record<string, { images?: unknown }>)) {
    const first = Array.isArray(provider?.images) ? (provider.images[0] as { revisedPrompt?: unknown }) : undefined
    if (typeof first?.revisedPrompt === 'string' && first.revisedPrompt.trim()) {
      return { revisedPrompt: first.revisedPrompt.trim() }
    }
  }
  return {}
}
