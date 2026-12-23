import { describe, expect, it } from 'vitest'
import type { KnowledgeFound, KnowledgePassage } from '../knowledge/knowledge-index'
import { knowledgeTools } from './knowledge'

const passage = (
  path: string,
  number: number,
  text: string,
  extra: Partial<KnowledgePassage> = {},
): KnowledgePassage => ({
  path,
  number,
  text,
  hash: `${path}#${number}`,
  ...extra,
})

const files: Record<string, KnowledgePassage[]> = {
  'notes/lease.pdf': [1, 2, 3].map((n) => passage('notes/lease.pdf', n, `Lease part ${n}.`, { page: n })),
  'garden.md': [passage('garden.md', 1, 'Water the tomatoes.', { section: 'Tomatoes' })],
}

function tools(found: KnowledgeFound) {
  const asked: { query: string; chatId?: string }[] = []
  const [search, read] = knowledgeTools({
    project: 'Home',
    search: async (query, _top, chatId) => {
      asked.push({ query, ...(chatId && { chatId }) })
      return found
    },
    files: async () => Object.keys(files),
    passages: async (path) => files[path]!,
  })
  const context = { signal: new AbortController().signal, reply: { chatId: 'c1', messageId: 'm1' } }
  return {
    asked,
    search: (query: string) => search!.execute({ query }, context) as Promise<string>,
    read: (input: { file: string; from?: number; to?: number }) => read!.execute(input, context) as Promise<string>,
    search_: search!,
  }
}

describe('knowledgeTools', () => {
  it('returns the passages found as files to cite, by path, page and heading', async () => {
    const t = tools({
      passages: [files['garden.md']![0]!, files['notes/lease.pdf']![1]!, files['notes/lease.pdf']![0]!],
    })
    const out = await t.search('tomatoes')
    expect(t.asked).toEqual([{ query: 'tomatoes', chatId: 'c1' }])
    expect(out).toContain('<file name="garden.md" passages="1">')
    expect(out).toContain('[Passage 1 · Tomatoes]\nWater the tomatoes.')
    expect(out).toContain('<file name="notes/lease.pdf" passages="2, 1">')
    expect(out).toContain('[Passage 2 · page 2]')
    expect(t.search_).toMatchObject({ needsApproval: false, readsOutside: true })
  })

  it('says when it searched by keyword only, and when nothing matched', async () => {
    expect(await tools({ passages: [], keywordOnly: 'No embedding model.' }).search('x')).toBe(
      '[Searched by keyword only. No embedding model.]\nNothing in Home’s knowledge folder matches. Try other words, or say the files don’t cover it.',
    )
  })

  it('reads a file’s passages by its path or its name', async () => {
    const t = tools({ passages: [] })
    expect(await t.read({ file: 'lease.pdf', from: 2, to: 3 })).toContain('passages="2, 3"')
    const one = await t.read({ file: 'notes/lease.pdf' })
    expect(one).toContain('passages="1"')
    expect(one).toContain('[Read to passage 1 of 3; ask for 2 onwards to go on.]')
    await expect(t.read({ file: 'lease.pdf', from: 9 })).rejects.toThrow(
      '“notes/lease.pdf” has 3 passages; there’s no passage 9.',
    )
    await expect(t.read({ file: 'missing.md' })).rejects.toThrow(
      'There’s no file “missing.md” in Home’s knowledge folder.',
    )
  })
})
