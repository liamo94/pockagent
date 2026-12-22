import { extname } from 'node:path'

/**
 * How pockagent opens a file in "your editor" (Settings → Editor): Find file, Changes, the vault,
 * a chat as Markdown. With an editor picked, in it: an editor shows a script, it doesn't run it.
 * With "Default app", macOS's own app only for documents, whose apps don't run them; anything else
 * (code, a script, a link file, an app) goes to an editor you have, or TextEdit, as text. A file
 * that runs from its default app, a `.py` through Python Launcher or a `.webloc` pointing at a
 * `.command`, can't run from here.
 */

/** Documents macOS's default app shows, never runs. Their names, after a link is followed. */
const DOCUMENTS = new Set([
  ...['.md', '.markdown', '.txt', '.rtf', '.csv', '.tsv', '.log'],
  ...['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.heic', '.webp', '.tif', '.tiff', '.bmp'],
  ...['.mp3', '.m4a', '.wav', '.aiff', '.flac', '.mp4', '.mov', '.m4v'],
  ...['.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt', '.pages', '.numbers', '.key', '.odt', '.ods'],
])

/** TextEdit opens anything as text, so it's the editor when you have no other. */
export const TEXTEDIT = 'com.apple.TextEdit'

export type OpenWith = { app: string } | 'default-app' | 'reveal'

export function openWith(file: {
  /** The file's own path, with any link followed. */
  path: string
  mode: number
  dir: boolean
  /** The editor Settings picks, or null for "Default app". */
  editor: string | null
  /** Editors on this Mac, best first, for "Default app" with a file that isn't a document. */
  installedEditors: readonly string[]
}): OpenWith {
  // A folder or an app bundle in Finder: opening an .app launches it.
  if (file.dir) return 'reveal'
  if (file.editor) return { app: file.editor }
  const executable = (file.mode & 0o111) !== 0
  if (!executable && DOCUMENTS.has(extname(file.path).toLowerCase())) return 'default-app'
  return { app: file.installedEditors[0] ?? TEXTEDIT }
}
