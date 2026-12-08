import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, openSync, readSync, closeSync, rmSync, statSync, writeFileSync } from 'node:fs'
import Database from 'better-sqlite3-multiple-ciphers'

/**
 * Encrypting chats.sqlite (7.4). better-sqlite3-multiple-ciphers is better-sqlite3 built with
 * SQLite3 Multiple Ciphers, which encrypts every page of the file. We use its SQLCipher 4 scheme,
 * so tools that read SQLCipher (DB Browser for SQLite, the `sqlcipher` shell) can open the file
 * with the key. The key is 32 random bytes, kept encrypted by the Keychain (main/database-key.ts).
 * A raw key skips SQLCipher's slow passphrase stretching: it's random already.
 */

/** A new key: 32 random bytes as hex. */
export const newDatabaseKey = (): string => randomBytes(32).toString('hex')

function checkKey(key: string): void {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('A database key is 64 hex characters.')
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

const TABLES = ['chats', 'messages', 'attachments'] as const

const counts = (db: Database.Database): number[] =>
  TABLES.map((t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n)

/**
 * Encrypts a plain chats.sqlite in place with `key`, once. A copy is kept while it works, and put
 * back if anything goes wrong; once the encrypted file opens with every row there, the copy is
 * overwritten with zeros and deleted, so no plain copy of your chats is left behind. Returns
 * whether there was anything to encrypt.
 */
export function encryptInPlace(path: string, key: string): boolean {
  checkKey(key)
  if (!isPlain(path)) return false
  // Everything in the file itself, and out of WAL mode: rekeying needs the old journal.
  const plain = new Database(path)
  plain.pragma('wal_checkpoint(TRUNCATE)')
  plain.pragma('journal_mode = DELETE')
  const before = counts(plain)
  plain.close()
  const copy = `${path}.encrypting`
  copyFileSync(path, copy)
  try {
    // Rewrites every page encrypted, over the plain one.
    const db = new Database(path)
    db.pragma("cipher = 'sqlcipher'")
    db.pragma('legacy = 4')
    db.pragma(`rekey = "x'${key}'"`)
    db.close()
    const check = new Database(path)
    applyKey(check, key)
    const ok = check.pragma('quick_check', { simple: true }) === 'ok' && counts(check).join() === before.join()
    check.close()
    if (!ok) throw new Error('The encrypted copy of your chats didn’t match the original.')
  } catch (error) {
    copyFileSync(copy, path)
    throw error
  } finally {
    eraseFile(copy)
  }
  return true
}

/** Overwrites a file with zeros before deleting it, so its bytes aren't left where it was. */
function eraseFile(path: string): void {
  if (!existsSync(path)) return
  writeFileSync(path, Buffer.alloc(statSync(path).size))
  rmSync(path)
}
