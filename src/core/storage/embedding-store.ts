import { existsSync, rmSync } from 'node:fs'
import Database from 'better-sqlite3-multiple-ciphers'
import { type VectorCache, vectorBytes, vectorFrom } from '../ai/embeddings'
import type { KnowledgeFileInfo } from '@shared/knowledge'
import type { KnowledgeAnswer, KnowledgeFile, KnowledgePassage, KnowledgeStore } from '../ai/knowledge/knowledge-index'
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
 *
 * Knowledge folders (14.9) keep their files and passages here too: what was read from each file,
 * when, and the passages it was cut into with their hashes, so a file that hasn't changed isn't read
 * again, and a passage's vector is found by its hash in any space. A vector no passage uses any more
 * (its file changed, went or its folder was removed) is deleted with it (14.10).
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
  `
  CREATE TABLE knowledge_files (
    folder TEXT NOT NULL,
    path TEXT NOT NULL,
    size INTEGER NOT NULL,
    modified INTEGER NOT NULL,
    problem TEXT,
    PRIMARY KEY (folder, path)
  ) WITHOUT ROWID;
  CREATE TABLE knowledge_passages (
    folder TEXT NOT NULL,
    path TEXT NOT NULL,
    number INTEGER NOT NULL,
    page INTEGER,
    section TEXT,
    text TEXT NOT NULL,
    hash TEXT NOT NULL,
    PRIMARY KEY (folder, path, number)
  ) WITHOUT ROWID;
  CREATE TABLE knowledge_answers (
    folder TEXT NOT NULL,
    space TEXT NOT NULL,
    answer TEXT NOT NULL,
    PRIMARY KEY (folder, space)
  ) WITHOUT ROWID;
  `,
  // 14.10: finding whether any passage still uses a vector's hash, before deleting it.
  `
  CREATE INDEX knowledge_passages_hash ON knowledge_passages (hash);
  `,
]

/** SQLite takes at most this many values in one statement's `IN (…)` by default, and some to spare. */
const IN_LIMIT = 500

export class EmbeddingStore implements VectorCache, KnowledgeStore {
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

  /** A knowledge folder's files as last read, by path. */
  knowledgeFiles(folder: string): KnowledgeFile[] {
    const rows = this.db
      .prepare('SELECT path, size, modified, problem FROM knowledge_files WHERE folder = ? ORDER BY path')
      .all(folder) as { path: string; size: number; modified: number; problem: string | null }[]
    return rows.map((r) => ({
      path: r.path,
      size: r.size,
      modified: r.modified,
      ...(r.problem && { problem: r.problem }),
    }))
  }

  /** Keeps a file as read now, with the passages it was cut into, in place of what it had. */
  putKnowledgeFile(folder: string, file: KnowledgeFile, passages: KnowledgePassage[]): void {
    this.db.transaction(() => {
      const before = this.hashesOf('folder = ? AND path = ?', folder, file.path)
      this.db.prepare('DELETE FROM knowledge_passages WHERE folder = ? AND path = ?').run(folder, file.path)
      this.db
        .prepare(
          'INSERT OR REPLACE INTO knowledge_files (folder, path, size, modified, problem) VALUES (?, ?, ?, ?, ?)',
        )
        .run(folder, file.path, file.size, file.modified, file.problem ?? null)
      const insert = this.db.prepare(
        'INSERT INTO knowledge_passages (folder, path, number, page, section, text, hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      for (const p of passages)
        insert.run(folder, file.path, p.number, p.page ?? null, p.section ?? null, p.text, p.hash)
      this.dropUnused(before)
    })()
  }

  /** Forgets files gone from a folder, and their passages. */
  removeKnowledgeFiles(folder: string, paths: string[]): void {
    const files = this.db.prepare('DELETE FROM knowledge_files WHERE folder = ? AND path = ?')
    const passages = this.db.prepare('DELETE FROM knowledge_passages WHERE folder = ? AND path = ?')
    this.db.transaction(() => {
      for (const path of paths) {
        const before = this.hashesOf('folder = ? AND path = ?', folder, path)
        files.run(folder, path)
        passages.run(folder, path)
        this.dropUnused(before)
      }
    })()
  }

  /** A folder's passages, by file and number. */
  knowledgePassages(folder: string): KnowledgePassage[] {
    const rows = this.db
      .prepare(
        'SELECT path, number, page, section, text, hash FROM knowledge_passages WHERE folder = ? ORDER BY path, number',
      )
      .all(folder) as {
      path: string
      number: number
      page: number | null
      section: string | null
      text: string
      hash: string
    }[]
    return rows.map((r) => ({
      path: r.path,
      number: r.number,
      ...(r.page !== null && { page: r.page }),
      ...(r.section !== null && { section: r.section }),
      text: r.text,
      hash: r.hash,
    }))
  }

  /** How many of a folder's passages have a vector in `space`. */
  knowledgeEmbedded(folder: string, space: string): number {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM knowledge_passages p JOIN vectors v ON v.space = ? AND v.hash = p.hash WHERE p.folder = ?',
      )
      .get(space, folder) as { n: number }
    return row.n
  }

  /** What you said about a provider embedding a folder: yes, keyword only, or not asked yet (null). */
  knowledgeAnswer(folder: string, space: string): KnowledgeAnswer | null {
    const row = this.db
      .prepare('SELECT answer FROM knowledge_answers WHERE folder = ? AND space = ?')
      .get(folder, space) as { answer: KnowledgeAnswer } | undefined
    return row?.answer ?? null
  }

  setKnowledgeAnswer(folder: string, space: string, answer: KnowledgeAnswer): void {
    this.db
      .prepare('INSERT OR REPLACE INTO knowledge_answers (folder, space, answer) VALUES (?, ?, ?)')
      .run(folder, space, answer)
  }

  forgetKnowledgeAnswer(folder: string, space: string): void {
    this.db.prepare('DELETE FROM knowledge_answers WHERE folder = ? AND space = ?').run(folder, space)
  }

  /** Every folder with files, passages or an answer kept. */
  knowledgeFolders(): string[] {
    const rows = this.db
      .prepare(
        `SELECT folder FROM knowledge_files UNION SELECT folder FROM knowledge_passages
         UNION SELECT folder FROM knowledge_answers ORDER BY folder`,
      )
      .all() as { folder: string }[]
    return rows.map((r) => r.folder)
  }

  /**
   * Forgets a folder: its files, passages, answers and the vectors no other folder's passages use,
   * then gives the space back to the Mac, as deleting rows alone leaves the file its size.
   */
  removeKnowledge(folder: string): void {
    let had = 0
    this.db.transaction(() => {
      const before = this.hashesOf('folder = ?', folder)
      for (const table of ['knowledge_files', 'knowledge_passages', 'knowledge_answers'])
        this.db.prepare(`DELETE FROM ${table} WHERE folder = ?`).run(folder)
      this.dropUnused(before)
      had = before.length
    })()
    if (had === 0) return
    try {
      // VACUUM writes the smaller copy into the write-ahead log: the checkpoint moves it into the file.
      this.db.exec('VACUUM')
      this.db.pragma('wal_checkpoint(TRUNCATE)')
    } catch {
      // The rows are gone either way; the file shrinks next time.
    }
  }

  /** The hashes of the passages `where` picks, each once. */
  private hashesOf(where: string, ...values: string[]): string[] {
    const rows = this.db.prepare(`SELECT DISTINCT hash FROM knowledge_passages WHERE ${where}`).all(...values) as {
      hash: string
    }[]
    return rows.map((r) => r.hash)
  }

  /** Deletes the vectors, in every space, of the hashes no passage uses now. Resolves to how many. */
  private dropUnused(hashes: string[]): number {
    if (hashes.length === 0) return 0
    const used = this.db.prepare('SELECT 1 FROM knowledge_passages WHERE hash = ? LIMIT 1')
    const unused = hashes.filter((hash) => !used.get(hash))
    const spaces = (this.db.prepare('SELECT DISTINCT space FROM vectors').all() as { space: string }[]).map(
      (r) => r.space,
    )
    let dropped = 0
    for (let at = 0; at < unused.length; at += IN_LIMIT) {
      const some = unused.slice(at, at + IN_LIMIT)
      const statement = this.db.prepare(
        `DELETE FROM vectors WHERE space = ? AND hash IN (${some.map(() => '?').join(',')})`,
      )
      for (const space of spaces) dropped += statement.run(space, ...some).changes
    }
    return dropped
  }

  /** A folder's files as last read, each with its passages, how many of them have a vector in `space`, and why it couldn't be read. */
  knowledgeContents(folder: string, space: string | null): KnowledgeFileInfo[] {
    const rows = this.db
      .prepare(
        `SELECT f.path, f.size, f.problem, COUNT(p.number) AS passages, COUNT(v.hash) AS embedded
         FROM knowledge_files f
         LEFT JOIN knowledge_passages p ON p.folder = f.folder AND p.path = f.path
         LEFT JOIN vectors v ON v.space = ? AND v.hash = p.hash
         WHERE f.folder = ? GROUP BY f.path ORDER BY f.path`,
      )
      .all(space ?? '', folder) as {
      path: string
      size: number
      problem: string | null
      passages: number
      embedded: number
    }[]
    return rows.map((r) => ({
      path: r.path,
      size: r.size,
      passages: r.passages,
      embedded: r.embedded,
      ...(r.problem && { problem: r.problem }),
    }))
  }

  /**
   * How much of the file a folder's index takes, in bytes: its passages' text and their vectors in
   * every space (a vector another folder shares counts for both).
   */
  knowledgeSize(folder: string): number {
    const text = this.db
      .prepare('SELECT COALESCE(SUM(LENGTH(CAST(text AS BLOB))), 0) AS n FROM knowledge_passages WHERE folder = ?')
      .get(folder) as { n: number }
    const vectors = this.db
      .prepare(
        `SELECT COALESCE(SUM(LENGTH(v.vector)), 0) AS n FROM vectors v
         WHERE v.hash IN (SELECT hash FROM knowledge_passages WHERE folder = ?)`,
      )
      .get(folder) as { n: number }
    return text.n + vectors.n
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
