import { describe, expect, it, vi } from 'vitest'
import { makeOdf, makePptx, wordParagraph, makeDocx } from '../../testing/make-office'
import type { MacDocuments } from './mac-documents'
import { doJob, DocumentReader, WORKER_IDLE_MS, type DocumentWorker } from './document-reader'

/** A worker that reads files in this thread, a turn later, and can be made to crash. */
function fakeWorker() {
  const listeners: Record<string, ((value?: unknown) => void)[]> = { message: [], error: [], exit: [] }
  let posted = 0
  let stopped = false
  const worker: DocumentWorker & { crash(): void; posted(): number; stopped(): boolean } = {
    postMessage: (job) => {
      posted++
      setImmediate(() => {
        const { id } = job
        try {
          listeners.message!.forEach((l) => l({ id, result: doJob(job) }))
        } catch (error) {
          listeners.message!.forEach((l) => l({ id, error: (error as Error).message }))
        }
      })
    },
    on: ((event: string, listener: (value?: unknown) => void) =>
      void listeners[event]!.push(listener)) as DocumentWorker['on'],
    crash: () => listeners.error!.forEach((l) => l(new Error('boom'))),
    posted: () => posted,
    terminate: () => {
      stopped = true
      listeners.exit!.forEach((l) => l())
    },
    stopped: () => stopped,
  }
  return worker
}

describe('DocumentReader', () => {
  it('reads in the worker, and says why a file can’t be read', async () => {
    const worker = fakeWorker()
    const reader = new DocumentReader(() => worker)
    await expect(reader.read('notes.docx', 'word', new Uint8Array([1, 2, 3]))).rejects.toThrow(
      'notes.docx couldn’t be read as a Word file',
    )
    expect(worker.posted()).toBe(1)
  })

  it('starts one worker and keeps it for the next file', async () => {
    let started = 0
    const reader = new DocumentReader(() => {
      started++
      return fakeWorker()
    })
    await Promise.allSettled([
      reader.read('a.docx', 'word', new Uint8Array([1])),
      reader.read('b.docx', 'word', new Uint8Array([2])),
    ])
    expect(started).toBe(1)
  })

  it('stops the worker once it has waited a while for another file, and starts one again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const workers: ReturnType<typeof fakeWorker>[] = []
      const reader = new DocumentReader(() => {
        workers.push(fakeWorker())
        return workers.at(-1)!
      })
      await reader.read('a.docx', 'word', new Uint8Array([1])).catch(() => {})
      vi.advanceTimersByTime(WORKER_IDLE_MS - 1000)
      // Another file in time keeps it, and starts the wait again.
      await reader.read('b.docx', 'word', new Uint8Array([2])).catch(() => {})
      vi.advanceTimersByTime(WORKER_IDLE_MS - 1000)
      expect(workers[0]!.stopped()).toBe(false)
      vi.advanceTimersByTime(1000)
      expect(workers[0]!.stopped()).toBe(true)
      await reader.read('c.docx', 'word', new Uint8Array([3])).catch(() => {})
      expect(workers).toHaveLength(2)
      expect(workers[1]!.posted()).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('fails what it was reading when the worker dies, and starts another for the next', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = []
    const reader = new DocumentReader(() => {
      workers.push(fakeWorker())
      return workers.at(-1)!
    })
    const reading = reader.read('a.docx', 'word', new Uint8Array([1]))
    workers[0]!.crash()
    await expect(reading).rejects.toThrow('stopped unexpectedly')
    await reader.read('b.docx', 'word', new Uint8Array([2])).catch(() => {})
    expect(workers).toHaveLength(2)
  })

  it('takes pictures out of a file in the worker', async () => {
    const pptx = makePptx([{ text: ['Hi'] }], { 'ppt/media/image1.png': new Uint8Array([1, 2]) })
    const reader = new DocumentReader(fakeWorker)
    expect(await reader.pictures(pptx, ['ppt/media/image1.png', 'ppt/media/gone.png'])).toEqual({
      'ppt/media/image1.png': new Uint8Array([1, 2]),
    })
  })

  describe('documents only macOS reads (8.11)', () => {
    const mac = (over: Partial<MacDocuments> = {}): MacDocuments => ({
      textutil: vi.fn(
        async () => '<p>Hello</p><table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>',
      ),
      spotlight: vi.fn(async () => 'Budget\nItem\nCost'),
      exportWith: vi.fn(async (_, __, name: string) => ({
        name: name.replace(/\.\w+$/, '.docx'),
        data: makeDocx(wordParagraph('Exported')),
      })),
      ...over,
    })

    it('reads .doc and RTF through textutil as Markdown, tables kept', async () => {
      const reader = new DocumentReader(fakeWorker, mac())
      const read = await reader.read('letter.doc', 'word', new Uint8Array([1]))
      expect(read.text).toBe('Hello\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')
      expect(read.info.textOnly).toBeUndefined()
    })

    it('reads old Excel and iWork files through Spotlight as text only, once each', async () => {
      const macs = mac()
      const reader = new DocumentReader(fakeWorker, macs)
      const read = await reader.read('budget.xls', 'excel', new Uint8Array([1]))
      expect(read).toMatchObject({ text: 'Budget\nItem\nCost', info: { format: 'excel', words: 3, textOnly: true } })
      await reader.read('budget.xls', 'excel', new Uint8Array([1]))
      expect(macs.spotlight).toHaveBeenCalledOnce()
    })

    it('says what to do when nothing could be read, or off a Mac', async () => {
      const empty = new DocumentReader(fakeWorker, mac({ spotlight: async () => '' }))
      await expect(empty.read('Plan.pages', 'word', new Uint8Array([1]))).rejects.toThrow(
        'Nothing could be read in Plan.pages. In Pages, choose File › Export To › Word, then attach that.',
      )
      await expect(new DocumentReader(fakeWorker).read('a.rtf', 'word', new Uint8Array([1]))).rejects.toThrow(
        'a.rtf can only be read on a Mac.',
      )
    })

    it('reads OpenDocument in the worker', async () => {
      const odt = makeOdf('<office:text><text:p>Hi</text:p></office:text>')
      expect((await new DocumentReader(fakeWorker).read('a.odt', 'word', odt)).text).toBe('Hi')
    })

    it('has the app export a file, then reads the export, saying where it came from', async () => {
      const macs = mac()
      const done = await new DocumentReader(fakeWorker, macs).readWithApp('Plan.pages', new Uint8Array([1]))
      expect(macs.exportWith).toHaveBeenCalledWith('Pages', expect.any(Uint8Array), 'Plan.pages')
      expect(done).toMatchObject({ name: 'Plan.docx', read: { text: 'Exported', info: { from: 'Plan.pages' } } })
      await expect(new DocumentReader(fakeWorker, macs).readWithApp('a.rtf', new Uint8Array())).rejects.toThrow(
        'No app on this Mac reads a.rtf better.',
      )
    })
  })
})
