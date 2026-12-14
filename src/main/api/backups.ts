import { app } from 'electron'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { readBackup, restoreKeyPath, stageRestore } from '@core/storage/backups'
import { saveKey } from '@core/storage/database-key'
import { opensWith } from '@core/storage/encryption'
import { keyFromRecoveryCode } from '@core/storage/recovery-code'
import { MIGRATIONS } from '@core/storage/sqlite-chat-store'
import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'
import { keychain } from '../database-key'

/** Backups (11.7): the folder, Back up now, and restoring one (core/storage/backups.ts). */
export const backupsApi = ({
  backups,
  settings,
  chatWindow,
  applySettings,
  emit,
  dev,
  dataDir,
  databaseKey,
}: AppContext): ApiGroups['backups'] => ({
  last: async () => backups.last(),
  pickFolder: async () => {
    const [folder] = await chatWindow.openDialog({
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Back up here',
      message: 'Choose a folder for backups of your chats. iCloud Drive keeps them off this Mac.',
    })
    if (!folder) return null
    const next = settings.update({ backupFolder: folder })
    applySettings(next)
    emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
    await backups.backUpNow()
    return folder
  },
  backUpNow: async () => backups.choice(await backups.backUpNow()),
  list: async () => backups.list(),
  choose: async () => {
    const [folder] = await chatWindow.openDialog({
      properties: ['openDirectory'],
      buttonLabel: 'Choose',
      message: 'Choose a pockagent backup, or the folder your backups are in.',
    })
    return folder ? backups.list(folder) : null
  },
  restore: async (path, code) => {
    const backup = readBackup(String(path))
    if (!backup) throw new Error('That isn’t a pockagent backup.')
    if (backup.schema > MIGRATIONS.length)
      throw new Error('That backup is from a newer pockagent. Update pockagent first.')
    const chats = join(backup.path, 'chats.sqlite')
    // Another Mac's, or from before a new recovery code (7.20): its code opens it, and its key
    // waits beside it to take over at the restart.
    if (opensWith(chats, databaseKey())) {
      // A key left from a restore that didn't go ahead would take over from this Mac's.
      rmSync(restoreKeyPath(dataDir), { force: true })
    } else {
      if (typeof code !== 'string' || !code.trim()) throw new Error('This backup needs its recovery code.')
      const key = keyFromRecoveryCode(code)
      if (!opensWith(chats, key)) throw new Error('That recovery code doesn’t open this backup.')
      await saveKey(dataDir, key, await keychain(), restoreKeyPath(dataDir))
    }
    stageRestore(dataDir, backup.path)
    // The swap happens as the app starts again (finishRestore), before the chats are opened. In
    // dev, a relaunched app would look for a dev server that quits with it: run `pnpm dev` again.
    setTimeout(() => {
      if (!dev) app.relaunch()
      app.quit()
    }, 300)
  },
})
