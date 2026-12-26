import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnowledgeStatus } from '@shared/knowledge'
import type { Spending } from '@shared/spending'
import type { UsageEntry } from '@shared/types'
import { EmbeddingStore } from '../../storage/embedding-store'
import type { EmbeddingChoice } from '../embeddings'
import { MockEmbeddingModel } from '../models/mock-model'
import {
  embedText,
  isKnowledgeFile,
  KnowledgeIndex,
  LIMIT_RECHECK_MS,
  STOPPED,
  type KnowledgeDeps,
} from './knowledge-index'

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'knowledge-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const write = (path: string, text: string | Uint8Array): void => {
  mkdirSync(join(folder, path, '..'), { recursive: true })
  writeFileSync(join(folder, path), text)
}

const mock = (extra: Partial<EmbeddingChoice> = {}): EmbeddingChoice => ({
  model: new MockEmbeddingModel(),
  ref: { providerId: 'mock-api', modelId: 'mock-embed' },
  name: 'Mock Embed',
  local: false,
  price: { input: 0.02, output: 0 },
  ...extra,
})

function world(choice: EmbeddingChoice | null = mock(), stopped?: Set<string>) {
  const store = new EmbeddingStore(':memory:')
  const statuses: KnowledgeStatus[] = []
  const usage: UsageEntry[] = []
  const w = {
    store,
    statuses,
    usage,
    choice,
    past: null as Spending | null,
    pdfs: 0,
    /** Called as a PDF is read: something happening partway through indexing. */
    onPdf: null as (() => void) | null,
  }
  const deps: KnowledgeDeps = {
    store: () => store,
    readPdf: async (name) => {
      w.pdfs++
      w.onPdf?.()
      return { text: `[Page 1]\nThe lease runs for three years.\n\n[Page 2]\nRent is reviewed each April (${name}).` }
    },
    readDocument: async () => ({ text: '# Minutes\n\nThe board approved the budget.' }),
    embedder: async () =>
      w.choice ? { choice: w.choice, provider: 'Mock API' } : { choice: null, why: 'No embedding model.' },
    stops: async () => w.past,
    log: (entry) => usage.push(entry),
    onStatus: (status) => statuses.push(status),
    ...(stopped && {
      stopped: {
        has: (f: string) => stopped.has(f),
        set: (f: string, on: boolean) => void (on ? stopped.add(f) : stopped.delete(f)),
      },
    }),
  }
  const index = new KnowledgeIndex(deps)
  return { w, index, deps }
}

const notes = (): void => {
  write('garden.md', '# Garden\n\nTomatoes need watering every morning in summer.')
  write('trips/japan.txt', 'Kyoto in autumn: book the ryokan early, the maples turn in November.')
  write('lease.pdf', 'not really a pdf')
  write('minutes.docx', 'not really a docx')
}

describe('isKnowledgeFile', () => {
  it('reads notes, PDFs and documents, never a file that may hold a key, a lockfile, a picture or anything hidden', () => {
    expect(['a.md', 'b.txt', 'c.pdf', 'd.docx', 'e.pages', 'f.rtf', 'g.csv'].every(isKnowledgeFile)).toBe(true)
    expect(
      ['.env', 'id_rsa', 'server.pem', 'pnpm-lock.yaml', 'photo.png', 'song.mp3', 'app.zip'].some(isKnowledgeFile),
    ).toBe(false)
    // Review: hidden folders hold logins whose names don't say so, and settings that change as you work.
    expect(
      ['.config/gh/hosts.yml', '.aws/config', '.obsidian/workspace.json', 'notes/.draft.md'].some(isKnowledgeFile),
    ).toBe(false)
  })
})

describe('KnowledgeIndex', () => {
  it('reads the folder into passages, then asks before a provider embeds them, with what it costs', async () => {
    notes()
    write('.env', 'KEY=secret')
    write('blob.txt', new Uint8Array([1, 0, 2, 3]))
    const { w, index } = world()
    await index.index(folder)
    const status = await index.status(folder)
    expect(status).toMatchObject({
      state: 'asking',
      files: 4,
      unread: 1,
      passages: 4,
      embedded: 0,
      model: 'Mock Embed',
    })
    expect(status.tokens).toBeGreaterThan(0)
    expect(status.cost).toBeCloseTo((status.tokens! / 1e6) * 0.02)
    expect(w.statuses[0]).toMatchObject({ state: 'reading' })
    expect(w.statuses.at(-1)).toMatchObject({ state: 'asking', provider: 'Mock API' })
    // Nothing was sent: asking costs nothing.
    expect(w.usage).toEqual([])
    const files = w.store.knowledgeFiles(folder)
    expect(files.map((f) => f.path)).toEqual(['blob.txt', 'garden.md', 'lease.pdf', 'minutes.docx', 'trips/japan.txt'])
    expect(files.find((f) => f.path === 'blob.txt')?.problem).toBe('blob.txt isn’t text.')
    const lease = w.store.knowledgePassages(folder).filter((p) => p.path === 'lease.pdf')
    expect(lease.map((p) => p.page)).toEqual([1])
  })

  it('embeds once you say yes, logging what it cost, and searches by meaning and keyword', async () => {
    notes()
    const { w, index } = world()
    await index.index(folder)
    await index.answer(folder, true)
    expect(await index.status(folder)).toMatchObject({ state: 'ready', passages: 4, embedded: 4 })
    expect(w.usage.length).toBe(1)
    expect(w.usage[0]).toMatchObject({ kind: 'embedding', chatId: '', model: { providerId: 'mock-api' } })
    const found = await index.search(folder, 'when do the maples turn in Kyoto', 3, 'chat-1')
    expect(found.keywordOnly).toBeUndefined()
    expect(found.passages[0]?.path).toBe('trips/japan.txt')
    // The question was embedded too, under the chat.
    expect(w.usage.at(-1)).toMatchObject({ kind: 'embedding', chatId: 'chat-1' })
    // Indexing again reads only what changed, and embeds nothing that has a vector.
    const pdfs = w.pdfs
    write('garden.md', '# Garden\n\nTomatoes need watering every evening now.')
    utimesSync(join(folder, 'garden.md'), new Date(), new Date(Date.now() + 5000))
    await index.index(folder)
    expect(w.pdfs).toBe(pdfs)
    expect(await index.status(folder)).toMatchObject({ state: 'ready', embedded: 4 })
    expect(w.usage.filter((u) => u.chatId === '').length).toBe(2)
  })

  it('searches by keyword only when you say so, or there’s no model, and says why', async () => {
    notes()
    const { w, index } = world()
    await index.index(folder)
    await index.answer(folder, false)
    expect(await index.status(folder)).toMatchObject({
      state: 'ready',
      embedded: 0,
      why: 'You chose keyword only: Index again asks again.',
    })
    const found = await index.search(folder, 'tomatoes', 3)
    expect(found.passages.map((p) => p.path)).toEqual(['garden.md'])
    expect(found.keywordOnly).toBe('Nothing is embedded with Mock Embed yet.')
    // Index again asks again (Review): keyword only wasn't for good.
    await index.indexAgain(folder)
    expect(await index.status(folder)).toMatchObject({ state: 'asking' })
    w.choice = null
    expect((await index.search(folder, 'tomatoes', 3)).keywordOnly).toBe('No embedding model.')
    expect(w.usage).toEqual([])
  })

  it('embeds with a model on the Mac without asking', async () => {
    notes()
    const { index } = world(
      mock({ local: true, price: { input: 0, output: 0 }, ref: { providerId: 'ollama', modelId: 'nomic' } }),
    )
    await index.index(folder)
    expect(await index.status(folder)).toMatchObject({ state: 'ready', embedded: 4, local: true })
  })

  it('pauses past a spending limit, keeping what it read', async () => {
    notes()
    const { w, index } = world()
    w.past = { limit: { amount: 5, per: 'month' }, spent: 6, share: 1.2, level: 'over' }
    await index.index(folder)
    await index.answer(folder, true)
    const status = await index.status(folder)
    expect(status).toMatchObject({ state: 'paused', passages: 4, embedded: 0 })
    expect(status.why).toMatch(/^Past your \$5.00 monthly limit/)
    expect(w.usage).toEqual([])
  })

  it('carries on by itself once the limit allows, when told or every few minutes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      notes()
      const { w, index } = world()
      w.past = { limit: { amount: 5, per: 'month' }, spent: 6, share: 1.2, level: 'over' }
      await index.index(folder)
      await index.answer(folder, true)
      expect(await index.status(folder)).toMatchObject({ state: 'paused' })
      // Told the limits changed while still past, it stays paused.
      await index.limitsChanged()
      expect(await index.status(folder)).toMatchObject({ state: 'paused' })
      // A new month: the next check finds it can go, and it embeds.
      w.past = null
      vi.advanceTimersByTime(LIMIT_RECHECK_MS)
      await vi.waitFor(async () => expect(await index.status(folder)).toMatchObject({ state: 'ready', embedded: 4 }))
      index.close()
    } finally {
      vi.useRealTimers()
    }
  })

  it('pauses with the model’s own words when it fails', async () => {
    write('a.md', 'This one will fail to embed.')
    const { index } = world()
    await index.index(folder)
    await index.answer(folder, true)
    expect(await index.status(folder)).toMatchObject({
      state: 'paused',
      why: 'Mock Embed couldn’t embed the text. The provider is overloaded right now. Try again shortly, or switch model.',
    })
  })

  it('says when the folder isn’t there, and forgets a folder it’s told to', async () => {
    notes()
    const { w, index } = world()
    await index.index(join(folder, 'gone'))
    expect(await index.status(join(folder, 'gone'))).toMatchObject({ state: 'failed' })
    await index.index(folder)
    await index.remove(folder)
    expect(w.store.knowledgePassages(folder)).toEqual([])
    expect(w.store.knowledgeFiles(folder)).toEqual([])
  })

  it('tidies away folders no project uses as the app starts (Review)', async () => {
    notes()
    const { w, index } = world()
    await index.index(folder)
    await index.answer(folder, true)
    w.store.putKnowledgeFile('/u/old', { path: 'a.md', size: 1, modified: 1 }, [])
    w.store.setKnowledgeAnswer('/u/gone', 'x', 'no')
    await index.prune(() => new Set([folder]))
    expect(w.store.knowledgeFolders()).toEqual([folder])
    expect(w.store.knowledgePassages(folder)).toHaveLength(4)
  })

  it('doesn’t read a folder again once it’s removed, though a new model had restarted it (Review)', async () => {
    notes()
    const { w, index } = world(null)
    w.onPdf = () => {
      w.onPdf = null
      // Settings changed the model (index again), then the project let the folder go.
      void index.index(folder, true)
      void index.remove(folder)
    }
    await index.index(folder)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(w.store.knowledgeFiles(folder)).toEqual([])
    expect(w.store.knowledgeFolders()).toEqual([])
  })

  it('forgets files gone from the folder', async () => {
    notes()
    const { w, index } = world(null)
    await index.index(folder)
    rmSync(join(folder, 'trips'), { recursive: true })
    await index.index(folder)
    expect(w.store.knowledgeFiles(folder).map((f) => f.path)).toEqual(['garden.md', 'lease.pdf', 'minutes.docx'])
    expect(await index.status(folder)).toMatchObject({ state: 'ready', files: 3, why: 'No embedding model.' })
  })

  it('reads the folder again when it changes, unless you stopped it (14.10)', async () => {
    notes()
    const { w, index } = world(null)
    await index.index(folder)
    write('trips/peru.md', 'Machu Picchu tickets sell out months ahead.')
    index.changed(folder)
    await index.status(folder)
    await vi.waitFor(async () => expect(await index.status(folder)).toMatchObject({ state: 'ready', files: 5 }))
    // Stopped, a change waits for Index again.
    w.onPdf = () => index.stop(folder)
    write('lease.pdf', 'a new lease')
    utimesSync(join(folder, 'lease.pdf'), new Date(), new Date(Date.now() + 5000))
    await index.index(folder)
    expect(await index.status(folder)).toMatchObject({ state: 'paused', why: STOPPED })
    w.onPdf = null
    const heard = w.statuses.length
    index.changed(folder)
    expect(w.statuses.length).toBe(heard)
    expect(await index.status(folder)).toMatchObject({ state: 'paused' })
    // Nor does a new model (index again, as main asks for one).
    await index.index(folder, true)
    expect(await index.status(folder)).toMatchObject({ state: 'paused', why: STOPPED })
    // Index again starts it, and changes count again after.
    await index.indexAgain(folder)
    expect(await index.status(folder)).toMatchObject({ state: 'ready' })
    index.changed(folder)
    expect(w.statuses.at(-1)).toMatchObject({ state: 'reading' })
    await index.index(folder)
  })

  it('says it stopped when you stop it as a new model was starting it again', async () => {
    notes()
    write('deed.pdf', 'a deed')
    const { w, index } = world(null)
    w.onPdf = () => {
      w.onPdf = null
      void index.index(folder, true)
      index.stop(folder)
    }
    await index.index(folder)
    await vi.waitFor(() => expect(w.statuses.at(-1)).toMatchObject({ state: 'paused', why: STOPPED }))
  })

  it('stays stopped after a relaunch, until Index again', async () => {
    notes()
    const stopped = new Set<string>()
    const first = world(mock(), stopped)
    await first.index.index(folder)
    await first.index.answer(folder, true)
    expect(await first.index.status(folder)).toMatchObject({ state: 'ready', embedded: 4 })
    write('trips/peru.md', 'Machu Picchu tickets sell out months ahead.')
    first.index.stop(folder)
    expect(stopped.has(folder)).toBe(true)
    // The next launch: the same store and saved stops, a new index. Launch indexes every folder.
    const again = new KnowledgeIndex({ ...first.deps, onStatus: () => {} })
    await again.index(folder)
    expect(await again.status(folder)).toMatchObject({ state: 'paused', why: STOPPED, files: 4 })
    expect(first.w.usage).toHaveLength(1)
    await again.indexAgain(folder)
    expect(await again.status(folder)).toMatchObject({ state: 'ready', files: 5 })
    expect(stopped.has(folder)).toBe(false)
  })

  it('reads again after, when asked while it was reading', async () => {
    notes()
    const { w, index } = world(null)
    let first = true
    w.onPdf = () => {
      if (!first) return
      first = false
      write('late.md', 'Written while the folder was being read.')
      void index.index(folder)
    }
    await index.index(folder)
    await vi.waitFor(() => expect(w.store.knowledgeFiles(folder).map((f) => f.path)).toContain('late.md'))
  })

  it('lists what it indexed, file by file, with how many passages are embedded (14.10)', async () => {
    notes()
    const { w, index } = world(
      mock({ local: true, price: { input: 0, output: 0 }, ref: { providerId: 'ollama', modelId: 'nomic' } }),
    )
    await index.index(folder)
    expect(await index.contents(folder)).toEqual([
      { path: 'garden.md', size: expect.any(Number), passages: 1, embedded: 1 },
      { path: 'lease.pdf', size: 16, passages: 1, embedded: 1 },
      { path: 'minutes.docx', size: 17, passages: 1, embedded: 1 },
      { path: 'trips/japan.txt', size: expect.any(Number), passages: 1, embedded: 1 },
    ])
    // The passages' text, and a vector for each.
    const text = w.store.knowledgePassages(folder).reduce((n, p) => n + Buffer.byteLength(p.text), 0)
    expect((await index.status(folder)).size).toBeGreaterThan(text)
  })

  it('reads a file’s passages in order, and lists the files', async () => {
    notes()
    const { index } = world(null)
    await index.index(folder)
    expect(index.files(folder)).toEqual(['garden.md', 'lease.pdf', 'minutes.docx', 'trips/japan.txt'])
    expect(index.passagesOf(folder, 'lease.pdf').map((p) => p.number)).toEqual([1])
  })

  it('embeds the file’s path and heading with each passage', () => {
    expect(embedText({ path: 'notes/garden.md', section: 'Tomatoes', text: 'Water daily.' })).toBe(
      'notes/garden.md · Tomatoes\n\nWater daily.',
    )
    expect(embedText({ path: 'a.txt', text: 'Hi.' })).toBe('a.txt\n\nHi.')
  })
})
