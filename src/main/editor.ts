import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { shell } from 'electron'
import { EDITORS, type EditorId } from '@shared/editors'

const run = promisify(execFile)

/** Opens a file in the editor picked in Settings. Resolves to an error message or null. */
export async function openInEditor(path: string, editor: EditorId): Promise<string | null> {
  const { name, bundleId } = EDITORS[editor]
  if (!bundleId) {
    const error = await shell.openPath(path)
    return error ? `Couldn't open the chat: ${error}` : null
  }
  try {
    await run('open', ['-b', bundleId, path])
    return null
  } catch {
    return `Couldn't find ${name}. Pick another editor in Settings.`
  }
}
