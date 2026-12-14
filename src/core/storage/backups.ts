import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import Database from 'better-sqlite3-multiple-ciphers'
import { applyKey, opensWith } from './encryption'
import { MIGRATIONS } from './sqlite-chat-store'

/**
 * Backups (11.7): a copy of your chats, still encrypted with their key, and your settings, made
 * once a day into a folder you pick (iCloud Drive, say), keeping the newest few. Each is a folder
 * of its own: `chats.sqlite`, `settings.json` and `backup.json`, which says when and how many
 * chats. On this Mac a backup opens with the chats' key; on another, with the recovery code (7.17).
 * API keys stay in this Mac's Keychain, so they aren't in it.
 */

/** How many backups are kept: the newest, by when they were made. */
export const KEEP_BACKUPS = 7
/** How long between backups made by themselves. */
export const BACK_UP_EVERY = 24 * 60 * 60 * 1000

const MANIFEST = 'backup.json'
const FORMAT = 'pockagent-backup'

export interface BackupInfo {
  /** The backup's own folder. */
  path: string
  /** Its folder's name, "pockagent 2026-12-14 09.30". */
  name: string
  madeAt: number
  chats: number
  /** How many of the database's migrations it had: an older app can't open a newer one's. */
  schema: number
  /** Which key it opens with (keyId), or null for one made before backups said. */
  keyId: string | null
}

/**
 * Says which key a backup opens with, without giving the key away (it's 32 random bytes), so a
 * list of backups needn't open each one: in iCloud Drive that would download them all.
 */
export const keyId = (key: string): string =>
  createHash('sha256').update(`pockagent backup ${key}`).digest('hex').slice(0, 16)

/**
 * The backups in `folder` made with this key, newest first: another Mac backing up to the same
 * folder has its own, and the ones from before a new recovery code (7.20) are left as they are.
 */
export const ownBackups = (folder: string, key: string): BackupInfo[] =>
  listBackups(folder).filter((b) => b.keyId === null || b.keyId === keyId(key))

/** Why a backup folder can't be written to, as a sentence, or the error as it was. */
const folderError = (error: unknown, folder: string): Error => {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS')
    return new Error(`pockagent can’t write to your backup folder (${folder}). Choose another in Settings → Data.`)
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Copies the chats at `from` to `to` with `VACUUM INTO`, on a connection of its own: a consistent
 * copy even while a reply is being saved, encrypted with the same key (SQLite's backup API won't
 * copy an encrypted database). Resolves to how many chats it holds. It can take a while for a big
 * history, so the app runs it in a worker thread (backup-worker.ts).
 */
export function copyChats(from: string, key: string, to: string): number {
  const db = new Database(from, { readonly: true, fileMustExist: true })
  try {
    applyKey(db, key)
    db.prepare('VACUUM INTO ?').run(to)
    return (db.prepare('SELECT COUNT(*) AS n FROM chats WHERE deleted_at IS NULL').get() as { n: number }).n
  } finally {
    db.close()
  }
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** "pockagent 2026-12-14 09.30", in local time. */
export const backupName = (d: Date): string =>
  `pockagent ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`

/** Whether it's time for the next backup. */
export const backupDue = (last: number | null, now: number): boolean => last === null || now - last >= BACK_UP_EVERY

/**
 * Makes a backup in `folder`, then removes all but the newest KEEP_BACKUPS made with this key
 * there (only folders that are backups). `copy` is copyChats, in a worker thread in the app. A copy
 * the key doesn't open is removed again, and throws; an old one that won't go stays, as the new
 * one is made.
 */
export async function backUp({
  dataDir,
  key,
  folder,
  now = new Date(),
  copy = async (from, key, to) => copyChats(from, key, to),
}: {
  dataDir: string
  key: string
  folder: string
  now?: Date
  copy?: (from: string, key: string, to: string) => Promise<number>
}): Promise<BackupInfo> {
  if (!existsSync(folder)) throw new Error(`Your backup folder isn’t there any more (${folder}).`)
  let name = backupName(now)
  for (let n = 2; existsSync(join(folder, name)); n++) name = `${backupName(now)} ${n}`
  const path = join(folder, name)
  try {
    mkdirSync(path)
  } catch (error) {
    throw folderError(error, folder)
  }
  let info: BackupInfo
  try {
    const chats = await copy(join(dataDir, 'chats.sqlite'), key, join(path, 'chats.sqlite'))
    if (!opensWith(join(path, 'chats.sqlite'), key)) throw new Error('The backup’s copy of your chats didn’t open.')
    const settings = join(dataDir, 'settings.json')
    if (existsSync(settings)) copyFileSync(settings, join(path, 'settings.json'))
    info = { path, name, madeAt: now.getTime(), chats, schema: MIGRATIONS.length, keyId: keyId(key) }
    const { madeAt, schema } = info
    writeFileSync(
      join(path, MANIFEST),
      JSON.stringify({ format: FORMAT, schema, madeAt, chats, keyId: info.keyId }, null, 2),
    )
  } catch (error) {
    rmSync(path, { recursive: true, force: true })
    throw folderError(error, folder)
  }
  for (const old of ownBackups(folder, key).slice(KEEP_BACKUPS)) {
    try {
      rmSync(old.path, { recursive: true, force: true })
    } catch {
      // Tried again after the next backup.
    }
  }
  return info
}

/** The backup in `path`, or null if it isn't one. */
export function readBackup(path: string): BackupInfo | null {
  try {
    const manifest = JSON.parse(readFileSync(join(path, MANIFEST), 'utf8')) as Record<string, unknown>
    if (manifest.format !== FORMAT || typeof manifest.madeAt !== 'number') return null
    if (!existsSync(join(path, 'chats.sqlite'))) return null
    const name = path.split(/[\\/]/).pop() ?? path
    return {
      path,
      name,
      madeAt: manifest.madeAt,
      chats: typeof manifest.chats === 'number' ? manifest.chats : 0,
      schema: typeof manifest.schema === 'number' ? manifest.schema : 0,
      keyId: typeof manifest.keyId === 'string' ? manifest.keyId : null,
    }
  } catch {
    return null
  }
}

/** The backups in `folder`, newest first; or `folder` itself, if it's one. */
export function listBackups(folder: string): BackupInfo[] {
  const itself = readBackup(folder)
  if (itself) return [itself]
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return []
  }
  return names.flatMap((n) => readBackup(join(folder, n)) ?? []).sort((a, b) => b.madeAt - a.madeAt)
}

/** A restore waits here for the next launch, which puts the backup in place before opening the chats. */
const pendingPath = (dataDir: string): string => join(dataDir, 'restore.json')
/** The key a backup from another Mac opens with (from its recovery code), waiting with it. */
export const restoreKeyPath = (dataDir: string): string => join(dataDir, 'database.key.restore')

/**
 * Asks for `backup` to be put in place at the next launch (finishRestore): the chats can't be
 * swapped while they're open. A key for it, if it isn't this Mac's, waits in restoreKeyPath.
 */
export function stageRestore(dataDir: string, backup: string): void {
  writeFileSync(pendingPath(dataDir), JSON.stringify({ backup }))
}

/** The files a restore sets aside, as `chats-before-restore-<date>.sqlite` and so on. */
const CHATS_FILES = ['chats.sqlite', 'chats.sqlite-wal', 'chats.sqlite-shm', 'chats.sqlite-journal']

/**
 * At launch, before the chats open: puts a staged backup's chats and settings in place, setting
 * aside what was there (`chats-before-restore-<date>.sqlite`, with a copy of its key, and
 * `settings-before-restore-<date>.json`), so nothing is lost. Its key from the recovery code
 * becomes the key, if it came with one. Resolves to the name the old chats were given, or null
 * when nothing was waiting (or the backup has gone, which cancels it). The backup is copied in
 * before anything is set aside, so one that can't be read (iCloud Drive offline, say) throws with
 * today's chats still in place.
 */
export function finishRestore(dataDir: string, now = new Date()): string | null {
  const pending = pendingPath(dataDir)
  if (!existsSync(pending)) return null
  let backup: BackupInfo | null
  try {
    backup = readBackup((JSON.parse(readFileSync(pending, 'utf8')) as { backup: string }).backup)
  } catch {
    backup = null
  }
  rmSync(pending)
  const newKey = restoreKeyPath(dataDir)
  if (!backup) {
    rmSync(newKey, { force: true })
    return null
  }
  const incoming = join(dataDir, 'chats.sqlite.restoring')
  const backupSettings = join(backup.path, 'settings.json')
  let newSettings: Buffer | null
  try {
    newSettings = existsSync(backupSettings) ? readFileSync(backupSettings) : null
    copyFileSync(join(backup.path, 'chats.sqlite'), incoming)
  } catch (error) {
    rmSync(incoming, { force: true })
    rmSync(newKey, { force: true })
    // The code ("EACCES"), not the message, which spells out both paths.
    const why = (error as NodeJS.ErrnoException).code ?? (error as Error).message
    throw new Error(`The backup couldn’t be read (${why}), so your chats are as they were.`, { cause: error })
  }
  const date = now.toISOString().slice(0, 10)
  let name = `chats-before-restore-${date}`
  for (let n = 2; existsSync(join(dataDir, `${name}.sqlite`)); n++) name = `chats-before-restore-${date}-${n}`
  for (const file of CHATS_FILES) {
    const from = join(dataDir, file)
    if (existsSync(from)) renameSync(from, join(dataDir, file.replace('chats', name)))
  }
  const key = join(dataDir, 'database.key')
  if (existsSync(key)) copyFileSync(key, join(dataDir, `${name.replace('chats', 'database')}.key`))
  renameSync(incoming, join(dataDir, 'chats.sqlite'))
  const settings = join(dataDir, 'settings.json')
  if (newSettings) {
    if (existsSync(settings)) renameSync(settings, join(dataDir, `${name.replace('chats', 'settings')}.json`))
    writeFileSync(settings, newSettings)
  }
  if (existsSync(newKey)) renameSync(newKey, key)
  return `${name}.sqlite`
}
