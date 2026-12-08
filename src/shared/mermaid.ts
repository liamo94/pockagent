import { foldKey } from './open-folds'

/**
 * Mermaid diagrams in replies: a ```` ```mermaid ```` block is drawn once it's finished, with a
 * toggle to see its source. The UI loads Mermaid itself (renderer/src/lib/mermaid.ts) the first
 * time a reply has one; these are the parts that don't need it.
 */

export const isMermaid = (language: string | undefined): boolean => language?.toLowerCase() === 'mermaid'

/** The app's colours a diagram is drawn in, read from the theme's CSS variables as `rgb(…)`. */
export interface DiagramColors {
  background: string
  foreground: string
  card: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  primary: string
  secondary: string
  border: string
  destructive: string
  fontFamily: string
}

/**
 * Mermaid's `base` theme, the one meant for changing, fed from the app's theme: nodes in the
 * accent colour with a primary border, lines and labels in muted text, on the card colour.
 * Mermaid works out the rest (clusters, notes' borders, actors) from these.
 */
export function mermaidThemeVariables(colors: DiagramColors, dark: boolean): Record<string, string | boolean> {
  return {
    darkMode: dark,
    background: colors.card,
    fontFamily: colors.fontFamily,
    fontSize: '13px',
    textColor: colors.foreground,
    primaryColor: colors.accent,
    primaryTextColor: colors.accentForeground,
    primaryBorderColor: colors.primary,
    secondaryColor: colors.secondary,
    secondaryTextColor: colors.foreground,
    secondaryBorderColor: colors.mutedForeground,
    tertiaryColor: colors.muted,
    tertiaryTextColor: colors.foreground,
    tertiaryBorderColor: colors.mutedForeground,
    lineColor: colors.mutedForeground,
    noteBkgColor: colors.muted,
    noteTextColor: colors.foreground,
    noteBorderColor: colors.mutedForeground,
    edgeLabelBackground: colors.card,
    clusterBkg: colors.muted,
    clusterBorder: colors.mutedForeground,
    errorBkgColor: colors.card,
    errorTextColor: colors.destructive,
  }
}

/**
 * Mermaid's error in a line: its first, as `Parse error on line 3` or `No diagram type detected…`.
 * The rest (the line, a caret, what it expected) is for hovering.
 */
export const diagramError = (message: string): string =>
  (message.split('\n')[0] ?? '').replace(/[:.]\s*$/, '').trim() || 'Mermaid couldn’t read it'

/** A short, stable name for some text, so a diagram can be found by its source. */
export function hashText(text: string): string {
  // FNV-1a, 32 bits.
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

/**
 * The store key for whether a diagram shows its source (shared/open-folds.ts), by its message and
 * its source, so it holds wherever the block lands in the reply. Two identical diagrams in one
 * reply switch together.
 */
export const diagramKey = (messageId: string, source: string): string =>
  foldKey(messageId, `mermaid-${hashText(source)}`)

/** A drawn diagram's own size, from its SVG's `viewBox`, for the enlarged view and for images. */
export function diagramSize(svg: string): { width: number; height: number } | null {
  const viewBox = /<svg\b[^>]*\bviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg)
  if (!viewBox) return null
  const [width, height] = [Number(viewBox[1]), Number(viewBox[2])]
  return width > 0 && height > 0 ? { width, height } : null
}

/**
 * The diagram as a file of its own: its own width and height instead of filling its container,
 * which an image viewer or a canvas reads as zero, and the XML declaration a file starts with.
 */
export function standaloneSvg(svg: string): string {
  const size = diagramSize(svg)
  if (!size) return svg
  const sized = svg.replace(/<svg\b[^>]*>/, (tag) =>
    tag
      .replace(/\s(width|height)="[^"]*"/g, '')
      .replace(/\sstyle="[^"]*"/, '')
      .replace(/^<svg/, `<svg width="${size.width}" height="${size.height}"`),
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n${sized}`
}
