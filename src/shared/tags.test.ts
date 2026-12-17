import { describe, expect, it } from 'vitest'
import { allTags, existingTag, hasTag, renamedTag, TAG_COLORS, tagColor, tagName, withoutTag, withTag } from './tags'
import type { Chat } from './types'

const chat = (id: string, tags: string[], lastActiveAt: number, more: Partial<Chat> = {}): Chat =>
  ({ id, tags, lastActiveAt, temporary: false, ...more }) as Chat

describe('tags (11.2)', () => {
  it('reads a name from what you typed', () => {
    expect(tagName('  #tax   returns ')).toBe('tax returns')
    expect(tagName('##')).toBeNull()
    expect(tagName('   ')).toBeNull()
    expect(tagName('x'.repeat(50))).toHaveLength(40)
  })

  it('adds, removes and renames whatever the case', () => {
    expect(withTag(['tax'], 'Tax')).toEqual(['tax'])
    expect(withTag(['tax'], 'travel')).toEqual(['tax', 'travel'])
    expect(withoutTag(['tax', 'travel'], 'TAX')).toEqual(['travel'])
    expect(hasTag({ tags: ['Tax'] }, 'tax')).toBe(true)
    expect(renamedTag(['tax', 'travel'], 'TAX', 'money')).toEqual(['money', 'travel'])
    // Renaming into a tag it has already leaves it once.
    expect(renamedTag(['tax', 'money'], 'tax', 'Money')).toEqual(['Money'])
  })

  it('lists every tag, most recently used first, leaving out temporary chats', () => {
    const chats = [
      chat('a', ['tax'], 1),
      chat('b', ['Travel', 'tax'], 3),
      chat('c', ['travel'], 2, { archivedAt: 5 }),
      chat('d', ['secret'], 9, { temporary: true }),
    ]
    expect(allTags(chats)).toEqual([
      { name: 'Travel', chats: 2, at: 3 },
      { name: 'tax', chats: 2, at: 3 },
    ])
    expect(existingTag(chats, 'TRAVEL')).toBe('Travel')
    expect(existingTag(chats, 'books')).toBe('books')
  })
})

describe('tag colours (Liam\'s list)', () => {
  it('gives a tag the same colour every time, whatever its case', () => {
    expect(tagColor('Tax')).toBe(tagColor('tax'))
    expect(tagColor('work')).toBe(tagColor('work'))
  })

  it('spreads tags over every colour', () => {
    const names = ['work', 'test', 'travel', 'tax', 'ideas', 'home', 'reading', 'music', 'code', 'food', 'health']
    for (const name of names) expect(tagColor(name)).toBeGreaterThanOrEqual(0)
    expect(new Set(names.map(tagColor)).size).toBeGreaterThan(3)
    expect(Math.max(...names.map(tagColor))).toBeLessThan(TAG_COLORS)
  })
})
