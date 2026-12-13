import { parentPort } from 'node:worker_threads'
import { doJob, type DocumentJob } from './document-reader'

/**
 * Reads Office files in a worker thread for DocumentReader (document-reader.ts): unzipping and
 * parsing a big spreadsheet takes most of a second, and in main that would hold up everything
 * else, streamed replies included. It takes pictures out of them to send, too (8.10). main starts
 * it (main/index.ts).
 */
parentPort!.on('message', (job: DocumentJob) => {
  try {
    parentPort!.postMessage({ id: job.id, result: doJob(job) })
  } catch (error) {
    parentPort!.postMessage({ id: job.id, error: error instanceof Error ? error.message : String(error) })
  }
})
