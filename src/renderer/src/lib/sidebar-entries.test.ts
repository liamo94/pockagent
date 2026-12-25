import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import { entryHeight, entryIndex, sidebarEntries } from './sidebar-entries'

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
