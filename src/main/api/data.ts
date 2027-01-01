import { open, readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import type { ImportUndo } from '@core/storage/chat-store'
import { readExport, writeExport } from '@core/storage/export-file'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * Export everything and import it again (11.4, core/storage/export-file.ts): your chats and your
 * setup as a zip, here or on another Mac. Main keeps the export you picked until you import or
 * cancel, and the last import until another, for Undo.
 */
export const dataApi = ({ store, chatWindow, emit, snoozes }: AppContext): ApiGroups['data'] => {
  let picked: (ReturnType<typeof readExport> & { file: string }) | null = null
  let lastImport: ImportUndo | null = null
  /** Prompts, personas, projects and memory have lists of their own to refresh; chats tell the store. */
  const setupChanged = (): void => {
    for (const type of ['prompts-changed', 'personas-changed', 'projects-changed', 'memory-changed'] as const) {
      emit({ type })
    }
  }
  return {
    export: async (chatIds) => {
      const d = new Date()
      const some = Array.isArray(chatIds) ? chatIds.filter((id): id is string => typeof id === 'string') : undefined
      const what = some ? `${some.length} chat${some.length === 1 ? '' : 's'} ` : ''
      const path = await chatWindow.saveDialog({
        defaultPath: join(
          app.getPath('downloads'),
          `pockagent ${what}${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`,
        ),
        filters: [{ name: 'pockagent export', extensions: ['zip'] }],
      })
      if (!path) return null
      const file = await open(path, 'w')
      let chats: number
      try {
        chats = await writeExport(store, async (chunk) => void (await file.write(chunk)), { chatIds: some })
      } catch (error) {
        // Half an export (a full disk, say) would only fail to import later.
        await file.close()
        await rm(path, { force: true })
        throw error
      }
      await file.close()
      return { file: basename(path), chats }
    },
    pickImport: async () => {
      const [path] = await chatWindow.openDialog({
        properties: ['openFile'],
        filters: [{ name: 'pockagent export', extensions: ['zip'] }],
        buttonLabel: 'Import',
        message: 'Choose a pockagent export to import. Chats already here are left as they are.',
      })
      if (!path) return null
      picked = { ...readExport(new Uint8Array(await readFile(path))), file: basename(path) }
      return { ...store.planImport(picked.rows).summary, file: picked.file }
    },
    import: async () => {
      if (!picked) throw new Error('Choose an export to import first.')
      // Planned again: something may have changed since it was picked.
      lastImport = store.applyImport(store.planImport(picked.rows), picked.blob)
      picked = null
      setupChanged()
      // Snoozed chats it brought need the timer, and may be due already.
      void snoozes.check().catch(() => {})
    },
    cancelImport: async () => {
      picked = null
    },
    undoImport: async () => {
      if (!lastImport) return
      store.undoImport(lastImport)
      lastImport = null
      setupChanged()
    },
  }
}
