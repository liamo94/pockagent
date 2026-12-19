/** Colours as the themes write them, and WCAG's contrast between two. */

/** Red, green and blue from 0 to 255, and alpha from 0 to 1. */
export type Rgba = [number, number, number, number]

/**
 * `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or `rgb(r g b / a)`; null for anything else. The built
 * app's CSS is minified, so the page reads back `#fafafaeb` for `rgb(250 250 250 / 0.92)`.
 */
export function parseColour(text: string): Rgba | null {
  const s = text.trim()
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s)
  if (m) {
    const digits = m[1]!.length <= 4 ? [...m[1]!].map((d) => d + d).join('') : m[1]!
    const [r, g, b, a = 255] = digits.match(/../g)!.map((pair) => parseInt(pair, 16))
    return [r!, g!, b!, a / 255]
  }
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

/** `#rrggbb` for a solid colour. */
export function hex([r, g, b]: Rgba): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}

/** As `css` writes it, so a colour checked for contrast is the one the page gets. */
export const round = ([r, g, b, a]: Rgba): Rgba => [
  Math.round(r),
  Math.round(g),
  Math.round(b),
  Math.round(a * 100) / 100,
]

/** `#rrggbb` for a solid colour, `rgb(r g b / a)` for a see-through one, as the themes write them. */
export function css(colour: Rgba): string {
  const [r, g, b, a] = round(colour)
  return a === 1 ? hex(colour) : `rgb(${r} ${g} ${b} / ${a})`
}

/** `a` with `amount` (0 to 1) of `b` mixed in; `a`'s own alpha. */
export function mix(a: Rgba, b: Rgba, amount: number): Rgba {
  return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * amount).concat(a[3]) as Rgba
}
