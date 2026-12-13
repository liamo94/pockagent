import type { DocumentFormat } from '@shared/documents'
import { readDocument, type ReadDocument } from './office'
import { unpackPictures } from './office-pictures'

/**
 * What the worker does: read an Office file's text, or take some of its pictures out of it, to
 * send (8.10).
 */
export type DocumentJob =
  | { id: number; job: 'read'; name: string; format: DocumentFormat; data: Uint8Array }
  | { id: number; job: 'pictures'; data: Uint8Array; paths: string[] }

/** Does a job, in the worker (office-worker.ts) or a test's. Throws a sentence to show you. */
export const doJob = (job: DocumentJob): ReadDocument | Record<string, Uint8Array> =>
  job.job === 'read' ? readDocument(job.name, job.format, job.data) : unpackPictures(job.data, job.paths)

/** What DocumentReader needs of a worker thread: node:worker_threads' Worker, or a fake in tests. */
export interface DocumentWorker {
  postMessage(message: DocumentJob): void
  on(event: 'message', listener: (message: { id: number; result?: unknown; error?: string }) => void): void
  on(event: 'error' | 'exit', listener: (error?: unknown) => void): void
  /** Lets the app quit while the worker waits for work. */
  unref?(): void
}

/** A job without its id, which DocumentReader gives it. */
type Job = DocumentJob extends infer J ? (J extends DocumentJob ? Omit<J, 'id'> : never) : never

/**
 * Reads Office files' text (office.ts), and takes their pictures out to send (office-pictures.ts),
 * in a worker thread (office-worker.ts), so a big spreadsheet doesn't hold main up. The worker
 * starts with the first file and stays for the next; if it dies, the files it was reading fail and
 * the next one starts another. It keeps office.ts's cache of the last few files read, so sending
 * one doesn't read it again.
 */
export class DocumentReader {
  private worker: DocumentWorker | null = null
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>()
  private nextId = 0

  constructor(private readonly spawn: () => DocumentWorker) {}

  /** Throws a sentence to show you for a file that's broken, locked or too big, as readDocument does. */
  read(name: string, format: DocumentFormat, data: Uint8Array): Promise<ReadDocument> {
    return this.run({ job: 'read', name, format, data }) as Promise<ReadDocument>
  }

  /** The files at `paths` in an Office file, unpacked: its pictures, to send (8.10). */
  pictures(data: Uint8Array, paths: string[]): Promise<Record<string, Uint8Array>> {
    return this.run({ job: 'pictures', data, paths }) as Promise<Record<string, Uint8Array>>
  }

  private run(job: Job): Promise<unknown> {
    const worker = this.start()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      worker.postMessage({ ...job, id })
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
