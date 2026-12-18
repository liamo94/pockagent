/** Colours as the themes write them, and WCAG's contrast between two. */

/** Red, green and blue from 0 to 255, and alpha from 0 to 1. */
export type Rgba = [number, number, number, number]

/** `#rgb`, `#rrggbb` or `rgb(r g b / a)`; null for anything else. */
export function parseColour(text: string): Rgba | null {
  const s = text.trim()
  let m = /^#([0-9a-f]{6})$/i.exec(s)
  if (m) return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16)).concat(1) as Rgba
  m = /^#([0-9a-f]{3})$/i.exec(s)
  if (m) return [0, 1, 2].map((i) => parseInt(m![1]![i]!.repeat(2), 16)).concat(1) as Rgba
  m = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(s)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
  return null
}

/** A see-through colour as it looks on top of a solid one. */
export function over(top: Rgba, under: Rgba): Rgba {
  const [r, g, b, a] = top
  return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1]
}

/** WCAG's relative luminance, 0 for black to 1 for white. */
export function luminance([r, g, b]: Rgba): number {
  const linear = (v: number): number => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** WCAG's contrast ratio, 1 to 21: 4.5 is AA for text, 3 for controls' edges and large text. */
export function contrast(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}
