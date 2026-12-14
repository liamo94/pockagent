import { parentPort } from 'node:worker_threads'
import { copyChats } from './backups'

/**
 * Copies the chats for a backup (11.7, backups.ts) in a worker thread: `VACUUM INTO` runs to the
 * end without letting go, so in main a big history would hold up everything else for seconds.
 * One worker per backup; main starts it (main/backups.ts).
 */
parentPort!.on('message', ({ from, key, to }: { from: string; key: string; to: string }) => {
  try {
    parentPort!.postMessage({ chats: copyChats(from, key, to) })
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
