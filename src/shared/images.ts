/** What images models are sent as: the types and size every provider takes. */

/** Image types both Anthropic and OpenAI accept. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

/**
 * Images are sent at most this big on their longest side. Anthropic shrinks anything larger to
 * about this size before the model sees it, so extra pixels only cost upload time and tokens.
 */
export const MAX_IMAGE_EDGE = 1568
/** Anthropic refuses images over 5 MB; this leaves room. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024
