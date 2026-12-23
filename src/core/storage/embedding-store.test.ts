import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { normalised } from '../ai/embeddings'
import { EmbeddingStore } from './embedding-store'
import { isPlain, newDatabaseKey, opensWith } from './encryption'

const dirs: string[] = []
const file = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'embeddings-'))
  dirs.push(dir)
  return join(dir, 'embeddings.sqlite')
}
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe('EmbeddingStore', () => {
  it('keeps vectors by space and hash', () => {
    const store = new EmbeddingStore(':memory:')
    const a = normalised([1, 2, 3])
    store.put('openai:small@512', [
      { hash: 'a', vector: a },
      { hash: 'b', vector: normalised([3, 2, 1]) },
    ])
    store.put('ollama:nomic', [{ hash: 'a', vector: normalised([0, 1]) }])
    const found = store.get('openai:small@512', ['a', 'missing'])
    expect([...found.keys()]).toEqual(['a'])
    expect([...found.get('a')!]).toEqual([...a])
    expect(store.counts()).toEqual([
      { space: 'ollama:nomic', vectors: 1 },
      { space: 'openai:small@512', vectors: 2 },
    ])
    // More hashes than one statement takes.
    const many = Array.from({ length: 1200 }, (_, i) => ({ hash: `h${i}`, vector: normalised([i, 1]) }))
    store.put('big', many)
    expect(
      store.get(
        'big',
        many.map((m) => m.hash),
      ).size,
    ).toBe(1200)
    expect(store.size()).toBeGreaterThan(0)
  })

  it('is encrypted with the chats’ key, and starts afresh when the key changed under it', () => {
    const path = file()
    const key = newDatabaseKey()
    const store = new EmbeddingStore(path, key)
    store.put('s', [{ hash: 'a', vector: normalised([1, 1]) }])
    store.close()
    expect(isPlain(path)).toBe(false)
    expect(opensWith(path, key)).toBe(true)
    expect(new EmbeddingStore(path, key).get('s', ['a']).size).toBe(1)
    // A new key (chats started fresh, a backup with its own): what was there can be made again.
    const other = newDatabaseKey()
    const fresh = new EmbeddingStore(path, other)
    expect(fresh.get('s', ['a']).size).toBe(0)
    fresh.close()
    expect(opensWith(path, other)).toBe(true)
  })

  it('takes a new key with the chats', () => {
    const path = file()
    const key = newDatabaseKey()
    const store = new EmbeddingStore(path, key)
    store.put('s', [{ hash: 'a', vector: normalised([1, 1]) }])
    const next = newDatabaseKey()
    store.rekey(next)
    store.close()
    expect(opensWith(path, key)).toBe(false)
    expect(new EmbeddingStore(path, next).get('s', ['a']).size).toBe(1)
    expect(existsSync(path)).toBe(true)
  })

  it('keeps a knowledge folder’s files, passages and answers, and forgets them (14.9)', () => {
    const store = new EmbeddingStore(':memory:')
    const passage = (path: string, number: number, hash: string) => ({ path, number, text: `${path} ${number}`, hash })
    store.putKnowledgeFile('/k', { path: 'a.md', size: 10, modified: 1 }, [
      passage('a.md', 1, 'h1'),
      passage('a.md', 2, 'h2'),
    ])
    store.putKnowledgeFile('/k', { path: 'b.pdf', size: 5, modified: 2, problem: 'b.pdf is password-protected.' }, [])
    store.putKnowledgeFile('/other', { path: 'a.md', size: 1, modified: 1 }, [passage('a.md', 1, 'h9')])
    expect(store.knowledgeFiles('/k')).toEqual([
      { path: 'a.md', size: 10, modified: 1 },
      { path: 'b.pdf', size: 5, modified: 2, problem: 'b.pdf is password-protected.' },
    ])
    // Read again, a file's passages replace what it had.
    store.putKnowledgeFile('/k', { path: 'a.md', size: 11, modified: 3 }, [
      { ...passage('a.md', 1, 'h3'), page: 2, section: 'Intro' },
    ])
    expect(store.knowledgePassages('/k')).toEqual([
      { path: 'a.md', number: 1, page: 2, section: 'Intro', text: 'a.md 1', hash: 'h3' },
    ])
    store.put('s', [{ hash: 'h3', vector: normalised([1, 0]) }])
    expect(store.knowledgeEmbedded('/k', 's')).toBe(1)
    expect(store.knowledgeEmbedded('/k', 'other')).toBe(0)
    expect(store.knowledgeAnswer('/k', 's')).toBeNull()
    store.setKnowledgeAnswer('/k', 's', 'no')
    expect(store.knowledgeAnswer('/k', 's')).toBe('no')
    store.removeKnowledgeFiles('/k', ['b.pdf'])
    expect(store.knowledgeFiles('/k').map((f) => f.path)).toEqual(['a.md'])
    store.removeKnowledge('/k')
    expect([store.knowledgeFiles('/k'), store.knowledgePassages('/k'), store.knowledgeAnswer('/k', 's')]).toEqual([
      [],
      [],
      null,
    ])
    // Another folder's, and the vectors, stay.
    expect(store.knowledgePassages('/other')).toHaveLength(1)
    expect(store.get('s', ['h3']).size).toBe(1)
  })
})
