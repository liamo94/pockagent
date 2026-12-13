import { describe, expect, it } from 'vitest'
import { makePptx } from '../../testing/make-office'
import { doJob, DocumentReader, type DocumentWorker } from './document-reader'

/** A worker that reads files in this thread, a turn later, and can be made to crash. */
function fakeWorker() {
  const listeners: Record<string, ((value?: unknown) => void)[]> = { message: [], error: [], exit: [] }
  let posted = 0
  const worker: DocumentWorker & { crash(): void; posted(): number } = {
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
})
