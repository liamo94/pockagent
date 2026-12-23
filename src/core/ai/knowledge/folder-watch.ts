import { watch as watchFs } from 'node:fs'
import { BUILT_IN_IGNORES } from '../context/folder'
import { isKnowledgeFile } from './knowledge-index'

/**
 * Watching a knowledge folder for changes (14.10), so what's added, edited or deleted is indexed
 * without Index again. macOS tells Node about a whole folder tree at once (FSEvents), so one watch
 * covers it however deep it goes. Changes come in bursts (a save writes a file two or three times,
 * a copy brings hundreds), so indexing waits until the folder has been quiet a moment.
 */

/** Where a change never matters: what walkFolder skips or doesn't look into (dependencies, builds, caches). */
const NEVER = new Set([
  '.git',
  '.DS_Store',
  ...BUILT_IN_IGNORES.filter((p) => p.endsWith('/') && !p.includes('*')).map((p) => p.slice(0, -1)),
])

/** How long the folder must be quiet before what changed is read. */
export const QUIET_MS = 2000

/** Starts watching a folder: `onChange` with the path inside it that changed, if known. */
export type Watch = (
  folder: string,
  onChange: (path: string | null) => void,
  onError: (error: Error) => void,
) => { close(): void }

/** Node's recursive fs.watch: on macOS, one FSEvents stream for the whole tree. */
export const watchFolder: Watch = (folder, onChange, onError) => {
  const watcher = watchFs(folder, { recursive: true, persistent: false }, (_event, path) =>
    onChange(path ? String(path).replaceAll('\\', '/') : null),
  )
  watcher.on('error', onError)
  return watcher
}

/**
 * Whether a change could matter to the index: a file it reads, or a folder (which may have brought
 * or taken files). Not git's own files, installed packages or a build's output, which indexing
 * doesn't look into, or files it doesn't read, such as pictures.
 */
export function mattersToKnowledge(path: string | null): boolean {
  if (path === null) return true
  const parts = path.split('/')
  if (parts.some((part) => NEVER.has(part))) return false
  const name = parts.at(-1) ?? ''
  // A .gitignore says which files are read; anything else hidden never is (isKnowledgeFile).
  if (name === '.gitignore' && !parts.slice(0, -1).some((part) => part.startsWith('.'))) return true
  if (isKnowledgeFile(path)) return true
  // A name without a dot is most likely a folder: renaming or deleting one moves its files.
  return !name.includes('.') && !parts.some((part) => part.startsWith('.'))
}

interface Watching {
  handle: { close(): void } | null
  /** Waiting for the folder to be quiet. */
  timer: ReturnType<typeof setTimeout> | null
}

/**
 * Watches folders and calls `changed` for one once it has been quiet `QUIET_MS` after a change
 * that matters. A folder that can't be watched (gone, a drive unplugged) is let go: indexing says
 * it's missing, and Index again or the next launch tries again.
 */
export class FolderWatcher {
  private watching = new Map<string, Watching>()

  constructor(
    private readonly changed: (folder: string) => void,
    private readonly watch: Watch = watchFolder,
    private readonly quietMs = QUIET_MS,
  ) {}

  /** Watches exactly these folders: starts the new ones, stops the rest. */
  set(folders: Iterable<string>): void {
    const wanted = new Set(folders)
    for (const folder of [...this.watching.keys()]) if (!wanted.has(folder)) this.stop(folder)
    for (const folder of wanted) this.start(folder)
  }

  /** Starts watching a folder, if it isn't already. */
  start(folder: string): void {
    if (this.watching.has(folder)) return
    const entry: Watching = { handle: null, timer: null }
    this.watching.set(folder, entry)
    const onChange = (path: string | null): void => {
      if (!mattersToKnowledge(path)) return
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        this.changed(folder)
      }, this.quietMs)
      entry.timer.unref?.()
    }
    try {
      entry.handle = this.watch(folder, onChange, () => this.stop(folder))
    } catch {
      this.watching.delete(folder)
    }
  }

  stop(folder: string): void {
    const entry = this.watching.get(folder)
    if (!entry) return
    if (entry.timer) clearTimeout(entry.timer)
    entry.handle?.close()
    this.watching.delete(folder)
  }

  /** The folders being watched now. */
  folders(): string[] {
    return [...this.watching.keys()]
  }

  close(): void {
    for (const folder of [...this.watching.keys()]) this.stop(folder)
  }
}
