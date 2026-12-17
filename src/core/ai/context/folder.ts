import type { Dirent } from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import ignore, { type Ignore } from 'ignore'
import type { FileStamp, FolderEntry } from '@shared/folders'

/**
 * Folders, as a file tree plus the files you tick. The tree is cheap (a few tokens a line) and
 * shows the model how the project is laid out, so it can ask for the files it needs; only the
 * files you tick send their contents. Like .gitignore, it skips dependencies and build output.
 * See docs/concepts/context.md.
 */

/** Listing stops here, so a home folder or a drive can't take minutes. */
export const MAX_FOLDER_ENTRIES = 20_000
/** About 5–10K tokens. Past it, the deepest folders shrink to one line each. */
export const MAX_TREE_LINES = 1_000
/**
 * A linked folder's tree in the system prompt (Liam's list): a few hundred to a couple of thousand
 * tokens, enough to see the project's shape. It's in every request, so it's kept short.
 */
export const OUTLINE_LINES = 100
/** Listing a linked folder for its outline stops here, so a big one doesn't hold up a reply. */
const OUTLINE_ENTRIES = 3_000

/** Never listed: git's own data, and Finder's. */
const SKIPPED = new Set(['.git', '.DS_Store'])

/** Folders listed as one line and not looked into, as most .gitignore files would: dependencies, build output, caches. */
export const BUILT_IN_IGNORES = [
  'node_modules/',
  'bower_components/',
  'dist/',
  'build/',
  'out/',
  '.next/',
  '.nuxt/',
  '.svelte-kit/',
  '.turbo/',
  '.parcel-cache/',
  '.cache/',
  'coverage/',
  'target/',
  '__pycache__/',
  '.pytest_cache/',
  '.mypy_cache/',
  '.venv/',
  'venv/',
  '.gradle/',
  '.terraform/',
  'Pods/',
  'DerivedData/',
]

/**
 * Ignore rules from one file, which apply below the folder it's in: `base` inside the folder
 * you picked ('' for its top), or above it, `prefix` being the way down from there ("src/").
 */
interface Rules {
  base: string
  prefix: string
  ig: Ignore
}

const isIgnored = (rules: Rules[], path: string, dir: boolean): boolean => {
  let ignored = false
  // Rules deeper down come later and win, as in git; `!pattern` brings a path back.
  for (const { base, prefix, ig } of rules) {
    if (base && !path.startsWith(`${base}/`)) continue
    const result = ig.test(prefix + (base ? path.slice(base.length + 1) : path) + (dir ? '/' : ''))
    if (result.ignored) ignored = true
    else if (result.unignored) ignored = false
  }
  return ignored
}

const readText = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)

/**
 * The rules from above the folder you picked, when it's inside a git repo: the .gitignore files
 * from the repo's top down to it, and .git/info/exclude. Picking `app/src` still leaves out what
 * `app/.gitignore` does. None if the folder you picked is itself ignored: you chose it.
 */
async function rulesAbove(root: string): Promise<Rules[]> {
  const above: string[] = []
  let top: string | null = null
  for (let dir = dirname(root); dir !== dirname(dir); dir = dirname(dir)) {
    above.unshift(dir)
    if (
      await lstat(join(dir, '.git')).then(
        () => true,
        () => false,
      )
    ) {
      top = dir
      break
    }
  }
  if (!top) return []
  const rules: Rules[] = []
  const exclude = await readText(join(top, '.git', 'info', 'exclude'))
  const prefixOf = (dir: string): string => `${relative(dir, root).split(sep).join('/')}/`
  if (exclude) rules.push({ base: '', prefix: prefixOf(top), ig: ignore().add(exclude) })
  for (const dir of above) {
    const gitignore = await readText(join(dir, '.gitignore'))
    if (gitignore) rules.push({ base: '', prefix: prefixOf(dir), ig: ignore().add(gitignore) })
  }
  let ignored = false
  for (const { prefix, ig } of rules) {
    const result = ig.test(prefix)
    if (result.ignored) ignored = true
    else if (result.unignored) ignored = false
  }
  return ignored ? [] : rules
}

/**
 * Lists a folder, nearest entries first, so a big one still shows every top-level folder before
 * stopping. Follows .gitignore files at every level, and above it up to its repo's top (rulesAbove),
 * .git/info/exclude and BUILT_IN_IGNORES: an
 * ignored folder is listed but not looked into, and an ignored file is left out. Symlinks are
 * listed, not followed. A folder it can't read is listed, empty.
 */
export async function walkFolder(
  root: string,
  { maxEntries = MAX_FOLDER_ENTRIES } = {},
): Promise<{ name: string; entries: FolderEntry[]; truncated: boolean }> {
  const top: Rules[] = [{ base: '', prefix: '', ig: ignore().add(BUILT_IN_IGNORES) }, ...(await rulesAbove(root))]
  const exclude = await readText(join(root, '.git', 'info', 'exclude'))
  if (exclude) top.push({ base: '', prefix: '', ig: ignore().add(exclude) })

  const entries: FolderEntry[] = []
  const queue: { path: string; rules: Rules[] }[] = [{ path: '', rules: top }]
  for (let next = 0; next < queue.length; next++) {
    const { path: dir, rules: above } = queue[next]!
    const full = dir ? join(root, ...dir.split('/')) : root
    let items: Dirent[]
    try {
      items = await readdir(full, { withFileTypes: true })
    } catch {
      continue
    }
    const gitignore = items.some((d) => d.name === '.gitignore' && d.isFile())
      ? await readText(join(full, '.gitignore'))
      : null
    const rules = gitignore ? [...above, { base: dir, prefix: '', ig: ignore().add(gitignore) }] : above
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const sizes = await Promise.all(
      items.map((d) =>
        d.isFile()
          ? stat(join(full, d.name)).then(
              (s) => s.size,
              () => 0,
            )
          : 0,
      ),
    )
    for (const [i, item] of items.entries()) {
      if (SKIPPED.has(item.name)) continue
      const path = dir ? `${dir}/${item.name}` : item.name
      const isDir = item.isDirectory()
      if (!item.isSymbolicLink() && !isDir && !item.isFile()) continue
      const ignored = isIgnored(rules, path, isDir)
      if (ignored && !isDir) continue
      if (entries.length >= maxEntries) return { name: basename(root), entries, truncated: true }
      if (item.isSymbolicLink()) entries.push({ path, dir: false, size: 0, link: true })
      else if (ignored) entries.push({ path, dir: true, size: 0, ignored: true })
      else if (isDir) {
        entries.push({ path, dir: true, size: 0 })
        queue.push({ path, rules })
      } else entries.push({ path, dir: false, size: sizes[i]! })
    }
  }
  return { name: basename(root), entries, truncated: false }
}

interface Node {
  entry: FolderEntry
  name: string
  depth: number
  parent: Node | null
  children: Node[]
  /** Lines it takes in the tree, its own and everything below it. */
  lines: number
  /** Files anywhere below it, for a folder shrunk to one line. */
  files: number
  collapsed: boolean
}

const byName = (a: Node, b: Node): number =>
  a.entry.dir !== b.entry.dir ? (a.entry.dir ? -1 : 1) : a.name.localeCompare(b.name, 'en')

/**
 * The tree the model gets, from walkFolder's entries: one name a line, folders first, indented two
 * spaces a level, folders ending in `/`. An ignored folder says so, a link says it's a link. Past
 * `maxLines`, the deepest folders shrink to one line with how many files they hold, biggest first.
 */
export function folderTree(entries: FolderEntry[], { truncated = false, maxLines = MAX_TREE_LINES } = {}): string {
  const root: Node = {
    entry: { path: '', dir: true, size: 0 },
    name: '',
    depth: 0,
    parent: null,
    children: [],
    lines: 0,
    files: 0,
    collapsed: false,
  }
  const byPath = new Map<string, Node>([['', root]])
  for (const entry of entries) {
    const cut = entry.path.lastIndexOf('/')
    const parent = byPath.get(cut === -1 ? '' : entry.path.slice(0, cut)) ?? root
    const node: Node = {
      entry,
      name: entry.path.slice(cut + 1),
      depth: parent.depth + 1,
      parent,
      children: [],
      lines: 1,
      files: entry.dir ? 0 : 1,
      collapsed: false,
    }
    parent.children.push(node)
    if (entry.dir) byPath.set(entry.path, node)
    for (let up: Node | null = parent; up; up = up.parent) {
      up.lines += 1
      up.files += node.files
    }
  }

  // Shrink the deepest folders first, the biggest of each depth first, until it fits.
  const folders = [...byPath.values()].filter((n) => n !== root && n.children.length > 0)
  folders.sort((a, b) => b.depth - a.depth || b.lines - a.lines)
  for (const node of folders) {
    if (root.lines <= maxLines) break
    const saved = node.lines - 1
    node.collapsed = true
    for (let up: Node | null = node; up; up = up.parent) up.lines -= saved
  }

  const lines: string[] = []
  const write = (node: Node): void => {
    for (const child of node.children.sort(byName)) {
      const indent = '  '.repeat(child.depth - 1)
      const { entry } = child
      if (entry.link) lines.push(`${indent}${child.name} (link)`)
      else if (entry.ignored) lines.push(`${indent}${child.name}/ (ignored)`)
      else if (!entry.dir) lines.push(`${indent}${child.name}`)
      else if (child.collapsed) {
        lines.push(
          `${indent}${child.name}/ (${child.files.toLocaleString('en-US')} ${child.files === 1 ? 'file' : 'files'})`,
        )
      } else {
        lines.push(`${indent}${child.name}/`)
        write(child)
      }
    }
  }
  write(root)
  // Even with every folder shrunk, a folder with thousands of files at its top can be too long.
  if (lines.length > maxLines) {
    const rest = lines.length - (maxLines - 1)
    lines.splice(maxLines - 1, rest, `(${rest.toLocaleString('en-US')} more not listed)`)
  }
  if (truncated) lines.push(`(Listing stopped at ${MAX_FOLDER_ENTRIES.toLocaleString('en-US')} entries.)`)
  return lines.join('\n') || '(empty)'
}

/**
 * Where a file inside `root` really is, by its path there. Refuses a path that leads outside it,
 * through `..` or a symlink, so the UI can only read from a folder you picked.
 */
async function insideFolder(root: string, path: string): Promise<string> {
  const parts = path.split('/')
  if (!path || isAbsolute(path) || parts.some((p) => p === '..' || p === '')) {
    throw new Error(`${path} isn’t in the folder.`)
  }
  const [realRoot, real] = await Promise.all([realpath(root), realpath(join(root, ...parts))]).catch(() => {
    throw new Error(`${path} isn’t there any more.`)
  })
  if (!real.startsWith(realRoot + sep)) throw new Error(`${path} isn’t in the folder.`)
  return real
}

/**
 * A linked folder's files near its top, as the system prompt shows them (folderText): its tree, cut
 * to OUTLINE_LINES with the deepest folders shrunk first. Null for a folder that's gone or can't be
 * read.
 */
export async function folderOutline(root: string): Promise<string | null> {
  try {
    if (!(await stat(root)).isDirectory()) return null
  } catch {
    return null
  }
  const { entries, truncated } = await walkFolder(root, { maxEntries: OUTLINE_ENTRIES })
  return folderTree(entries, { truncated, maxLines: OUTLINE_LINES })
}

/** Reads a file inside `root`, by its path there (`insideFolder`), with when it last changed and its size. */
export async function readFolderFile(
  root: string,
  path: string,
  maxBytes: number,
): Promise<{ data: Uint8Array } & FileStamp> {
  const real = await insideFolder(root, path)
  const info = await lstat(real)
  if (!info.isFile()) throw new Error(`${path} isn’t a file.`)
  if (info.size > maxBytes) throw new Error(`${path} is too large to attach.`)
  return { data: new Uint8Array(await readFile(real)), at: info.mtimeMs, size: info.size }
}

/**
 * When a file inside `root` last changed, and its size, to tell whether it changed since it was
 * read (8.12). Null when it's gone, or no longer a file in the folder.
 */
export async function folderFileStamp(root: string, path: string): Promise<FileStamp | null> {
  try {
    const info = await lstat(await insideFolder(root, path))
    return info.isFile() ? { at: info.mtimeMs, size: info.size } : null
  } catch {
    return null
  }
}
