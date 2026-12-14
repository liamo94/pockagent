import { join } from 'node:path'
import { backupDue, backUp, keyId, listBackups, ownBackups, type BackupInfo } from '@core/storage/backups'
import { opensWith } from '@core/storage/encryption'
import type { SettingsStore } from '@core/settings/settings-store'
import type { AppEvent, BackupChoice } from '@shared/types'
import createBackupWorker from '@core/storage/backup-worker?nodeWorker'

/** How often to look whether a backup is due, for a Mac that stays on with pockagent open. */
const CHECK_EVERY = 60 * 60 * 1000

/** Copies the chats in a worker thread of its own (backup-worker.ts), so main isn't held up. */
const copyInWorker = (from: string, key: string, to: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const worker = createBackupWorker({})
    worker.once('message', (done: { chats?: number; error?: string }) => {
      void worker.terminate()
      if (done.error !== undefined) reject(new Error(done.error))
      else resolve(done.chats ?? 0)
    })
    worker.once('error', reject)
    worker.postMessage({ from, key, to })
  })

/**
 * Backups (11.7, core/storage/backups.ts) while the app runs: one when a day has passed since the
 * newest in the folder Settings picks, looked at on launch and each hour, and Back up now.
 */
export class Backups {
  private running: Promise<BackupInfo> | null = null
  private timer: NodeJS.Timeout | null = null
  /** The last failure check() toasted, so a folder that's gone (a drive unplugged) says so once, not each hour. */
  private failed: string | null = null

  constructor(
    private readonly o: {
      dataDir: string
      key: () => string
      settings: SettingsStore
      emit: (event: AppEvent) => void
    },
  ) {}

  start(): void {
    setTimeout(() => void this.check(), 10_000)
    this.timer = setInterval(() => void this.check(), CHECK_EVERY)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
  }

  /**
   * As Settings and Restore list one: whether this Mac's key opens it. Its manifest says, so it
   * isn't opened (downloaded, in iCloud Drive) to find out; only one from before that is.
   */
  choice(backup: BackupInfo): BackupChoice {
    const { path, name, madeAt, chats } = backup
    const needsCode = backup.keyId
      ? backup.keyId !== keyId(this.o.key())
      : !opensWith(join(path, 'chats.sqlite'), this.o.key())
    return { path, name, madeAt, chats, needsCode }
  }

  list(folder = this.o.settings.settings.backupFolder): BackupChoice[] {
    return folder ? listBackups(folder).map((b) => this.choice(b)) : []
  }

  /** The newest backup of these chats in the folder Settings picks: not another Mac's. */
  last(): BackupChoice | null {
    const folder = this.o.settings.settings.backupFolder
    const newest = folder ? ownBackups(folder, this.o.key())[0] : undefined
    return newest ? this.choice(newest) : null
  }

  /** Backs up now, or joins the one that's running. Throws a sentence if it can't. */
  backUpNow(): Promise<BackupInfo> {
    const folder = this.o.settings.settings.backupFolder
    if (!folder) return Promise.reject(new Error('Choose a backup folder in Settings → Data first.'))
    this.running ??= backUp({ dataDir: this.o.dataDir, key: this.o.key(), folder, copy: copyInWorker })
      .then((made) => {
        this.failed = null
        return made
      })
      .finally(() => (this.running = null))
    return this.running
  }

  /**
   * Backs up if a day has passed since the newest backup of these chats (another Mac's in the same
   * folder doesn't count). A failure says so as a toast, once until it changes or a backup works.
   */
  async check(): Promise<void> {
    const folder = this.o.settings.settings.backupFolder
    if (!folder || this.running) return
    if (!backupDue(ownBackups(folder, this.o.key())[0]?.madeAt ?? null, Date.now())) return
    await this.backUpNow().catch((error: Error) => {
      if (error.message === this.failed) return
      this.failed = error.message
      this.o.emit({ type: 'toast', kind: 'error', message: `Your chats couldn’t be backed up. ${error.message}` })
    })
  }
}
