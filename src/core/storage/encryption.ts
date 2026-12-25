import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, openSync, readSync, closeSync, rmSync, statSync, writeFileSync } from 'node:fs'
import Database from 'better-sqlite3-multiple-ciphers'

/**
 * Encrypting chats.sqlite (7.4). better-sqlite3-multiple-ciphers is better-sqlite3 built with
 * SQLite3 Multiple Ciphers, which encrypts every page of the file. We use its SQLCipher 4 scheme,
 * so tools that read SQLCipher (DB Browser for SQLite, the `sqlcipher` shell) can open the file
 * with the key. The key is 32 random bytes, kept encrypted by the Keychain (database-key.ts).
 * A raw key skips SQLCipher's slow passphrase stretching: it's random already.
 */

/** A new key: 32 random bytes as hex. */
export const newDatabaseKey = (): string => randomBytes(32).toString('hex')

const NOT_A_KEY = 'A database key is 64 hex characters.'

export function checkKey(key: string): void {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(NOT_A_KEY)
}

/** Opens the database with `key`. Must come before anything else reads it. */
export function applyKey(db: Database.Database, key: string): void {
  checkKey(key)
  db.pragma("cipher = 'sqlcipher'")
  db.pragma('legacy = 4')
  db.pragma(`key = "x'${key}'"`)
}

/** Every plain SQLite file starts with these 16 bytes; an encrypted one starts with random ones. */
const PLAIN_HEADER = 'SQLite format 3\u0000'

/** Whether `path` is a SQLite database that isn't encrypted. */
export function isPlain(path: string): boolean {
  if (!existsSync(path) || statSync(path).size < 16) return false
  const header = Buffer.alloc(16)
  const fd = openSync(path, 'r')
  try {
    readSync(fd, header, 0, 16, 0)
  } finally {
    closeSync(fd)
  }
  return header.toString('latin1') === PLAIN_HEADER
}

/** Whether `path` may hold encrypted chats: anything but a plain file, or one being encrypted. */
export function mayBeEncrypted(path: string): boolean {
  if (existsSync(copyOf(path))) return true
  return existsSync(path) && statSync(path).size > 0 && !isPlain(path)
}

const TABLES = ['chats', 'messages', 'attachments'] as const

const counts = (db: Database.Database): number[] =>
  TABLES.map((t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n)

/** The plain copy encryptInPlace keeps while it works. */
const copyOf = (path: string): string => `${path}.encrypting`

/**
 * How long opening the chats waits for another program's lock (DB Browser writing to them, say)
 * before saying they're locked: SQLite's own 5 s. Tests of a locked file shorten it.
 */
export const lockWait = { ms: 5000 }

/** Opens `path` (with `key`, if given), runs `use`, and closes it whatever happens. */
function using<T>(path: string, key: string | null, use: (db: Database.Database) => T, readonly = false): T {
  const db = new Database(path, { readonly, fileMustExist: true, timeout: lockWait.ms })
  try {
    if (key) applyKey(db, key)
    return use(db)
  } finally {
    db.close()
  }
}

/** The row counts of a database that opens and passes quick_check, or null. */
function checked(path: string, key: string | null): number[] | null {
  try {
    return using(path, key, (db) => (db.pragma('quick_check', { simple: true }) === 'ok' ? counts(db) : null), true)
  } catch {
    return null
  }
}

/** Whether `key` opens the database at `path`. A wrong key reads as noise: "file is not a database". */
export const opensWith = (path: string, key: string): boolean => openError(path, key) === null

/**
 * Why `key` doesn't open the database at `path`, or null when it does. A wrong key, or a file too
 * damaged to tell, is SQLite's "file is not a database" (`isNotADatabase`); anything else is about
 * reaching the file: another program has it locked, or it can't be read.
 */
export function openError(path: string, key: string): Error | null {
  try {
    using(path, key, (db) => db.prepare('SELECT COUNT(*) FROM sqlite_master').get(), true)
    return null
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

/** A wrong key, a key that isn't one, or a file too damaged to tell which. */
export const isNotADatabase = (error: Error): boolean =>
  (error as { code?: string }).code === 'SQLITE_NOTADB' || error.message === NOT_A_KEY

/**
 * Puts the plain copy back over `path`. A journal or log left beside it belongs to the file being
 * replaced, and SQLite would apply it to the copy, so they go first.
 */
function putBack(copy: string, path: string): void {
  for (const leftover of ['-journal', '-wal', '-shm']) rmSync(`${path}${leftover}`, { force: true })
  copyFileSync(copy, path)
}

/**
 * Encrypts a plain chats.sqlite in place with `key`, once. A copy is kept while it works, and put
 * back if anything goes wrong; once the encrypted file opens with every row there, the copy is
 * overwritten with zeros and deleted, so no plain copy of your chats is left behind. A run cut off
 * partway (a crash, a power cut) left its copy, so that's finished first. Returns whether there was
 * anything to encrypt.
 */
export function encryptInPlace(path: string, key: string): boolean {
  checkKey(key)
  const copy = copyOf(path)
  if (existsSync(copy)) recover(path, copy, key)
  if (!isPlain(path)) return false
  // Everything in the file itself, and out of WAL mode: rekeying needs the old journal.
  const before = using(path, null, (plain) => {
    plain.pragma('wal_checkpoint(TRUNCATE)')
    plain.pragma('journal_mode = DELETE')
    return counts(plain)
  })
  try {
    copyFileSync(path, copy)
    // Rewrites every page encrypted, over the plain one.
    using(path, null, (db) => {
      db.pragma("cipher = 'sqlcipher'")
      db.pragma('legacy = 4')
      db.pragma(`rekey = "x'${key}'"`)
    })
    if (checked(path, key)?.join() !== before.join()) {
      throw new Error('The encrypted copy of your chats didn’t match the original.')
    }
  } catch (error) {
    putBack(copy, path)
    throw error
  } finally {
    eraseFile(copy)
  }
  return true
}

/**
 * After a run that was cut off: keeps the file if it opens whole (it got as far as encrypting, or
 * never started), and otherwise puts the copy back to encrypt again. Either way the copy goes.
 */
function recover(path: string, copy: string, key: string): void {
  const expected = checked(copy, null)
  const found = checked(path, isPlain(path) ? null : key)
  if (found && (!expected || found.join() === expected.join())) return eraseFile(copy)
  // The copy is only cut short if the run stopped while making it, before the file was touched.
  if (!expected) throw new Error(`Your chats can’t be opened, and ${copy} isn’t a whole copy of them.`)
  putBack(copy, path)
  eraseFile(copy)
}

/** Overwrites a file with zeros before deleting it, so its bytes aren't left where it was. */
function eraseFile(path: string): void {
  if (!existsSync(path)) return
  writeFileSync(path, Buffer.alloc(statSync(path).size))
  rmSync(path)
}
