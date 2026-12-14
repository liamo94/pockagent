import { createHash } from 'node:crypto'
import { join } from 'node:path'

/**
 * Where the command-line tool's socket is (10.8): in the data folder, which only you can open.
 * macOS caps a socket's path at 104 bytes, so a long data folder's goes in your own temporary folder,
 * named after the data folder.
 */
export function socketPath(dataDir: string, tempDir: string): string {
  const inData = join(dataDir, 'pockagent.sock')
  if (Buffer.byteLength(inData) < 100) return inData
  return join(tempDir, `pockagent-${createHash('sha1').update(dataDir).digest('hex').slice(0, 12)}.sock`)
}
