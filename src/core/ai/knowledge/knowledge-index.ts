import { stat } from 'node:fs/promises'
import { documentType, type DocumentFormat } from '@shared/documents'
import { folderFileKind, isLockfile, mayHoldSecrets } from '@shared/folders'
import type { KnowledgeFileInfo, KnowledgeStatus } from '@shared/knowledge'
import { pastLimitMessage, type Spending } from '@shared/spending'
import { estimateTextTokens } from '@shared/token-estimate'
import type { ProviderId } from '@shared/types'
import { passagesOf, type Passage, SearchIndex } from '../context/retrieval'
import { folderFileStamp, readFolderFile, walkFolder } from '../context/folder'
import { embedTexts, type EmbeddingChoice, textHash, type VectorCache, vectorSpace } from '../embeddings'
import type { LogUsage } from '../usage-meter'
import { fuse, rankByMeaning } from './hybrid-search'

/**
 * A project's knowledge folder (14.9): its notes, PDFs and documents read, cut into 9.18's passages
 * and kept in embeddings.sqlite, then embedded, so `search_knowledge` (tools/knowledge.ts) can find
 * passages by meaning and by keyword together (hybrid-search.ts). Reading is free and stays on the
 * Mac; embedding with a provider sends the passages and costs money, so it's asked about first,
 * counts towards spending limits, and pauses past one (DECISIONS, Knowledge folders). See
 * docs/concepts/retrieval.md.
 */

/** How many files of a folder are indexed, at most: past it, the first ones (nearest the top). */
export const MAX_FILES = 5000
/**
 * How many passages, at most: about 8 million tokens of text, and 40 MB of vectors to search at 512
 * numbers each, which plain JavaScript compares in a few milliseconds.
 */
export const MAX_PASSAGES = 20_000
/** The biggest file read: a PDF or document. A text file this big is likely data, not notes. */
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_TEXT_BYTES = 2 * 1024 * 1024
/** How many passages go to the embedding model at a time, with the spending limit checked between. */
const BATCH = 96
/** A search's two rankings each give this many before they're merged. */
const RANKED = 50
/**
 * Why indexing ended when you pressed Stop. It stays stopped, past a relaunch too, until Index again:
 * changes to the folder, a new embedding model or the next launch don't start it (end-of-phase
 * review of Phase 14), so Stop is a way to stop spending.
 */
export const STOPPED = 'Stopped. Index again to carry on.'
/** How often a folder paused at a spending limit checks whether the limit allows it now. */
export const LIMIT_RECHECK_MS = 10 * 60_000
/** How long a folder's passages and vectors stay in memory after its last search. */
const KEEP_MS = 10 * 60_000

export interface KnowledgeFile {
  /** Inside the folder, with `/`. */
  path: string
  size: number
  /** When it last changed, in milliseconds. */
  modified: number
  /** Why it couldn't be read, for one that couldn't. */
  problem?: string
}

/** A passage of a file in the folder, with the hash of what's embedded (`embedText`). */
export interface KnowledgePassage extends Passage {
  path: string
  hash: string
}

/** What you said about a provider embedding a folder's passages: go ahead, or keyword only. */
export type KnowledgeAnswer = 'yes' | 'no'

/** Where a folder's files, passages and vectors are kept (EmbeddingStore). */
export interface KnowledgeStore extends VectorCache {
  knowledgeFiles(folder: string): KnowledgeFile[]
  putKnowledgeFile(folder: string, file: KnowledgeFile, passages: KnowledgePassage[]): void
  removeKnowledgeFiles(folder: string, paths: string[]): void
  knowledgePassages(folder: string): KnowledgePassage[]
  knowledgeEmbedded(folder: string, space: string): number
  knowledgeAnswer(folder: string, space: string): KnowledgeAnswer | null
  setKnowledgeAnswer(folder: string, space: string, answer: KnowledgeAnswer): void
  forgetKnowledgeAnswer(folder: string, space: string): void
  /** Every folder it keeps anything of. */
  knowledgeFolders(): string[]
  removeKnowledge(folder: string): void
  knowledgeContents(folder: string, space: string | null): KnowledgeFileInfo[]
  knowledgeSize(folder: string): number
}

/** The embedding model to use now, or why there's none (no key, local only, a pick that's gone). */
export type Embedder = { choice: EmbeddingChoice; provider?: string } | { choice: null; why: string }

export interface KnowledgeDeps {
  /** A getter: main opens embeddings.sqlite the first time, and again after a new key. */
  store: () => KnowledgeStore
  /** Whether embeddings.sqlite is there yet, so tidying up doesn't make one. Always, if left out. */
  hasStore?: () => boolean
  readPdf: (name: string, data: Uint8Array) => Promise<{ text: string }>
  readDocument: (name: string, format: DocumentFormat, data: Uint8Array) => Promise<{ text: string }>
  embedder: () => Promise<Embedder>
  /** Your spending limits (14.4): past one, a provider's embedding pauses. */
  stops: (providerId: ProviderId) => Promise<Spending | null>
  log: LogUsage
  /** A folder's status changed: what Settings shows. */
  onStatus: (status: KnowledgeStatus) => void
  /** The folders you pressed Stop on, kept across launches (state.json). In memory if left out. */
  stopped?: { has(folder: string): boolean; set(folder: string, stopped: boolean): void }
  now?: () => number
}

/** What's embedded of a passage: its file's path and heading in front, so they count for meaning too. */
export const embedText = (p: Pick<KnowledgePassage, 'path' | 'section' | 'text'>): string =>
  `${p.path}${p.section ? ` · ${p.section}` : ''}\n\n${p.text}`

/**
 * Whether a file in the folder is read: PDFs, documents and text, never one that may hold a key, and
 * nothing hidden (a name starting with a dot, or inside such a folder). Hidden folders hold an app's
 * settings, not your notes: `.obsidian`'s, which change as you work, or `.ssh`, `.aws` and
 * `.config`'s logins, whose files have names that don't say they hold a key (Review).
 */
export function isKnowledgeFile(path: string): boolean {
  if (path.split('/').some((part) => part.startsWith('.'))) return false
  if (mayHoldSecrets(path) || isLockfile(path)) return false
  if (documentType(path)) return true
  const kind = folderFileKind(path)
  return kind === 'pdf' || kind === 'text'
}

/** One search's passages, best first, and how they were found. */
export interface KnowledgeFound {
  passages: KnowledgePassage[]
  /** Searched by keyword only: why, a sentence (no model, not embedded yet, the model couldn't be reached). */
  keywordOnly?: string
}

interface Running {
  controller: AbortController
  status: KnowledgeStatus
  /** Stopped to start again: the model changed, or local-only mode came on. */
  again?: true
  /** Started reading (not still waiting its turn). */
  started?: true
  /** Asked to index while it was: files may have changed since they were read, so it reads again after. */
  more?: true
}

/** A folder's passages and vectors, loaded for searching. */
interface Loaded {
  passages: KnowledgePassage[]
  keywords: SearchIndex<KnowledgePassage>
  /** By hash, in the space they were loaded for. */
  vectors: Map<string, Float32Array>
  space: string | null
  timer: ReturnType<typeof setTimeout> | null
}

export class KnowledgeIndex {
  /** Indexing now, or waiting its turn: one folder at a time, as a model on the Mac does one thing. */
  private running = new Map<string, Running>()
  private queue: Promise<void> = Promise.resolve()
  /** How each folder's last indexing ended, while the app runs. */
  private ended = new Map<string, KnowledgeStatus>()
  private loaded = new Map<string, Loaded>()
  /** Folders paused at a spending limit, by the provider whose limit it was. */
  private pausedFor = new Map<string, ProviderId>()
  /** Checks those now and then: a new day or month lets them carry on. */
  private recheck: ReturnType<typeof setInterval> | null = null
  private readonly stoppedHere = new Set<string>()

  constructor(private readonly deps: KnowledgeDeps) {}

  private isStopped(folder: string): boolean {
    return this.deps.stopped ? this.deps.stopped.has(folder) : this.stoppedHere.has(folder)
  }

  private setStopped(folder: string, stopped: boolean): void {
    if (this.deps.stopped) this.deps.stopped.set(folder, stopped)
    else if (stopped) this.stoppedHere.add(folder)
    else this.stoppedHere.delete(folder)
  }

  private get now(): number {
    return (this.deps.now ?? Date.now)()
  }

  /** What a folder has, and what's happening to it. */
  async status(folder: string): Promise<KnowledgeStatus> {
    const running = this.running.get(folder)
    if (running) return running.status
    const ended = this.ended.get(folder)
    const counted = await this.counts(folder)
    if (!ended && this.isStopped(folder)) return { ...counted, state: 'paused', why: STOPPED }
    if (!ended) return { state: 'ready', ...counted }
    // Paused or failed, why it stopped says more than why there's no model now.
    const kept = ended.state === 'paused' || ended.state === 'failed'
    return { ...ended, ...counted, ...(kept && ended.why && { why: ended.why }) }
  }

  /** Files, passages and how many have vectors from the model in use. */
  private async counts(folder: string): Promise<Omit<KnowledgeStatus, 'state'>> {
    const store = this.deps.store()
    const files = store.knowledgeFiles(folder)
    const passages = store.knowledgePassages(folder).length
    const embedder = await this.deps.embedder()
    return {
      folder,
      files: files.filter((f) => !f.problem).length,
      unread: files.filter((f) => f.problem).length,
      passages,
      embedded: embedder.choice ? store.knowledgeEmbedded(folder, vectorSpace(embedder.choice)) : 0,
      size: store.knowledgeSize(folder),
      ...(embedder.choice && {
        model: embedder.choice.name,
        local: embedder.choice.local,
        ...(embedder.provider && { provider: embedder.provider }),
      }),
      ...(!embedder.choice && { why: embedder.why }),
    }
  }

  /**
   * Reads what changed in the folder, then embeds what has no vector. Waits for any folder before
   * it. Already indexing, it carries on, or with `again` stops and starts afresh. A folder you
   * stopped stays stopped: only Index again (`indexAgain`) or answering the cost question goes on.
   */
  index(folder: string, again = false): Promise<void> {
    if (this.isStopped(folder)) {
      if (!this.ended.has(folder)) void this.showStopped(folder)
      return this.queue
    }
    const running = this.running.get(folder)
    if (running) {
      if (again) {
        running.again = true
        running.controller.abort()
      } else if (running.started) running.more = true
      return this.queue
    }
    const controller = new AbortController()
    const status: KnowledgeStatus = { folder, state: 'reading', files: 0, passages: 0, unread: 0, embedded: 0 }
    this.running.set(folder, { controller, status })
    this.deps.onStatus(status)
    this.queue = this.queue.then(() => this.run(folder, controller.signal)).catch(() => {})
    return this.queue
  }

  /**
   * Files in the folder changed (14.10, the watcher in project-knowledge.ts): reads what changed and
   * embeds it, as Index again does, unless you stopped it. Then it waits for Index again.
   */
  changed(folder: string): void {
    if (this.isStopped(folder)) return
    void this.index(folder)
  }

  /**
   * Your spending limits may allow more now (raised, kept going past, or a new day or month): a
   * folder paused at one carries on if its provider can go. Also checked every LIMIT_RECHECK_MS.
   */
  async limitsChanged(): Promise<void> {
    for (const [folder, providerId] of [...this.pausedFor]) {
      if (this.running.has(folder) || this.isStopped(folder)) continue
      if (await this.deps.stops(providerId)) continue
      this.pausedFor.delete(folder)
      void this.index(folder)
    }
    this.watchPaused()
  }

  /** Stops checking paused folders, as the app quits. */
  close(): void {
    if (this.recheck) clearInterval(this.recheck)
    this.recheck = null
  }

  /** Checks paused folders now and then while there are any. */
  private watchPaused(): void {
    if (this.pausedFor.size === 0) return this.close()
    if (this.recheck) return
    this.recheck = setInterval(() => void this.limitsChanged().catch(() => {}), LIMIT_RECHECK_MS)
    this.recheck.unref?.()
  }

  /** Says a folder is stopped, with what it has: at launch, a folder you stopped before. */
  private async showStopped(folder: string): Promise<void> {
    const status: KnowledgeStatus = { ...(await this.counts(folder)), state: 'paused', why: STOPPED }
    this.ended.set(folder, status)
    this.deps.onStatus(status)
  }

  /** What's indexed of a folder, file by file, for Settings (14.10). */
  async contents(folder: string): Promise<KnowledgeFileInfo[]> {
    const embedder = await this.deps.embedder()
    return this.deps.store().knowledgeContents(folder, embedder.choice ? vectorSpace(embedder.choice) : null)
  }

  /**
   * Index again, from Settings: as `index`, and a provider you said keyword only to asks again, so
   * that answer isn't for good (Review: nothing else could change it but another model).
   */
  async indexAgain(folder: string): Promise<void> {
    this.setStopped(folder, false)
    const embedder = await this.deps.embedder()
    if (embedder.choice) {
      const space = vectorSpace(embedder.choice)
      const store = this.deps.store()
      if (store.knowledgeAnswer(folder, space) === 'no') store.forgetKnowledgeAnswer(folder, space)
    }
    return this.index(folder)
  }

  /** Your answer to the cost question: embed with the provider, or search by keyword only. */
  async answer(folder: string, yes: boolean): Promise<void> {
    const embedder = await this.deps.embedder()
    if (!embedder.choice) return
    this.deps.store().setKnowledgeAnswer(folder, vectorSpace(embedder.choice), yes ? 'yes' : 'no')
    this.setStopped(folder, false)
    await this.index(folder)
  }

  /**
   * Stops indexing a folder, for good until Index again; what's read and embedded so far stays, and
   * searches use it.
   */
  stop(folder: string): void {
    this.setStopped(folder, true)
    this.pausedFor.delete(folder)
    this.watchPaused()
    const running = this.running.get(folder)
    if (!running) return void this.showStopped(folder)
    // Nor starting again when it ends (a new model): that would find it stopped and say nothing.
    delete running.again
    delete running.more
    running.controller.abort()
  }

  /** Forgets a folder: stops it, and removes its files and passages. */
  async remove(folder: string): Promise<void> {
    const running = this.running.get(folder)
    // Not to start again when it ends (a new model, or files changed while it read): it's going.
    delete running?.again
    delete running?.more
    running?.controller.abort()
    await this.queue
    this.setStopped(folder, false)
    this.pausedFor.delete(folder)
    this.watchPaused()
    this.ended.delete(folder)
    this.unload(folder)
    this.deps.store().removeKnowledge(folder)
  }

  /**
   * Forgets every folder kept that no project uses now (`inUse`), as the app starts: a backup
   * restored or projects imported in their place, or a remove the app quit before finishing, would
   * otherwise leave a folder's passages in embeddings.sqlite for good (Review).
   */
  async prune(inUse: () => Set<string>): Promise<void> {
    if (this.deps.hasStore && !this.deps.hasStore()) return
    for (const folder of this.deps.store().knowledgeFolders()) {
      if (!inUse().has(folder) && !this.running.has(folder)) await this.remove(folder)
    }
  }

  private async run(folder: string, signal: AbortSignal): Promise<void> {
    const running = this.running.get(folder)!
    running.started = true
    this.pausedFor.delete(folder)
    const set = (next: Partial<KnowledgeStatus>): void => {
      running.status = { ...running.status, ...next }
      this.deps.onStatus(running.status)
    }
    let ended: KnowledgeStatus
    try {
      const read = await this.read(folder, signal, set)
      ended = 'failed' in read ? read.failed : await this.embed(folder, signal, set, read.capped)
    } catch (error) {
      ended = {
        ...running.status,
        ...(await this.counts(folder).catch(() => ({}))),
        state: 'paused',
        why: signal.aborted ? STOPPED : (error as Error).message,
      }
      delete ended.done
      delete ended.total
    }
    this.running.delete(folder)
    this.ended.set(folder, ended)
    this.unload(folder)
    this.watchPaused()
    if (running.again || (running.more && !signal.aborted)) void this.index(folder)
    else this.deps.onStatus(ended)
  }

  /**
   * Reads the files that are new or changed since last time, by size and time, and forgets those
   * gone. Resolves to whether only some were indexed, or why the folder couldn't be read at all.
   */
  private async read(
    folder: string,
    signal: AbortSignal,
    set: (next: Partial<KnowledgeStatus>) => void,
  ): Promise<{ capped: boolean } | { failed: KnowledgeStatus }> {
    const failed = (why: string) => ({
      failed: { folder, state: 'failed', files: 0, passages: 0, unread: 0, embedded: 0, why } as KnowledgeStatus,
    })
    try {
      if (!(await stat(folder)).isDirectory()) return failed('That isn’t a folder.')
    } catch {
      return failed('The folder isn’t there: was it moved or renamed, or is its drive not plugged in?')
    }
    const store = this.deps.store()
    const { entries, truncated } = await walkFolder(folder)
    const found = entries.filter((e) => !e.dir && !e.link && !e.ignored && isKnowledgeFile(e.path))
    let capped = truncated || found.length > MAX_FILES
    const wanted = found.slice(0, MAX_FILES)
    const known = new Map(store.knowledgeFiles(folder).map((f) => [f.path, f]))
    const keep = new Set(wanted.map((e) => e.path))
    store.removeKnowledgeFiles(
      folder,
      [...known.keys()].filter((path) => !keep.has(path)),
    )
    // Passages each file has now, to keep the folder under MAX_PASSAGES as files are read again.
    const has = new Map<string, number>()
    for (const p of store.knowledgePassages(folder)) has.set(p.path, (has.get(p.path) ?? 0) + 1)
    let total = [...has.values()].reduce((a, b) => a + b, 0)
    let shown = 0
    for (const [i, entry] of wanted.entries()) {
      if (signal.aborted) throw new Error(STOPPED)
      if (this.now - shown >= 100) {
        set({ done: i, total: wanted.length })
        shown = this.now
      }
      const stamp = await folderFileStamp(folder, entry.path)
      if (!stamp) continue
      const before = known.get(entry.path)
      if (before && before.size === stamp.size && before.modified === stamp.at) continue
      const room = MAX_PASSAGES - total + (has.get(entry.path) ?? 0)
      const file: KnowledgeFile = { path: entry.path, size: stamp.size, modified: stamp.at }
      if (room <= 0) {
        capped = true
        continue
      }
      let kept: KnowledgePassage[] = []
      try {
        const cut = passagesOf(await this.textOf(folder, entry.path))
        if (cut.length === 0) throw new Error(`${entry.path} has no text in it.`)
        if (cut.length > room) capped = true
        kept = cut
          .slice(0, room)
          .map((p) => ({ ...p, path: entry.path, hash: textHash(embedText({ ...p, path: entry.path })) }))
        store.putKnowledgeFile(folder, file, kept)
      } catch (error) {
        store.putKnowledgeFile(folder, { ...file, problem: (error as Error).message }, [])
      }
      total += kept.length - (has.get(entry.path) ?? 0)
      has.set(entry.path, kept.length)
    }
    return { capped }
  }

  /** A file's text, as attaching it would read it. Throws a sentence for one that can't be read. */
  private async textOf(folder: string, path: string): Promise<string> {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const type = documentType(name)
    const kind = folderFileKind(name)
    const { data } = await readFolderFile(folder, path, type || kind === 'pdf' ? MAX_FILE_BYTES : MAX_TEXT_BYTES)
    if (kind === 'pdf') return (await this.deps.readPdf(name, data)).text
    if (type) return (await this.deps.readDocument(name, type.format, data)).text
    // A NUL in the first few kilobytes: a binary file with a name that doesn't say so.
    if (data.subarray(0, 8000).includes(0)) throw new Error(`${path} isn’t text.`)
    return new TextDecoder().decode(data)
  }

  /**
   * Embeds the passages that have no vector from the model in use, if there's a model and it may:
   * one on this Mac always; a provider once you've said yes to what it costs. Checks your spending
   * limit before each batch. Resolves to how it ended.
   */
  private async embed(
    folder: string,
    signal: AbortSignal,
    set: (next: Partial<KnowledgeStatus>) => void,
    capped: boolean,
  ): Promise<KnowledgeStatus> {
    const store = this.deps.store()
    const read: KnowledgeStatus = { ...(await this.counts(folder)), state: 'ready', ...(capped && { capped }) }
    const embedder = await this.deps.embedder()
    if (!embedder.choice) return read
    const { choice } = embedder
    const space = vectorSpace(choice)
    const all = store.knowledgePassages(folder)
    const have = store.get(space, [...new Set(all.map((p) => p.hash))])
    const missing = [...new Map(all.filter((p) => !have.has(p.hash)).map((p) => [p.hash, p])).values()]
    if (missing.length === 0) return read
    if (!choice.local) {
      const answer = store.knowledgeAnswer(folder, space)
      if (answer === 'no') return { ...read, why: 'You chose keyword only: Index again asks again.' }
      if (answer !== 'yes') {
        const tokens = missing.reduce((sum, p) => sum + estimateTextTokens(embedText(p)), 0)
        return { ...read, state: 'asking', tokens, cost: (tokens / 1_000_000) * (choice.price?.input ?? 0) }
      }
    }
    set({ ...read, state: 'embedding', done: 0, total: missing.length })
    for (let at = 0; at < missing.length; at += BATCH) {
      if (signal.aborted) throw new Error(STOPPED)
      if (!choice.local) {
        const past = await this.deps.stops(choice.ref.providerId)
        if (past) {
          this.pausedFor.set(folder, choice.ref.providerId)
          return { ...read, ...(await this.counts(folder)), state: 'paused', why: pastLimitMessage(past, true) }
        }
      }
      const batch = missing.slice(at, at + BATCH)
      await embedTexts(
        { choice, texts: batch.map(embedText), purpose: 'passage', cache: store, signal },
        this.deps.log,
        this.deps.now,
      )
      set({
        done: Math.min(at + BATCH, missing.length),
        embedded: read.embedded + Math.min(at + BATCH, missing.length),
      })
    }
    return { ...read, ...(await this.counts(folder)) }
  }

  /**
   * The passages that best match `query`, by meaning and by keyword, merged (hybrid-search.ts).
   * The query's own embedding is a few tokens: counted, never stopped by a limit (DECISIONS).
   * By keyword only, saying why, when there's no model, nothing's embedded with it, or it fails.
   */
  async search(folder: string, query: string, top: number, chatId?: string): Promise<KnowledgeFound> {
    const loaded = this.load(folder)
    const keywords = loaded.keywords.search(query, RANKED).map((s) => s.passage)
    const embedder = await this.deps.embedder()
    const only = (keywordOnly: string): KnowledgeFound => ({ passages: keywords.slice(0, top), keywordOnly })
    if (!embedder.choice) return only(embedder.why)
    const space = vectorSpace(embedder.choice)
    if (loaded.space !== space) {
      loaded.vectors = this.deps.store().get(space, [...new Set(loaded.passages.map((p) => p.hash))])
      loaded.space = space
    }
    if (loaded.vectors.size === 0) return only(`Nothing is embedded with ${embedder.choice.name} yet.`)
    let asked: Float32Array
    try {
      ;[asked] = (await embedTexts(
        {
          choice: embedder.choice,
          texts: [query],
          purpose: 'query',
          cache: this.deps.store(),
          ...(chatId && { chatId }),
        },
        this.deps.log,
        this.deps.now,
      )) as [Float32Array]
    } catch (error) {
      return only((error as Error).message)
    }
    const meaning = rankByMeaning(asked, loaded.passages, loaded.vectors, RANKED)
    return { passages: fuse([meaning, keywords], (p) => `${p.path}#${p.number}`).slice(0, top) }
  }

  /** A file's passages in order, `from` to `to` (from 1). */
  passagesOf(folder: string, path: string): KnowledgePassage[] {
    return this.load(folder).passages.filter((p) => p.path === path)
  }

  /** The folder's files that have passages, by path. */
  files(folder: string): string[] {
    return [...new Set(this.load(folder).passages.map((p) => p.path))]
  }

  /** A folder's passages and keyword index, loaded once and kept a while after its last search. */
  private load(folder: string): Loaded {
    let loaded = this.loaded.get(folder)
    if (!loaded) {
      const passages = this.deps.store().knowledgePassages(folder)
      loaded = {
        passages,
        keywords: new SearchIndex(passages, embedText),
        vectors: new Map(),
        space: null,
        timer: null,
      }
      this.loaded.set(folder, loaded)
    }
    if (loaded.timer) clearTimeout(loaded.timer)
    loaded.timer = setTimeout(() => this.unload(folder), KEEP_MS)
    loaded.timer.unref?.()
    return loaded
  }

  private unload(folder: string): void {
    const loaded = this.loaded.get(folder)
    if (loaded?.timer) clearTimeout(loaded.timer)
    this.loaded.delete(folder)
  }
}
