import { describe, expect, it } from 'vitest'
import { chatPlace, filterChoices, filterName, inFilter, placeMatches, readFilter } from './chat-filter'
import type { Chat, Project } from './types'

const chat = (id: string, folder: string | null, lastActiveAt = 0, tags: string[] = []): Chat =>
  ({ id, folder, lastActiveAt, tags }) as Chat
const mangle = { id: 'p1', name: 'mangle', folder: '/u/dev/mangle' } as Project
const empty = { id: 'p2', name: 'Empty', folder: '/u/empty' } as Project

describe('chats by folder', () => {
  const chats = [
    chat('a', '/u/dev/mangle', 5),
    chat('b', '/u/dev/mangle/src', 9),
    chat('c', '/u/docs/taxes', 7),
    chat('d', null, 8),
    chat('e', '/u/docs/taxes', 1),
  ]

  it('filters to a project, folders inside it too, or to one folder', () => {
    const project = { kind: 'project', id: 'p1' } as const
    expect(chats.filter((c) => inFilter(c, project, [mangle])).map((c) => c.id)).toEqual(['a', 'b'])
    const taxes = { kind: 'folder', path: '/u/docs/taxes' } as const
    expect(chats.filter((c) => inFilter(c, taxes, [mangle])).map((c) => c.id)).toEqual(['c', 'e'])
    expect(chats.filter((c) => inFilter(c, null, [mangle]))).toHaveLength(5)
  })

  it('offers projects, then other folders, most recently active first, with their chats', () => {
    expect(filterChoices(chats, [empty, mangle], '/u')).toEqual([
      { filter: { kind: 'project', id: 'p1' }, name: 'mangle', where: '~/dev/mangle', chats: 2 },
      { filter: { kind: 'project', id: 'p2' }, name: 'Empty', where: '~/empty', chats: 0 },
      { filter: { kind: 'folder', path: '/u/docs/taxes' }, name: 'taxes', where: '~/docs/taxes', chats: 2 },
      { filter: { kind: 'no-folder' }, name: 'No project', where: '', chats: 1 },
    ])
    // A temporary chat's folder isn't offered, and it isn't counted.
    const temporary = { ...chat('t', '/u/secret', 10), temporary: true }
    expect(filterChoices([...chats, temporary, { ...temporary, folder: '/u/dev/mangle' }], [mangle], '/u')).toEqual([
      { filter: { kind: 'project', id: 'p1' }, name: 'mangle', where: '~/dev/mangle', chats: 2 },
      { filter: { kind: 'folder', path: '/u/docs/taxes' }, name: 'taxes', where: '~/docs/taxes', chats: 2 },
      { filter: { kind: 'no-folder' }, name: 'No project', where: '', chats: 1 },
    ])
  })

  it('colours a folder the same for every chat in it, and a project for every folder in it', () => {
    const color = (c: Chat, projects = [mangle]): number | undefined => chatPlace(c, projects)?.color
    expect(color(chats[2]!)).toBe(color(chats[4]!))
    expect(color(chats[0]!)).toBe(color(chats[1]!))
    // A renamed project keeps its colour.
    expect(color(chats[1]!, [{ ...mangle, name: 'mangle 2' }])).toBe(color(chats[1]!))
    const paths = ['/u/a', '/u/b', '/u/dev/x', '/u/dev/y', '/u/docs', '/u/notes', '/u/site', '/u/tax']
    expect(new Set(paths.map((p) => color(chat('x', p)))).size).toBeGreaterThan(3)
  })

  it('names where a chat is, and finds chats by it', () => {
    expect(chatPlace(chats[1]!, [mangle])?.name).toBe('mangle')
    expect(chatPlace(chats[2]!, [mangle])?.name).toBe('taxes')
    expect(chatPlace(chats[3]!, [mangle])).toBeNull()
    expect(placeMatches(chats[1]!, 'Mangle', [mangle])).toBe(true)
    expect(placeMatches(chats[2]!, 'docs tax', [mangle])).toBe(true)
    expect(placeMatches(chats[2]!, 'mangle', [mangle])).toBe(false)
  })

  it('filters to a tag, offers tags after folders and finds chats by them (11.2)', () => {
    const tagged = [chat('a', '/u/dev/mangle', 5, ['work']), chat('b', null, 9, ['Work', 'tax']), chat('c', null, 2)]
    const work = { kind: 'tag', name: 'work' } as const
    expect(tagged.filter((c) => inFilter(c, work, [mangle])).map((c) => c.id)).toEqual(['a', 'b'])
    expect(filterChoices(tagged, [mangle], '/u')).toEqual([
      { filter: { kind: 'project', id: 'p1' }, name: 'mangle', where: '~/dev/mangle', chats: 1 },
      { filter: { kind: 'tag', name: 'Work' }, name: '#Work', where: 'Tag', chats: 2 },
      { filter: { kind: 'tag', name: 'tax' }, name: '#tax', where: 'Tag', chats: 1 },
      { filter: { kind: 'no-folder' }, name: 'No project', where: '', chats: 2 },
    ])
    expect(filterName(work, [])).toBe('#work')
    expect(placeMatches(tagged[1]!, '#tax', [])).toBe(true)
    expect(placeMatches(tagged[0]!, 'mangle work', [mangle])).toBe(true)
    expect(placeMatches(tagged[2]!, 'tax', [])).toBe(false)
  })

  it('offers chats with no folder, and ones that changed files, last (12.19)', () => {
    const changed = { ...chat('x', '/u/dev/mangle', 3), changedFiles: true }
    const list = [...chats, changed]
    expect(filterChoices(list, [mangle], '/u').slice(-2)).toEqual([
      { filter: { kind: 'no-folder' }, name: 'No project', where: '', chats: 1 },
      { filter: { kind: 'changed' }, name: 'Changed files', where: '', chats: 1 },
    ])
    expect(list.filter((c) => inFilter(c, { kind: 'no-folder' }, [mangle])).map((c) => c.id)).toEqual(['d'])
    expect(list.filter((c) => inFilter(c, { kind: 'changed' }, [mangle])).map((c) => c.id)).toEqual(['x'])
    expect(filterName({ kind: 'changed' }, [])).toBe('Changed files')
    // No folder anywhere: "No folder" would be every chat.
    expect(filterChoices([chat('n', null)], [], '/u')).toEqual([])
    expect(readFilter({ kind: 'no-folder' })).toEqual({ kind: 'no-folder' })
  })

  it('reads a saved filter, and nothing else', () => {
    expect(readFilter({ kind: 'project', id: 'p1' })).toEqual({ kind: 'project', id: 'p1' })
    expect(readFilter({ kind: 'tag', name: 'tax' })).toEqual({ kind: 'tag', name: 'tax' })
    expect(readFilter({ kind: 'folder', path: 3 })).toBeNull()
    expect(readFilter('x')).toBeNull()
  })
})
