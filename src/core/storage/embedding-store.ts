import { existsSync, rmSync } from 'node:fs'
import Database from 'better-sqlite3-multiple-ciphers'
import { type VectorCache, vectorBytes, vectorFrom } from '../ai/embeddings'
import { applyKey, checkKey, isNotADatabase, openError } from './encryption'
import { WAL_SIZE_LIMIT } from './sqlite-chat-store'

/**
 * embeddings.sqlite (14.8): the vectors embedding models made, beside chats.sqlite and encrypted
 * with the same key, as a vector says something about its text. A file of its own, so chats.sqlite
 * and its daily backups (11.7) don't carry tens of megabytes that can be made again from the files
 * they came from; Export everything leaves it out for the same reason (DECISIONS, 14.8).
 *
 * Vectors are kept by their space (the model and size, `vectorSpace`) and a hash of their text, so
 * a text is embedded once whatever asks for it. Each is its 32-bit numbers as a BLOB: 2 KB for 512.
 */

/** Each entry runs once, in order; `PRAGMA user_version` records how many have run. */
const MIGRATIONS = [
  `
  CREATE TABLE vectors (
    space TEXT NOT NULL,
    hash TEXT NOT NULL,
    vector BLOB NOT NULL,
    PRIMARY KEY (space, hash)
  ) WITHOUT ROWID;
  `,
]

/** SQLite takes at most this many values in one statement's `IN (…)` by default, and some to spare. */
const IN_LIMIT = 500

export class EmbeddingStore implements VectorCache {
  private db: Database.Database

  /**
   * `path` is a file, or ':memory:' for tests. `key`: the file is encrypted with it. A file the key
   * doesn't open (chats started fresh, or a backup restored with its own key, since it was made) is
   * deleted and started again: nothing in it is lost that can't be made again.
   */
  constructor(path: string, key?: string) {
    if (key && path !== ':memory:' && existsSync(path)) {
      const error = openError(path, key)
      if (error && isNotADatabase(error)) {
        for (const end of ['', '-wal', '-shm']) rmSync(`${path}${end}`, { force: true })
      }
    }
    this.db = new Database(path)
    try {
      if (key) applyKey(this.db, key)
      this.db.pragma('journal_mode = WAL')
      this.db.pragma(`journal_size_limit = ${WAL_SIZE_LIMIT}`)
      this.migrate()
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private migrate(): void {
    const version = this.db.pragma('user_version', { simple: true }) as number
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.db.transaction(() => {
        this.db.exec(MIGRATIONS[i]!)
        this.db.pragma(`user_version = ${i + 1}`)
      })()
    }
  }

  get(space: string, hashes: string[]): Map<string, Float32Array> {
    const found = new Map<string, Float32Array>()
    for (let at = 0; at < hashes.length; at += IN_LIMIT) {
      const some = hashes.slice(at, at + IN_LIMIT)
      const rows = this.db
        .prepare(`SELECT hash, vector FROM vectors WHERE space = ? AND hash IN (${some.map(() => '?').join(',')})`)
        .all(space, ...some) as { hash: string; vector: Buffer }[]
      for (const row of rows) found.set(row.hash, vectorFrom(row.vector))
    }
    return found
  }

  put(space: string, vectors: { hash: string; vector: Float32Array }[]): void {
    const insert = this.db.prepare('INSERT OR REPLACE INTO vectors (space, hash, vector) VALUES (?, ?, ?)')
    this.db.transaction(() => {
      for (const { hash, vector } of vectors) insert.run(space, hash, vectorBytes(vector))
    })()
  }

  /** How many vectors each space has. */
  counts(): { space: string; vectors: number }[] {
    return this.db.prepare('SELECT space, COUNT(*) AS vectors FROM vectors GROUP BY space ORDER BY space').all() as {
      space: string
      vectors: number
    }[]
  }

  /** How big the file is, in bytes. */
  size(): number {
    const pages = this.db.pragma('page_count', { simple: true }) as number
    return pages * (this.db.pragma('page_size', { simple: true }) as number)
  }

  /** Encrypts it with a new key, as chats.sqlite is for New recovery code (7.20). */
  rekey(key: string): void {
    checkKey(key)
    this.db.pragma('wal_checkpoint(TRUNCATE)')
    this.db.pragma(`rekey = "x'${key}'"`)
    this.db.pragma('wal_checkpoint(TRUNCATE)')
  }

  close(): void {
    this.db.close()
  }
}
