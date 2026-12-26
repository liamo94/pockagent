import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import { anchorAt, cameRows, entryHeight, entryIndex, heldEntry, sidebarEntries } from './sidebar-entries'

const chat = (id: string): Chat => ({ id }) as Chat
const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(chat) as [Chat, Chat, Chat, Chat, Chat]
const base = {
  found: null,
  pinned: [a],
  unpinned: [b, c, d],
  archived: [e],
  headings: new Map([
    ['b', 'Today'],
    ['d', 'October'],
  ]),
  dragging: false,
  showArchived: false,
}
const shape = (entries: ReturnType<typeof sidebarEntries>) =>
  entries.map((x) => (x.kind === 'row' ? `${x.key}${x.heading ? `:${x.heading}` : ''}` : x.kind))

describe('sidebarEntries', () => {
  it('lists Pinned as one block, then each chat under its date heading, then Done', () => {
    expect(shape(sidebarEntries(base))).toEqual(['pinned', 'b:Today', 'c', 'd:October', 'done'])
    const rows = sidebarEntries(base).filter((x) => x.kind === 'row')
    expect(rows.every((x) => x.drags && !x.searching)).toBe(true)
  })

  it('lists Done’s chats under it once it’s opened, not dragged', () => {
    const entries = sidebarEntries({ ...base, showArchived: true })
    expect(shape(entries)).toEqual(['pinned', 'b:Today', 'c', 'd:October', 'done', 'e'])
    expect(entries.at(-1)).toMatchObject({ kind: 'row', key: 'e' })
    expect(entries.at(-1)).not.toHaveProperty('drags')
  })

  it('has a place to drop a first pin only while a row is dragged and nothing’s pinned', () => {
    expect(shape(sidebarEntries({ ...base, pinned: [], dragging: true }))[0]).toBe('pin-here')
    expect(shape(sidebarEntries({ ...base, pinned: [], dragging: false }))[0]).toBe('b:Today')
    expect(shape(sidebarEntries({ ...base, dragging: true }))[0]).toBe('pinned')
  })

  it('has no Pinned or Done when there are none', () => {
    expect(shape(sidebarEntries({ ...base, pinned: [], archived: [] }))).toEqual(['b:Today', 'c', 'd:October'])
  })

  it('shows a search’s results alone, in their order, with no headings', () => {
    const found = [
      { chat: e, snippet: 'in Done' },
      { chat: b, snippet: null },
    ]
    const entries = sidebarEntries({ ...base, found })
    expect(shape(entries)).toEqual(['e', 'b'])
    expect(entries[0]).toMatchObject({ kind: 'row', snippet: 'in Done', searching: true })
  })
})

describe('entryIndex', () => {
  it('finds a chat’s row, or the Pinned block a pinned chat is in', () => {
    const entries = sidebarEntries(base)
    expect(entryIndex(entries, base.pinned, 'c')).toBe(2)
    expect(entryIndex(entries, base.pinned, 'a')).toBe(0)
    expect(entryIndex(entries, base.pinned, 'e')).toBe(-1)
    expect(entryIndex(entries, base.pinned, null)).toBe(-1)
  })
})

describe('entryHeight', () => {
  it('guesses a row, its heading and Pinned by the density', () => {
    const [pinned, today, plain] = sidebarEntries(base)
    expect(entryHeight(plain!, false, 1)).toBe(50)
    expect(entryHeight(today!, false, 1)).toBe(81)
    expect(entryHeight(plain!, true, 1)).toBe(24)
    expect(entryHeight(pinned!, false, 3)).toBe(24 + 3 * 50 + 17)
  })
})

describe('heldEntry', () => {
  // The list a b c d e f (no Pinned, no headings), scrolled so c is at the top of the view, 7 px past its start.
  const rows = (ids: string[]) =>
    sidebarEntries({ ...base, pinned: [], archived: [], headings: new Map(), unpinned: ids.map(chat) })
  const keys = (entries: ReturnType<typeof rows>) => new Map(entries.map((x, i) => [x.key, i]))
  const before = rows(['a', 'b', 'c', 'd', 'e', 'f'])
  const held = anchorAt(before, 2, 7, 'list')!
  const hold = (ids: string[]) => {
    const entries = rows(ids)
    const at = heldEntry(entries, keys(entries), held)
    return at && { key: entries[at.index]!.key, past: at.past, pastHeading: at.pastHeading }
  }

  it('remembers the row at the top of the view and its neighbours', () => {
    expect(held).toEqual({ key: 'c', before: 'b', after: 'd', past: 7, view: 'list' })
  })

  it('holds that row when one above it moves to the top, or a new chat comes', () => {
    expect(hold(['b', 'a', 'c', 'd', 'e', 'f'])).toEqual({ key: 'c', past: 7, pastHeading: false })
    expect(hold(['new', 'a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ key: 'c', past: 7, pastHeading: false })
  })

  it('holds it when one below it moves to the top', () => {
    expect(hold(['d', 'a', 'b', 'c', 'e', 'f'])).toEqual({ key: 'c', past: 7, pastHeading: false })
    expect(hold(['e', 'a', 'b', 'c', 'd', 'f'])).toEqual({ key: 'c', past: 7, pastHeading: false })
  })

  it('brings the next row, past any heading it took over, to the top of the view when it’s the one that moved, or went', () => {
    expect(hold(['c', 'a', 'b', 'd', 'e', 'f'])).toEqual({ key: 'd', past: 0, pastHeading: true })
    expect(hold(['a', 'b', 'd', 'e', 'f'])).toEqual({ key: 'd', past: 0, pastHeading: true })
  })

  it('holds nothing when neither is there', () => {
    expect(hold(['a', 'b', 'e', 'f'])).toBeNull()
  })
})

describe('cameRows', () => {
  const rows = (ids: string[], pinned: string[] = []) =>
    sidebarEntries({ ...base, pinned: pinned.map(chat), archived: [], headings: new Map(), unpinned: ids.map(chat) })

  it('names the chats that just came, not the ones that moved or went', () => {
    expect(cameRows(rows(['a', 'b', 'c']), rows(['new', 'c', 'a']))).toEqual(['new'])
    expect(cameRows(rows(['a', 'b']), rows(['b', 'a']))).toEqual([])
  })

  it('leaves out Pinned, which isn’t a row', () => {
    expect(cameRows(rows(['a', 'b']), rows(['b'], ['a']))).toEqual([])
  })
})
