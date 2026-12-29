import { describe, expect, it, vi } from 'vitest'
import { NO_WORKTREES, type Project } from '@shared/types'
import type { Watch } from './folder-watch'
import { ProjectKnowledge } from './project-knowledge'

const project = (id: string, folder: string, knowledge: string | null): Project => ({
  id,
  name: id,
  folder,
  instructions: '',
  notes: [],
  agentFiles: false,
  knowledge,
  worktrees: NO_WORKTREES,
  model: null,
  reasoning: null,
  personaId: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
})

function setup() {
  const watched = new Map<string, (path: string | null) => void>()
  const watch: Watch = (folder, onChange) => {
    watched.set(folder, onChange)
    return { close: () => watched.delete(folder) }
  }
  const index = {
    index: vi.fn(async () => {}),
    indexAgain: vi.fn(async () => {}),
    changed: vi.fn(),
    remove: vi.fn(async () => {}),
    prune: vi.fn<(inUse: () => Set<string>) => Promise<void>>(async () => {}),
    search: vi.fn(async () => ({ passages: [] })),
    files: vi.fn(() => ['a.md']),
    passagesOf: vi.fn(() => []),
  }
  return { index, watched, knowledge: new ProjectKnowledge(index, watch) }
}

describe('ProjectKnowledge', () => {
  it('indexes a folder a project starts using, and forgets one none uses any more', () => {
    const { index, knowledge } = setup()
    knowledge.sync([project('home', '/u/home', '/u/notes'), project('work', '/u/work', null)])
    expect(index.index.mock.calls).toEqual([['/u/notes']])
    // Two projects sharing a folder: it stays while either uses it.
    knowledge.sync([project('home', '/u/home', '/u/notes'), project('work', '/u/work', '/u/notes')])
    knowledge.sync([project('home', '/u/home', null), project('work', '/u/work', '/u/notes')])
    expect(index.index).toHaveBeenCalledTimes(1)
    expect(index.remove).not.toHaveBeenCalled()
    knowledge.sync([project('work', '/u/work', '/u/papers')])
    expect(index.index.mock.calls.at(-1)).toEqual(['/u/papers'])
    expect(index.remove.mock.calls).toEqual([['/u/notes']])
    // Folders kept from before that no project uses are tidied once, the first time (Review).
    expect(index.prune).toHaveBeenCalledTimes(1)
    expect([...index.prune.mock.calls[0]![0]()]).toEqual(['/u/papers'])
  })

  it('watches each folder while a project uses it, and reads it again when it changes (14.10)', () => {
    vi.useFakeTimers()
    try {
      const { index, watched, knowledge } = setup()
      knowledge.sync([project('home', '/u/home', '/u/notes')])
      expect([...watched.keys()]).toEqual(['/u/notes'])
      watched.get('/u/notes')!('garden.md')
      watched.get('/u/notes')!('garden.md')
      vi.advanceTimersByTime(1999)
      expect(index.changed).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(index.changed.mock.calls).toEqual([['/u/notes']])
      knowledge.sync([project('home', '/u/home', '/u/papers')])
      expect([...watched.keys()]).toEqual(['/u/papers'])
      // Index again watches it again, if it had gone.
      knowledge.sync([])
      knowledge.indexAgain('/u/papers')
      expect([...watched.keys()]).toEqual(['/u/papers'])
      expect(index.indexAgain).toHaveBeenCalledWith('/u/papers')
      knowledge.close()
      expect(watched.size).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives a chat in a project with a knowledge folder the tools to search it', async () => {
    const { index, knowledge } = setup()
    knowledge.sync([project('home', '/u/home', '/u/notes'), project('work', '/u/work', null)])
    expect(knowledge.toolsFor({ folder: '/u/work/app' })).toEqual([])
    expect(knowledge.toolsFor({ folder: null })).toEqual([])
    const [search] = knowledge.toolsFor({ folder: '/u/home/garden' })
    expect(search?.name).toBe('search_knowledge')
    await search!.execute(
      { query: 'roses' },
      { signal: new AbortController().signal, reply: { chatId: 'c', messageId: 'm' } },
    )
    expect(index.search).toHaveBeenCalledWith('/u/notes', 'roses', 8, 'c')
  })
})
