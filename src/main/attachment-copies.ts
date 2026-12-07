import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { attachmentFileName } from '@core/lib/file-name'

/**
 * Copies of attachments on disk, for Quick Look and other apps to open: they can't read from the
 * database. Each goes in a folder of its own, so two files with the same name don't clash. The
 * whole lot is emptied at launch and at quit, so nothing you attached lingers in a temp folder.
 */
const dir = (): string => join(app.getPath('temp'), 'pockagent-attachments')

export async function writeCopy(name: string, mediaType: string, data: Uint8Array): Promise<string> {
  const folder = join(dir(), randomUUID())
  await mkdir(folder, { recursive: true })
  const path = join(folder, attachmentFileName(name, mediaType))
  await writeFile(path, data)
  return path
}

/** Synchronous, since the app exits right after will-quit, before anything that waits would finish. */
export const clearCopies = (): void => rmSync(dir(), { recursive: true, force: true })
