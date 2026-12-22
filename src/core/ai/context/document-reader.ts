import { createHash } from 'node:crypto'
import { DOCUMENT_FORMATS, documentType, exportTip, type DocumentFormat } from '@shared/documents'
import type { MacDocuments } from './mac-documents'
import { readOdf } from './odf'
import { documentRead, readDocument, type ReadDocument } from './office'
import { unpackPictures } from './office-pictures'
import { toMarkdown } from './web-page'

/**
 * What the worker does: read an Office or OpenDocument file's text, take some of a file's pictures
 * out of it to send (8.10), or turn the HTML textutil made of a `.doc` or RTF file into Markdown
 * (8.11).
 */
export type DocumentJob =
  | { id: number; job: 'read'; name: string; format: DocumentFormat; data: Uint8Array }
  | { id: number; job: 'pictures'; data: Uint8Array; paths: string[] }
  | { id: number; job: 'html'; name: string; format: DocumentFormat; html: string }

/** Does a job, in the worker (office-worker.ts) or a test's. Throws a sentence to show you. */
export function doJob(job: DocumentJob): ReadDocument | Record<string, Uint8Array> {
  if (job.job === 'pictures') return unpackPictures(job.data, job.paths)
  if (job.job === 'html') {
    const text = toMarkdown(job.html).trim()
    if (!text) throw new Error(`Nothing could be read in ${job.name}. ${exportTip(job.name) ?? ''}`.trim())
    return documentRead(job.name, job.format, text, 0)
  }
  return readZipped(job.name, job.format, job.data)
}

/** Reads an Office or OpenDocument file here, as the worker does. */
export const readZipped = (name: string, format: DocumentFormat, data: Uint8Array): ReadDocument =>
  documentType(name)?.reading === 'odf' ? readOdf(name, format, data) : readDocument(name, format, data)

/** What DocumentReader needs of a worker thread: node:worker_threads' Worker, or a fake in tests. */
export interface DocumentWorker {
  postMessage(message: DocumentJob): void
  on(event: 'message', listener: (message: { id: number; result?: unknown; error?: string }) => void): void
  on(event: 'error' | 'exit', listener: (error?: unknown) => void): void
  /** Lets the app quit while the worker waits for work. */
  unref?(): void
  /** Stops it, giving back its memory. */
  terminate(): unknown
}

/** A job without its id, which DocumentReader gives it. */
type Job = DocumentJob extends infer J ? (J extends DocumentJob ? Omit<J, 'id'> : never) : never

/** How many files read through macOS are kept by their bytes, as office.ts keeps its own. */
const KEEP = 8

/**
 * How long the worker waits for another file before it stops. It holds about 30 MB doing nothing,
 * more after a big file (memory review), and starts again in a moment.
 */
export const WORKER_IDLE_MS = 5 * 60_000

/**
 * Reads documents' text. Office and OpenDocument files (office.ts, odf.ts) are read, and their
 * pictures taken out to send (office-pictures.ts), in a worker thread (office-worker.ts), so a
 * big spreadsheet doesn't hold main up. The worker starts with the first file and stays for the
 * next, stopping once it's had nothing to do for WORKER_IDLE_MS; if it dies, the files it was
 * reading fail and the next one starts another. Files only
 * macOS reads (8.11) go through `mac` (mac-documents.ts), and the last few are kept by their bytes,
 * so sending one doesn't read it again.
 */
export class DocumentReader {
  private worker: DocumentWorker | null = null
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>()
  private nextId = 0
  private recent = new Map<string, Promise<ReadDocument>>()
  private idle: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly spawn: () => DocumentWorker,
    private readonly mac: MacDocuments | null = null,
  ) {}

  /** Throws a sentence to show you for a file that's broken, locked or too big, or has nothing to read. */
  read(name: string, format: DocumentFormat, data: Uint8Array): Promise<ReadDocument> {
    const reading = documentType(name)?.reading
    if (reading !== 'textutil' && reading !== 'spotlight') {
      return this.run({ job: 'read', name, format, data }) as Promise<ReadDocument>
    }
    const key = `${name}:${createHash('sha1').update(data).digest('hex')}`
    const known = this.recent.get(key)
    if (known) return known
    const read = this.readOnMac(name, format, data, reading)
    this.recent.set(key, read)
    read.catch(() => this.recent.delete(key))
    if (this.recent.size > KEEP) this.recent.delete(this.recent.keys().next().value!)
    return read
  }

  private async readOnMac(
    name: string,
    format: DocumentFormat,
    data: Uint8Array,
    reading: 'textutil' | 'spotlight',
  ): Promise<ReadDocument> {
    const { mac } = this
    if (!mac) throw new Error(`${name} can only be read on a Mac. ${exportTip(name) ?? ''}`.trim())
    if (reading === 'textutil') {
      const html = await mac.textutil(data, name).catch((error: Error) => {
        throw new Error(`${name} couldn’t be read. ${exportTip(name) ?? ''}`.trim(), { cause: error })
      })
      return this.run({ job: 'html', name, format, html }) as Promise<ReadDocument>
    }
    const text = (await mac.spotlight(data, name).catch(() => '')).trim()
    if (!text) throw new Error(`Nothing could be read in ${name}. ${exportTip(name) ?? ''}`.trim())
    return documentRead(name, format, text, 0, { textOnly: true })
  }

  /**
   * A file opened in its app (Pages, Numbers or Keynote) and exported as Office's own format, then
   * read like one, so its tables, slides, pictures and charts come through (8.11). Resolves to the
   * exported file, which says what it was exported from.
   */
  async readWithApp(
    name: string,
    data: Uint8Array,
  ): Promise<{ name: string; mediaType: string; data: Uint8Array; read: ReadDocument }> {
    const type = documentType(name)
    if (!type?.app) throw new Error(`No app on this Mac reads ${name} better.`)
    if (!this.mac) throw new Error(`${type.app} can only read ${name} on a Mac.`)
    const exported = await this.mac.exportWith(type.app, data, name)
    const read = await this.read(exported.name, type.format, exported.data)
    return {
      ...exported,
      mediaType: DOCUMENT_FORMATS[type.format].mediaType,
      read: { ...read, info: { ...read.info, from: name } },
    }
  }

  /** The files at `paths` in an Office file, unpacked: its pictures, to send (8.10). */
  pictures(data: Uint8Array, paths: string[]): Promise<Record<string, Uint8Array>> {
    return this.run({ job: 'pictures', data, paths }) as Promise<Record<string, Uint8Array>>
  }

  private run(job: Job): Promise<unknown> {
    const worker = this.start()
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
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
      if (this.pending.size === 0) this.stopWhenIdle(worker)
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

  private stopWhenIdle(worker: DocumentWorker): void {
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      this.idle = null
      if (this.worker !== worker || this.pending.size > 0) return
      this.worker = null
      void worker.terminate()
    }, WORKER_IDLE_MS)
    this.idle.unref?.()
  }
}
