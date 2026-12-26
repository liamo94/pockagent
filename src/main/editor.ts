import { realpath, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { shell } from 'electron'
import { openWith } from '@core/folders/open-with'
import { EDITORS, type EditorId } from '@shared/editors'
import type { OpenInAppId } from '@shared/open-in'
import { openInApps } from './open-in'
import { platform } from './platform'

/** The apps Open folder in… knows that are editors, best first, for a file that isn't a document. */
const EDITOR_APPS: OpenInAppId[] = ['vscode', 'cursor', 'windsurf', 'zed', 'sublime', 'xcode']

/**
 * Opens a file in the editor picked in Settings, or with "Default app", a document in its own app
 * and anything else in an editor, so nothing runs (core/folders/open-with.ts). With `at`, a link to
 * code in a reply, at that line when the editor has a way (core/folders/open-at-line.ts), else at
 * the top. Resolves to an error message or null.
 */
export async function openInEditor(
  path: string,
  editor: EditorId,
  at?: { line: number | null; column: number | null },
): Promise<string | null> {
  // The file a link points at, whose name and mode say what opening it does.
  const real = await realpath(path).catch(() => null)
  const info = real && (await stat(real).catch(() => null))
  if (!real || !info) return `${basename(path)} isn’t there any more.`
  const picked = EDITORS[editor].bundleId ?? null
  const installed = picked ? [] : (await openInApps()).filter((a) => EDITOR_APPS.includes(a.id))
  const how = openWith({
    path: real,
    mode: info.mode,
    dir: info.isDirectory(),
    editor: picked,
    installedEditors: installed.map((a) => a.bundleId),
  })
  if (how === 'reveal') {
    shell.showItemInFolder(real)
    return null
  }
  if (how === 'default-app') {
    const error = await shell.openPath(real)
    return error ? `Couldn't open ${basename(path)}: ${error}` : null
  }
  try {
    if (at?.line && (await platform.openAtLine(real, at.line, at.column, how.app).catch(() => false))) return null
    await platform.openWith(real, how.app)
    return null
  } catch {
    const name = picked ? EDITORS[editor].name : 'an editor'
    return `Couldn't open ${basename(path)} in ${name}. Is it installed? You can pick another editor in Settings.`
  }
}
