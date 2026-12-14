import { shell } from 'electron'
import { saveToVault, searchVault, vaultFile, vaultNote } from '@core/vault/vault'
import type { ApiGroups } from '@shared/api'
import { partOfChat, readChatPart } from '@shared/markdown'
import { modelName } from '@shared/model-ref'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'
import { openInEditor } from '../editor'

/** The vault (11.11, core/vault/vault.ts): the folder Settings → Vault picks, and what's saved there. */
export const vaultApi = ({
  store,
  providers,
  settings,
  chatWindow,
  applySettings,
  emit,
  dev,
}: AppContext): ApiGroups['vault'] => {
  /** Asks for the vault's folder and keeps it in Settings. Null if you cancel. */
  const pick = async (): Promise<string | null> => {
    const [folder] = await chatWindow.openDialog({
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Use as vault',
      message: 'Choose the folder to save notes in. An Obsidian vault works.',
    })
    if (!folder) return null
    const next = settings.update({ vaultFolder: folder })
    applySettings(next)
    emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
    return folder
  }
  const folder = (): string => {
    const at = settings.settings.vaultFolder
    if (!at) throw new Error('Pick a vault folder in Settings → Vault first.')
    return at
  }
  return {
    pick,
    save: async (chatId, sent) => {
      const at = settings.settings.vaultFolder ?? (await pick())
      if (!at) return null
      const chat = await store.getChat(chatId)
      if (!chat) throw new Error('That chat has been deleted.')
      const messages = partOfChat(await store.listMessages(chatId), readChatPart(sent))
      if (!messages) throw new Error('That message has been deleted.')
      const models = await providers.models()
      const now = new Date()
      return saveToVault(
        at,
        chat.title,
        vaultNote(chat, messages, (ref) => modelName(models, ref), now),
        now,
      )
    },
    search: async (query) => {
      const at = settings.settings.vaultFolder
      return at ? searchVault(at, query) : []
    },
    open: (fileName) => openInEditor(vaultFile(folder(), fileName), settings.settings.editor),
    reveal: async (fileName) => {
      const at = folder()
      if (fileName) shell.showItemInFolder(vaultFile(at, fileName))
      else void shell.openPath(at)
    },
  }
}
