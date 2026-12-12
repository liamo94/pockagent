import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { folderTree, readFolderFile, walkFolder } from '@core/ai/context/folder'
import { readCode } from '@core/folders/linked-code'
import { mentionSearch } from '@core/folders/mention-search'
import { findFolder, folderPath, recentFolders } from '@core/folders/working-folder'
import type { ApiGroups } from '@shared/api'
import { audioType, MAX_AUDIO_BYTES } from '@shared/audio'
import { MAX_FOLDER_FILES, type FolderListing } from '@shared/folders'
import type { AppContext } from '../app-context'
import { MAX_PDF_BYTES } from '../attachments'

/** How many folder handles main keeps. */
const MAX_OPENED = 100

export const foldersApi = ({ chatWindow, store }: AppContext): ApiGroups['folders'] => {
  /**
   * Folders you picked, dropped or typed, by their handle: the only places `read` reads from. The
   * oldest are forgotten past MAX_OPENED; a chip that old says to attach its folder again.
   */
  const opened = new Map<string, string>()
  const mentions = mentionSearch({
    home: homedir(),
    recent: async () => recentFolders(homedir(), await store.listChats()),
  })

  const list = async (root: string): Promise<FolderListing> => {
    const { name, entries, truncated } = await walkFolder(root)
    const id = randomUUID()
    opened.set(id, root)
    if (opened.size > MAX_OPENED) opened.delete(opened.keys().next().value!)
    return { id, name, entries, tree: folderTree(entries, { truncated }), truncated }
  }

  return {
    choose: async () => {
      const [path] = await chatWindow.openDialog({ properties: ['openDirectory'], buttonLabel: 'Attach' })
      return path ? list(path) : null
    },
    open: async (path, from = null) => {
      const full = folderPath(path, from, homedir())
      const info = await stat(full).catch(() => null)
      if (info?.isDirectory()) return { folder: await list(full) }
      if (!info?.isFile()) return null
      // The UI checks it as it would any file you attach; this only stops a huge one being read.
      if (info.size > (audioType(full) ? MAX_AUDIO_BYTES : MAX_PDF_BYTES))
        throw new Error(`${basename(full)} is too large to attach.`)
      return { file: { name: basename(full), data: new Uint8Array(await readFile(full)) } }
    },
    read: async (folderId, paths) => {
      const root = opened.get(folderId)
      if (!root) throw new Error('That folder isn’t open any more. Attach it again.')
      if (paths.length > MAX_FOLDER_FILES) throw new Error(`Tick up to ${MAX_FOLDER_FILES} files.`)
      return Promise.all(
        paths.map((path) =>
          readFolderFile(root, path, MAX_PDF_BYTES).then(
            (data) => ({ path, data }),
            (error: Error) => ({ path, error: error.message }),
          ),
        ),
      )
    },
    home: async () => homedir(),
    recent: async () => recentFolders(homedir(), await store.listChats()),
    find: (typed, from) => findFolder(typed, from, homedir()),
    mentions: (query, from) => mentions(query, from),
    code: (path, from) => readCode(path, from, homedir()),
    pick: async () => {
      const [path] = await chatWindow.openDialog({
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: 'Link',
      })
      return path ?? null
    },
  }
}
