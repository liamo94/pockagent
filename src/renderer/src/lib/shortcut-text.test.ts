import { describe, expect, it } from 'vitest'
import { splitShortcuts } from './shortcut-text'

/** Keys in [brackets], to read the parts at a glance. */
const show = (text: string): string =>
  splitShortcuts(text)
    .map((part) => ('keys' in part ? `[${part.keys}]` : part.text))
    .join('')

describe('splitShortcuts', () => {
  it('takes a bracketed shortcut out of its brackets', () => {
    expect(show('Kept in memory only (⇧⌘N)')).toBe('Kept in memory only [⇧⌘N]')
    expect(show('Save (⌘↩)')).toBe('Save [⌘↩]')
    expect(show('Smaller text (⌘−)')).toBe('Smaller text [⌘−]')
    expect(show('Settings (⌘,)')).toBe('Settings [⌘,]')
    expect(show('Stop (⌘.)')).toBe('Stop [⌘.]')
  })

  it('finds shortcuts mid-sentence, named keys too', () => {
    expect(show('Bookmarked: ⌘K → Bookmarks… finds it')).toBe('Bookmarked: [⌘K] → Bookmarks… finds it')
    expect(show('⌘+ and ⌘− anywhere, ⌘0 back to 100%')).toBe('[⌘+] and [⌘−] anywhere, [⌘0] back to 100%')
    expect(show('Open (⌃⌥Space)')).toBe('Open [⌃⌥Space]')
    expect(show('Search chats (/ or ⌘K)')).toBe('Search chats (/ or [⌘K])')
  })

  it('leaves words alone', () => {
    expect(show('app.ts, ⌘-click to open')).toBe('app.ts, ⌘-click to open')
    expect(show('An arrow with ⌘, ⌥ or ⇧')).toBe('An arrow with ⌘, ⌥ or ⇧')
    expect(show('No shortcut here')).toBe('No shortcut here')
    expect(splitShortcuts('')).toEqual([])
  })
})
