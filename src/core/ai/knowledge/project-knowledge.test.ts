import { describe, expect, it, vi } from 'vitest'
import type { Project } from '@shared/types'
import { ProjectKnowledge } from './project-knowledge'

const project = (id: string, folder: string, knowledge: string | null): Project => ({
  id,
  name: id,
  folder,
  instructions: '',
  notes: [],
  agentFiles: false,
  knowledge,
  model: null,
  reasoning: null,
  personaId: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
})

function setup() {
  const index = {
    index: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    search: vi.fn(async () => ({ passages: [] })),
    files: vi.fn(() => ['a.md']),
    passagesOf: vi.fn(() => []),
  }
  return { index, knowledge: new ProjectKnowledge(index) }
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
