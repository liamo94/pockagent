import { toast } from 'sonner'
import { whatImportAdds } from '@shared/import-summary'
import type { Chat } from '@shared/types'
import { api } from './api'
import { useStore } from './store'

/** Export everything (11.4): asks where, then saves your chats and setup as a zip, saying so. */
export function exportEverything(): void {
  void api.data.export().then(
    (saved) =>
      saved && toast(`Exported ${saved.chats} chat${saved.chats === 1 ? '' : 's'} and your setup to ${saved.file}.`),
    (error: Error) => toast.error(error.message),
  )
}

/** Asks for an export to import, then opens the dialog saying what importing it adds (11.4). */
export function pickImport(): void {
  void api.data.pickImport().then(
    (summary) => summary && useStore.getState().setImporting(summary),
    (error: Error) => toast.error(error.message),
  )
}

/** Imports the export the dialog is about, with Undo. */
export function confirmImport(): void {
  const { importing, setImporting } = useStore.getState()
  setImporting(null)
  const added = importing && whatImportAdds(importing)
  void api.data.import().then(
    () =>
      toast(added ? `Imported ${added}.` : 'Imported.', {
        action: {
          label: 'Undo',
          onClick: () =>
            void api.data.undoImport().then(
              async () => {
                // A chat it added may be the one on screen.
                const open = useStore.getState().currentChatId
                if (open && !(await api.chats.list()).some((c) => c.id === open))
                  await useStore.getState().openChat(null)
                toast('Import undone.')
              },
              (error: Error) => toast.error(error.message),
            ),
        },
      }),
    (error: Error) => toast.error(error.message),
  )
}

export function cancelImport(): void {
  useStore.getState().setImporting(null)
  void api.data.cancelImport()
}

/**
 * Exports several chats picked in the sidebar (11.8): as Markdown files, one each in a folder you
 * choose, or as a pockagent export of just them, to import elsewhere.
 */
export function exportChats(chats: Chat[], as: 'markdown' | 'pockagent'): void {
  const ids = chats.map((c) => c.id)
  const failed = (error: Error): void => void toast.error(error.message)
  if (as === 'markdown') {
    void api.chats
      .exportMarkdownFiles(ids)
      .then(
        (done) =>
          done && toast(`Saved ${done.written} chat${done.written === 1 ? '' : 's'} as Markdown in ${done.folder}.`),
        failed,
      )
  } else {
    void api.data
      .export(ids)
      .then(
        (saved) => saved && toast(`Exported ${saved.chats} chat${saved.chats === 1 ? '' : 's'} to ${saved.file}.`),
        failed,
      )
  }
}

/** Restore from a backup (11.7): the dialog, with the backups in the folder Settings picks. */
export function restoreBackup(): void {
  void api.backups.list().then(
    (backups) => (backups.length > 0 ? useStore.getState().setRestoring(backups) : chooseBackup()),
    (error: Error) => toast.error(error.message),
  )
}

/** Asks for a backup, or a folder of them, elsewhere (another Mac's), and lists it in the dialog. */
export function chooseBackup(): void {
  void api.backups.choose().then(
    (backups) => {
      if (!backups) return
      if (backups.length === 0) toast.error('There’s no pockagent backup there.')
      else useStore.getState().setRestoring(backups)
    },
    (error: Error) => toast.error(error.message),
  )
}
