import { open, readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Chat } from '@shared/types'

/**
 * A chat's working folder (8.1): the folder it's linked to, where `@` paths, Link code and `!`
 * commands start, the way a terminal's current directory is where relative paths start. Linking
 * one sends the model nothing; it only says where those start.
 */

/**
 * The full path of a folder you typed: `~` is your home folder, `/` starts at the top, and anything
 * else starts at the chat's folder (`from`), or your home folder without one, as `cd` does.
 */
export function folderPath(typed: string, from: string | null, home: string): string {
  const path = typed.trim()
  if (path === '~') return home
  if (path.startsWith('~/')) return resolve(home, path.slice(2))
  return resolve(isAbsolute(path) ? path : join(from ?? home, path))
}

/** The full path of the folder `typed` names, or null if there's no folder there. */
export async function findFolder(typed: string, from: string | null, home: string): Promise<string | null> {
  const path = folderPath(typed, from, home)
  return (await isFolder(path)) ? path : null
}

/** Folders Finder shows as one file (an app, a library), which aren't for going into or linking. */
const PACKAGE = /\.(app|bundle|framework|plugin|kext|photoslibrary|musiclibrary|fcpbundle|logicx|rtfd)$/i

/** A folder macOS treats as one thing, which opening runs (an app) or hands to its own app. */
export const isPackage = (path: string): boolean => PACKAGE.test(path.replace(/\/+$/, ''))

/**
 * The folders inside `path`, by name in the order Finder sorts them, for browsing to one in Link
 * folder… (Liam's list). Links to folders count; files and packages (PACKAGE) don't. Null when
 * `path` isn't a folder.
 */
export async function listFolders(path: string): Promise<string[] | null> {
  const items = await readdir(path, { withFileTypes: true }).catch(() => null)
  if (!items) return null
  const found = await Promise.all(
    items.map(async (item) =>
      !PACKAGE.test(item.name) &&
      (item.isDirectory() || (item.isSymbolicLink() && (await isFolder(join(path, item.name)))))
        ? item.name
        : null,
    ),
  )
  return found
    .filter((name): name is string => name !== null)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

const isFolder = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  )

/** Folders that come and go, like temporary ones, which aren't worth listing. */
const passing = (path: string): boolean => /^\/(private\/)?(tmp|var\/folders)\//.test(path)
/** How much of a session file to read for its `cwd`, which is in its first lines. */
const HEAD_BYTES = 64 * 1024
/** How many Codex session files to read, newest first. There's one per session, so thousands. */
const MAX_CODEX_SESSIONS = 300
/** The most recent folders listed. */
const MAX_RECENT = 200

interface Used {
  path: string
  at: number
}

/**
 * Folders to link, most recently used first: those your chats are linked to, and those Claude Code
 * and Codex have worked in (each session file records its `cwd`), so linking the repo you're in
 * takes a few keys. Read on this machine only. Folders that no longer exist are left out, and so
 * are those you forgot in Link folder… (`forgotten`, path to when, Liam's list) until they're used
 * again after that.
 *
 * A git worktree stands for its repo: agents make one a branch (T3 Code, Claude Code, Codex,
 * pockagent's own), and Liam's 59 folders were mostly those. Its repo is listed in its place, once,
 * as used when it was, even if you only ever worked in its worktrees. `keep` (the folder the chat
 * on screen is linked to) is listed as itself, worktree or not.
 */
export async function recentFolders(
  home: string,
  chats: Chat[],
  leaveOut = passing,
  forgotten: Record<string, number> = {},
  keep: string | null = null,
): Promise<string[]> {
  const used: Used[] = [
    ...chats.flatMap((chat) => (chat.folder ? [{ path: chat.folder, at: chat.lastActiveAt }] : [])),
    ...(await claudeCodeFolders(home)),
    ...(await codexFolders(home)),
  ]
  const latest = new Map<string, number>()
  for (const { path, at } of used) {
    if (!isAbsolute(path) || leaveOut(path)) continue
    latest.set(path, Math.max(at, latest.get(path) ?? 0))
  }
  // One small read a folder (its `.git`), not a git process: the list shows as Link folder… opens.
  const repos = await Promise.all([...latest.keys()].map((path) => (path === keep ? null : worktreeRepo(path))))
  const folders = new Map<string, number>()
  ;[...latest].forEach(([path, at], i) => {
    const listed = repos[i] ?? path
    if (leaveOut(listed)) return
    folders.set(listed, Math.max(at, folders.get(listed) ?? 0))
  })
  const newest = [...folders]
    .filter(([path, at]) => !(at <= (forgotten[path] ?? -Infinity)))
    .sort(([, a], [, b]) => b - a)
    .map(([path]) => path)
  const exist = await Promise.all(newest.map(isFolder))
  return newest.filter((_, i) => exist[i]).slice(0, MAX_RECENT)
}

/**
 * The repo a linked git worktree belongs to, from its `.git` file, whose `gitdir:` points into the
 * repo's `.git/worktrees/<name>`. Null for any other folder, which is listed as itself: a repo, a
 * submodule, not a repo at all, and the layouts with no `<repo>/.git` to find the repo by (a
 * worktree of a bare repo, of a `--separate-git-dir` repo or of a submodule).
 */
export async function worktreeRepo(folder: string): Promise<string | null> {
  // A repo's `.git` is a folder, which reading refuses; most folders have none.
  const text = await readFile(join(folder, '.git'), 'utf8').catch(() => null)
  const gitdir = text && /^gitdir:\s*(.+?)\s*$/m.exec(text)?.[1]
  if (!gitdir) return null
  const common = /^(.*)\/worktrees\/[^/]+\/?$/.exec(resolve(folder, gitdir))?.[1]
  if (!common) return null
  return basename(common) === '.git' ? dirname(common) : null
}

/** Folders Claude Code or Codex has worked in, from their session files (8.6's agent folders). */
export async function agentSessionFolders(home: string): Promise<Set<string>> {
  const used = [...(await claudeCodeFolders(home)), ...(await codexFolders(home))]
  return new Set(used.map((u) => u.path))
}

/** `~/.claude/projects/<folder>/<session>.jsonl`: the newest session in each project names its folder. */
async function claudeCodeFolders(home: string): Promise<Used[]> {
  const root = join(home, '.claude', 'projects')
  const projects = await readdir(root).catch(() => [])
  const found = await Promise.all(
    projects.map(async (project) => {
      const sessions = await newestFirst(join(root, project), (name) => name.endsWith('.jsonl'))
      for (const session of sessions.slice(0, 3)) {
        const path = await cwdIn(session.path)
        if (path) return [{ path, at: session.at }]
      }
      return []
    }),
  )
  return found.flat()
}

/** `~/.codex/sessions/<year>/<month>/<day>/rollout-….jsonl`, newest days first. */
async function codexFolders(home: string): Promise<Used[]> {
  const files: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    const names = (await readdir(dir).catch(() => [])).sort().reverse()
    for (const name of names) {
      if (files.length >= MAX_CODEX_SESSIONS) return
      if (depth < 3) await walk(join(dir, name), depth + 1)
      else if (name.endsWith('.jsonl')) files.push(join(dir, name))
    }
  }
  await walk(join(home, '.codex', 'sessions'), 0)
  const found = await Promise.all(
    files.map(async (file) => {
      const [path, info] = await Promise.all([cwdIn(file), stat(file).catch(() => null)])
      return path && info ? [{ path, at: info.mtimeMs }] : []
    }),
  )
  return found.flat()
}

/** The files in `dir` that `wanted` keeps, last changed first. */
async function newestFirst(dir: string, wanted: (name: string) => boolean): Promise<{ path: string; at: number }[]> {
  const names = (await readdir(dir).catch(() => [])).filter(wanted)
  const files = await Promise.all(
    names.map(async (name) => {
      const info = await stat(join(dir, name)).catch(() => null)
      return info?.isFile() ? [{ path: join(dir, name), at: info.mtimeMs }] : []
    }),
  )
  return files.flat().sort((a, b) => b.at - a.at)
}

/** The first `"cwd"` in a session file's first lines, or null. */
async function cwdIn(file: string): Promise<string | null> {
  const handle = await open(file, 'r').catch(() => null)
  if (!handle) return null
  try {
    const buffer = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
    return sessionCwd(buffer.toString('utf8', 0, bytesRead))
  } finally {
    await handle.close()
  }
}

/** The folder a session file's text says it ran in (its first `"cwd"`), or null. */
export function sessionCwd(text: string): string | null {
  const match = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text)
  if (!match) return null
  try {
    const path: unknown = JSON.parse(match[1]!)
    return typeof path === 'string' && path ? path : null
  } catch {
    return null
  }
}
