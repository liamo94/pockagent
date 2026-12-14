import { join } from 'node:path'
import { backupDue, backUp, listBackups, type BackupInfo } from '@core/storage/backups'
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

  /** As Settings and Restore list one: whether this Mac's key opens it. */
  choice(backup: BackupInfo): BackupChoice {
    const { path, name, madeAt, chats } = backup
    return { path, name, madeAt, chats, needsCode: !opensWith(join(path, 'chats.sqlite'), this.o.key()) }
  }

  list(folder = this.o.settings.settings.backupFolder): BackupChoice[] {
    return folder ? listBackups(folder).map((b) => this.choice(b)) : []
  }

  /** Backs up now, or joins the one that's running. Throws a sentence if it can't. */
  backUpNow(): Promise<BackupInfo> {
    const folder = this.o.settings.settings.backupFolder
    if (!folder) return Promise.reject(new Error('Choose a backup folder in Settings → Data first.'))
    this.running ??= backUp({ dataDir: this.o.dataDir, key: this.o.key(), folder, copy: copyInWorker }).finally(
      () => (this.running = null),
    )
    return this.running
  }

  /** Backs up if a day has passed since the newest backup. A failure says so once, as a toast. */
  async check(): Promise<void> {
    const folder = this.o.settings.settings.backupFolder
    if (!folder || this.running) return
    if (!backupDue(listBackups(folder)[0]?.madeAt ?? null, Date.now())) return
    await this.backUpNow().catch((error: Error) =>
      this.o.emit({ type: 'toast', kind: 'error', message: `Your chats couldn’t be backed up. ${error.message}` }),
    )
  }
}
