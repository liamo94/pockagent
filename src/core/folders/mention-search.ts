import { readdir } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { walkFolder } from '@core/ai/context/folder'
import { shortPath } from '@shared/folders'
import { fuzzySort, startsWords } from '@shared/fuzzy'
import type { MentionItem } from '@shared/types'
import { folderPath, worktreeRepo } from './working-folder'

/**
 * The `@` menu's search (8.2). A plain word searches every file and folder in the chat's folder
 * fuzzily, following .gitignore, the way Claude Code's `@` and Cursor's ⌘P do: "chatserv" finds
 * `src/core/chats/chat-service.ts`. A path (`src/`, `~/`, `/`, `../`) steps through folders one
 * level at a time instead, like Tab in a shell. Without a folder, a word searches the folders you
 * used lately (working-folder.ts) and your home folder's top level. The composer's menu also
 * lists, below the files, other folders you've used as projects and your other chats; Link code and
 * Find file ask for files only.
 */

/** The most the menu lists. */
const MAX_ITEMS = 50
/** How long a folder's listing is reused, so each key doesn't walk the folder again. */
const LISTING_FOR_MS = 30_000

/** Typed as a path to step through, rather than a word to search for. */
const isPath = (query: string): boolean => /^(~|\.{1,2}(\/|$)|\/)/.test(query) || query.includes('/')

export interface MentionSearchDeps {
  home: string
  /** Folders used lately, newest first (`recentFolders`). */
  recent: () => Promise<string[]>
  /** Your chats, newest first, which a word can find to link (8.4). Done ones have `archivedAt`. */
  chats?: () => Promise<{ id: string; title: string; archivedAt?: number | null }[]>
  now?: () => number
}

/** How many chats the composer's menu lists, after the files and projects. */
const MAX_CHATS = 3
/** How many of the other folders you've used a word lists, after the files. */
const MAX_PROJECTS = 3
/** How many of them are listed before you type. */
const MAX_PROJECTS_BEFORE_TYPING = 5
/** How many files a word lists when projects or chats follow, so they're a short scroll away. */
const MAX_FILES_ABOVE_OTHERS = 20

/** For the composer's `@` menu: projects and chats too, never the chat you're in. */
export interface MentionMenuOptions {
  chatId: string | null
}

export function mentionSearch({ home, recent, chats, now = Date.now }: MentionSearchDeps) {
  const listings = new Map<string, { at: number; entries: Promise<{ path: string; dir: boolean }[]> }>()

  /** Every file and folder in `root` that .gitignore doesn't hide, by its path inside it. */
  const listing = (root: string): Promise<{ path: string; dir: boolean }[]> => {
    const kept = listings.get(root)
    if (kept && now() - kept.at < LISTING_FOR_MS) return kept.entries
    // Folders you've moved on from aren't kept: a big repo's listing is tens of thousands of paths.
    for (const [path, { at }] of listings) if (now() - at >= LISTING_FOR_MS) listings.delete(path)
    const entries = walkFolder(root).then(
      ({ entries }) => entries.filter((e) => !e.ignored).map(({ path, dir }) => ({ path, dir })),
      () => [],
    )
    listings.set(root, { at: now(), entries })
    return entries
  }

  /**
   * Chats to link (8.4): the latest few you haven't marked Done before you type, or any whose
   * titles match a word.
   */
  const chatsFor = async (query: string, except: string | null): Promise<MentionItem[]> => {
    if (!chats || query.length === 1) return []
    const others = (await chats()).filter((c) => c.id !== except)
    return (query ? fuzzySort(others, query, (c) => c.title) : others.filter((c) => !c.archivedAt))
      .slice(0, MAX_CHATS)
      .map((c) => ({ path: '', name: c.title, dir: false, where: 'Chat', chat: { id: c.id } }))
  }

  /**
   * Other folders you've used, to point the model at from this chat's folder: "like @pockagent".
   * Before you type, the latest few; from two letters, those whose name has a word starting with
   * what you typed, as letters picked out of every folder's name would find ones nobody meant.
   */
  const projectsFor = async (query: string, from: string | null): Promise<MentionItem[]> => {
    if (!from || query.length === 1) return []
    // A chat in a worktree has its repo among the recent folders, and that's not another project.
    const [used, repo] = await Promise.all([recent(), worktreeRepo(from)])
    const others = used.filter((path) => path !== from && path !== repo && !path.startsWith(`${from}/`))
    const shown = query
      ? others.filter((path) => startsWords(query, basename(path))).slice(0, MAX_PROJECTS)
      : others.slice(0, MAX_PROJECTS_BEFORE_TYPING)
    return shown.map((path) => {
      const short = shortPath(path, home)
      return { path: short, name: basename(path), dir: true, where: dirname(short), project: true }
    })
  }

  /**
   * What the `@` menu lists for `query` (what's typed after `@`), from the chat's folder `from`:
   * files, then, for the composer's `menu`, projects and chats. A typed path lists only paths.
   */
  return async function search(query: string, from: string | null, menu?: MentionMenuOptions): Promise<MentionItem[]> {
    if (isPath(query)) return stepThrough(query, from, home)
    if (!menu) return files(query, from)
    const [found, projects, chatsFound] = await Promise.all([
      files(query, from),
      projectsFor(query, from),
      chatsFor(query, menu.chatId),
    ])
    const others = [...projects, ...chatsFound]
    // Before you type the folder's top level is short; a word can match a lot of files.
    const shown = query && others.length > 0 ? found.slice(0, MAX_FILES_ABOVE_OTHERS) : found
    return [...shown, ...others]
  }

  async function files(query: string, from: string | null): Promise<MentionItem[]> {
    if (from) {
      const entries = await listing(from)
      const shown = query
        ? fuzzySort(entries, query, (e) => `${basename(e.path)}\n${e.path}`)
        : // Before you type, the folder's top level, folders first.
          entries.filter((e) => !e.path.includes('/')).sort((a, b) => Number(b.dir) - Number(a.dir))
      return shown.slice(0, MAX_ITEMS).map(({ path, dir }) => ({
        path,
        name: basename(path),
        dir,
        where: dirname(path) === '.' ? basename(from) : dirname(path),
      }))
    }
    const folders = (await recent()).map((path) => ({ path: shortPath(path, home), dir: true, full: path }))
    const top = (await entriesIn(home, false)).map((e) => ({ path: `~/${e.name}`, dir: e.dir, full: '' }))
    const seen = new Set(folders.map((f) => f.path))
    const all = [...folders, ...top.filter((e) => !seen.has(e.path))]
    return fuzzySort(all, query, (e) => `${basename(e.path)}\n${e.path}`)
      .slice(0, MAX_ITEMS)
      .map(({ path, dir }) => ({ path, name: basename(path), dir, where: dirname(path) }))
  }
}

/** A path typed so far (`src/co`), completed from what's in its folder (`src/`). */
async function stepThrough(query: string, from: string | null, home: string): Promise<MentionItem[]> {
  const typedDir = query === '~' ? '~/' : query.slice(0, query.lastIndexOf('/') + 1)
  const rest = query === '~' ? '' : query.slice(typedDir.length)
  const dir = folderPath(typedDir || '.', from, home)
  const entries = await entriesIn(dir, rest.startsWith('.'))
  // As Tab does in a shell: what starts with what you typed, or failing that, a fuzzy match.
  const starting = entries.filter((e) => e.name.toLowerCase().startsWith(rest.toLowerCase()))
  return (
    (starting.length > 0 ? starting : fuzzySort(entries, rest, (e) => e.name))
      .slice(0, MAX_ITEMS)
      // Where it is, as you typed it: `src`, `~`, or the folder's name for its top level.
      .map(({ name, dir: isDir }) => ({
        path: typedDir + name,
        name,
        dir: isDir,
        where: typedDir.replace(/(.)\/$/, '$1') || basename(dir),
      }))
  )
}

/** What's in a folder, folders first, then by name. Hidden ones only when you've typed a dot. */
async function entriesIn(dir: string, hidden: boolean): Promise<{ name: string; dir: boolean }[]> {
  const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return items
    .filter((d) => (hidden || !d.name.startsWith('.')) && d.name !== '.git' && d.name !== '.DS_Store')
    .map((d) => ({ name: d.name, dir: d.isDirectory() }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
}
