import { parentPort } from 'node:worker_threads'
import type { DocumentFormat } from '@shared/documents'
import { readDocument } from './office'

/**
 * Reads Office files in a worker thread for DocumentReader (document-reader.ts): unzipping and
 * parsing a big spreadsheet takes most of a second, and in main that would hold up everything
 * else, streamed replies included. main starts it (main/index.ts).
 */
parentPort!.on(
  'message',
  ({ id, name, format, data }: { id: number; name: string; format: DocumentFormat; data: Uint8Array }) => {
    try {
      parentPort!.postMessage({ id, result: readDocument(name, format, data) })
    } catch (error) {
      parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  },
)
