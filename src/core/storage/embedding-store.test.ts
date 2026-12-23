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
})
