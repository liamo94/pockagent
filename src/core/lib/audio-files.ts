import { rmSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Audio written to disk for a moment, for the macOS tools that only read files: SpeechAnalyzer
 * (7.7), afconvert and afinfo. Each job has a folder of its own, deleted when it's done. A crash
 * or a forced quit would leave one behind, so the whole lot is emptied at launch and at quit too,
 * as attachment copies are (main/attachment-copies.ts).
 */
const AUDIO_FILES = join(tmpdir(), 'pockagent-audio')

/** Writes `data` as `name` in a folder of its own, runs `use` with its path and folder, then deletes the folder. */
export function withAudioFile<T>(
  name: string,
  data: Uint8Array,
  use: (path: string, folder: string) => Promise<T>,
  root = AUDIO_FILES,
): Promise<T> {
  return withAudioFolder(async (folder) => {
    const path = join(folder, name)
    await writeFile(path, data, { mode: 0o600 })
    return use(path, folder)
  }, root)
}

/** Runs `use` with a folder of its own to write audio in, then deletes the folder. */
export async function withAudioFolder<T>(use: (folder: string) => Promise<T>, root = AUDIO_FILES): Promise<T> {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const folder = await mkdtemp(join(root, 'job-'))
  try {
    return await use(folder)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Synchronous, since the app exits right after will-quit, before anything that waits would finish. */
export const clearAudioFiles = (root = AUDIO_FILES): void => rmSync(root, { recursive: true, force: true })
