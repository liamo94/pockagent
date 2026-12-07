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
 * a `selection`, `{{selection}}` is taken out. `selectionAt` says where the first one's text starts,
 * for the caret in the window.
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
    if (name === 'selection') selectionAt ??= offset + shift
    shift += value.length - match.length
    return value
  })
  return { text: filled, selectionAt }
}

/**
 * A saved prompt run in the window, with what's already in the composer. With `{{selection}}`,
 * the composer's text goes there, as typed, and the caret after it: in the gap, when there's
 * none, to type or paste the text. Without one, the prompt goes ahead of the text, a blank line
 * apart, and the caret at the end (null).
 */
export function fillInComposer(
  prompt: string,
  composer: string,
  values: { clipboard: string; date: string },
): { text: string; caret: number | null } {
  if (!placeholdersIn(prompt).has('selection')) {
    return { text: [fillPlaceholders(prompt, values).text, composer].filter(Boolean).join('\n\n'), caret: null }
  }
  const filled = fillPlaceholders(prompt, { ...values, selection: composer })
  return { text: filled.text, caret: filled.selectionAt! + composer.length }
}

/**
 * `{{date}}`: today, written out in the app's language and format ("Monday, 7 December 2026").
 * Main passes Electron's `app.getLocale()`, the locale the window uses by default, so both agree.
 */
export const today = (now = new Date(), locale?: string): string =>
  now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
