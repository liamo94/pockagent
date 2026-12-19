/** A run of a tooltip's words, or one shortcut in it ("⇧⌘N"), which shows as keys. */
export type TipPart = { text: string } | { keys: string }

/**
 * A shortcut as formatShortcut writes one: modifiers, then a key. A named key (Space, F5) or one
 * character, but not "⌘-click", where the "-" joins a word. A comma or full stop is a key only at
 * a bracket or the end, "Settings (⌘,)", so "with ⌘, ⌥ or ⇧" stays words.
 */
const SHORTCUT = /[⌃⌥⇧⌘]+(?:Space|Tab|Esc|Return|Delete|F\d{1,2}|[,.;:](?=\)|$)|[^\s,.;:()](?![A-Za-z]))/gu

/**
 * Splits a tooltip into words and shortcuts, so the shortcuts can show as keys (Liam's list:
 * "code blocks for shortcuts"). A shortcut alone in brackets, " (⇧⌘N)" as useShortcutHint adds
 * it, loses the brackets: the key already sets it apart.
 */
export function splitShortcuts(text: string): TipPart[] {
  const parts: TipPart[] = []
  let at = 0
  for (const match of text.matchAll(SHORTCUT)) {
    let start = match.index
    let end = start + match[0].length
    const bracketed = text[start - 1] === '(' && text[end] === ')'
    if (bracketed) {
      start -= 1
      end += 1
    }
    const before = text.slice(at, start)
    if (before) parts.push({ text: before })
    parts.push({ keys: match[0] })
    at = end
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}
