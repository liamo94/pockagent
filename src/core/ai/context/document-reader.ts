import type { DocumentFormat } from '@shared/documents'
import type { ReadDocument } from './office'

/** What DocumentReader needs of a worker thread: node:worker_threads' Worker, or a fake in tests. */
export interface DocumentWorker {
  postMessage(message: { id: number; name: string; format: DocumentFormat; data: Uint8Array }): void
  on(event: 'message', listener: (message: { id: number; result?: ReadDocument; error?: string }) => void): void
  on(event: 'error' | 'exit', listener: (error?: unknown) => void): void
  /** Lets the app quit while the worker waits for work. */
  unref?(): void
}

/**
 * Reads Office files' text (office.ts) in a worker thread (office-worker.ts), so a big
 * spreadsheet doesn't hold main up. The worker starts with the first file and stays for the next;
 * if it dies, the files it was reading fail and the next one starts another. It keeps
 * office.ts's cache of the last few files read, so sending one doesn't read it again.
 */
export class DocumentReader {
  private worker: DocumentWorker | null = null
  private pending = new Map<number, { resolve: (read: ReadDocument) => void; reject: (error: Error) => void }>()
  private nextId = 0

  constructor(private readonly spawn: () => DocumentWorker) {}

  /** Throws a sentence to show you for a file that's broken, locked or too big, as readDocument does. */
  read(name: string, format: DocumentFormat, data: Uint8Array): Promise<ReadDocument> {
    const worker = this.start()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      worker.postMessage({ id, name, format, data })
    })
  }

  private start(): DocumentWorker {
    if (this.worker) return this.worker
    const worker = this.spawn()
    worker.unref?.()
    worker.on('message', ({ id, result, error }) => {
      const job = this.pending.get(id)
      this.pending.delete(id)
      if (!job) return
      if (result) job.resolve(result)
      else job.reject(new Error(error ?? 'The file couldn’t be read.'))
    })
    const died = (): void => {
      if (this.worker !== worker) return
      this.worker = null
      for (const job of this.pending.values())
        job.reject(new Error('Reading the file stopped unexpectedly. Try again.'))
      this.pending.clear()
    }
    worker.on('error', died)
    worker.on('exit', died)
    this.worker = worker
    return worker
  }
}
