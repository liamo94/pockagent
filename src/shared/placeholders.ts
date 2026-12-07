/**
 * Placeholders in a saved prompt's text, filled in when it runs: `{{selection}}` (the text ⌃⌥A
 * acts on), `{{clipboard}}` and `{{date}}`. Spaces inside the braces are fine; anything else in
 * braces stays as you typed it. See docs/concepts/prompts.md.
 */

const PLACEHOLDER = /\{\{\s*(selection|clipboard|date)\s*\}\}/g

export type PlaceholderName = 'selection' | 'clipboard' | 'date'

/** Which placeholders `text` has, so the clipboard is only read for a prompt that asks for it. */
export function placeholdersIn(text: string): Set<PlaceholderName> {
  return new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] as PlaceholderName))
}

/**
 * Fills the placeholders in one pass, so a clipboard that holds `{{date}}` stays as it is. Without
 * a `selection` (a prompt run in the window), `{{selection}}` is taken out and `selectionAt` says
 * where the first one was, for the caret: that's where you type or paste the text.
 */
export function fillPlaceholders(
  text: string,
  values: { selection?: string; clipboard: string; date: string },
): { text: string; selectionAt: number | null } {
  let selectionAt: number | null = null
  // How much longer the filled text is than `text`, up to where this match starts.
  let shift = 0
  const filled = text.replace(PLACEHOLDER, (match: string, name: PlaceholderName, offset: number) => {
    const value = name === 'selection' ? (values.selection ?? '') : values[name]
    if (name === 'selection' && values.selection === undefined) selectionAt ??= offset + shift
    shift += value.length - match.length
    return value
  })
  return { text: filled, selectionAt }
}

/**
 * `{{date}}`: today, written out in the app's language and format ("Monday, 7 December 2026").
 * Main passes Electron's `app.getLocale()`, the locale the window uses by default, so both agree.
 */
export const today = (now = new Date(), locale?: string): string =>
  now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
