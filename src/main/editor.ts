import { shell } from 'electron'
import { EDITORS, type EditorId } from '@shared/editors'
import { platform } from './platform'

/** Opens a file in the editor picked in Settings. Resolves to an error message or null. */
export async function openInEditor(path: string, editor: EditorId): Promise<string | null> {
  const { name, bundleId } = EDITORS[editor]
  if (!bundleId) {
    const error = await shell.openPath(path)
    return error ? `Couldn't open the chat: ${error}` : null
  }
  try {
    await platform.openWith(path, bundleId)
    return null
  } catch {
    return `Couldn't open the chat in ${name}. Is it installed? You can pick another editor in Settings.`
  }
}
