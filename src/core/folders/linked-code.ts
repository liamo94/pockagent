import { readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { folderFileKind } from '@shared/folders'
import { folderPath } from './working-folder'

/** The biggest file Link code reads. Only the lines you pick are sent, so a long log is fine. */
const MAX_FILE_BYTES = 20 * 1024 * 1024

/**
 * A text file's lines, for Link code (8.3, shared/linked-lines.ts), at a path typed as an `@path`
 * is: from the chat's folder `from`, `~` or `/`. Its name is its path in the chat's folder, or
 * just its own name outside it, so the model never gets a full path with your username in it.
 * Null when there's no file there.
 */
export async function readCode(
  typed: string,
  from: string | null,
  home: string,
): Promise<{ name: string; lines: string[] } | null> {
  const full = folderPath(typed, from, home)
  const info = await stat(full).catch(() => null)
  if (!info?.isFile()) return null
  if (folderFileKind(full) !== 'text')
    throw new Error(`Link code works on text files. Attach ${basename(full)} instead.`)
  if (info.size > MAX_FILE_BYTES) throw new Error(`${basename(full)} is too large to read.`)
  const text = await readFile(full, 'utf8')
  if (text.includes('\u0000')) throw new Error(`${basename(full)} isn’t text. Attach it instead.`)
  const lines = text.split(/\r?\n/)
  // A file ending in a new line doesn't have an empty line after it.
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  const inside = from ? relative(from, full) : null
  const outside = !inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)
  const name = outside ? basename(full) : inside
  return { name, lines }
}
