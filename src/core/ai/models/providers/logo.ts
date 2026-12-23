import type { BrandMark } from '@shared/types'

/**
 * A brand mark that's one shape in one colour, in the colours its brand uses (13.8): black or a
 * brand colour on light backgrounds, white or another on dark ones. The shapes come from Lobe
 * Icons (MIT) or the brand's own files.
 */
export function brandMark(
  d: string,
  colours: { light: string; dark?: string },
  options: { viewBox?: string; evenOdd?: boolean } = {},
): BrandMark {
  const path = (fill: string): string =>
    `<path d="${d}" fill="${fill}"${options.evenOdd === false ? '' : ' fill-rule="evenodd"'}/>`
  return {
    viewBox: options.viewBox ?? '0 0 24 24',
    light: path(colours.light),
    ...(colours.dark && { dark: path(colours.dark) }),
  }
}

/** Black on light backgrounds and white on dark: how OpenAI, SpaceXSI and Ollama ship their marks. */
export const BLACK_AND_WHITE = { light: '#000000', dark: '#FFFFFF' }
