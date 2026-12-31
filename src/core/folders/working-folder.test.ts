import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import {
  findFolder,
  folderPath,
  isPackage,
  listFolders,
  recentFolders,
  sessionCwd,
  worktreeRepo,
} from './working-folder'

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'pockagent-test-'))

describe('folderPath', () => {
  it('starts at the chat’s folder, your home folder or the top, as cd does', () => {
    expect(folderPath('apps/item', '/dev/mono', '/Users/me')).toBe('/dev/mono/apps/item')
    expect(folderPath('../mangle', '/dev/mono', '/Users/me')).toBe('/dev/mangle')
    expect(folderPath('dev/x', null, '/Users/me')).toBe('/Users/me/dev/x')
    expect(folderPath('~', '/dev/mono', '/Users/me')).toBe('/Users/me')
    expect(folderPath('~/dev/', '/dev/mono', '/Users/me')).toBe('/Users/me/dev')
    expect(folderPath(' /opt/a/./b ', '/dev/mono', '/Users/me')).toBe('/opt/a/b')
  })
})

describe('findFolder', () => {
  it('finds a folder, and nothing for a file or a path that isn’t there', async () => {
    const home = tempDir()
    mkdirSync(join(home, 'dev', 'x'), { recursive: true })
    writeFileSync(join(home, 'dev', 'notes.txt'), '')
    expect(await findFolder('dev/x', null, home)).toBe(join(home, 'dev', 'x'))
    expect(await findFolder('../x', join(home, 'dev', 'x'), home)).toBe(join(home, 'dev', 'x'))
    expect(await findFolder('dev/notes.txt', null, home)).toBeNull()
    expect(await findFolder('dev/nope', null, home)).toBeNull()
  })
})

describe('sessionCwd', () => {
  it('reads the first cwd in a session file, escapes and all', () => {
    const lines = [
      JSON.stringify({ type: 'custom-title', customTitle: 'Plans' }),
      JSON.stringify({ type: 'user', cwd: '/Users/me/dev/"quoted"' }),
      JSON.stringify({ type: 'user', cwd: '/elsewhere' }),
    ]
    expect(sessionCwd(lines.join('\n'))).toBe('/Users/me/dev/"quoted"')
    expect(sessionCwd('{"type":"user"}')).toBeNull()
    // Cut off partway, as a file read only so far can be.
    expect(sessionCwd('{"cwd":"/Users/me/de')).toBeNull()
  })
})

describe('recentFolders', () => {
  it('lists chats’, Claude Code’s and Codex’s folders that still exist, most recently used first', async () => {
    const home = tempDir()
    const folder = (name: string): string => {
      const path = join(home, 'dev', name)
      mkdirSync(path, { recursive: true })
      return path
    }
    const [linked, claude, codex, both] = ['linked', 'claude', 'codex', 'both'].map(folder) as string[]
    const session = (file: string, cwd: string, at: number): void => {
      mkdirSync(join(file, '..'), { recursive: true })
      writeFileSync(file, `${JSON.stringify({ type: 'summary' })}\n${JSON.stringify({ cwd })}\n`)
      utimesSync(file, at / 1000, at / 1000)
    }
    session(join(home, '.claude/projects/-dev-claude/a.jsonl'), claude!, 3000_000)
    // The newest session in a project is the one read.
    session(join(home, '.claude/projects/-dev-both/old.jsonl'), join(home, 'gone'), 1000_000)
    session(join(home, '.claude/projects/-dev-both/new.jsonl'), both!, 2000_000)
    session(join(home, '.codex/sessions/2026/12/01/rollout-1.jsonl'), codex!, 4000_000)
    session(join(home, '.codex/sessions/2026/11/30/rollout-2.jsonl'), both!, 5000_000)
    // A folder that's since gone is left out.
    session(join(home, '.codex/sessions/2026/11/29/rollout-3.jsonl'), join(home, 'deleted'), 6000_000)
    const chats = [
      { folder: linked, lastActiveAt: 4500_000 },
      { folder: null, lastActiveAt: 9000_000 },
    ] as Chat[]

    expect(await recentFolders(home, chats, () => false)).toEqual([both, linked, codex, claude])
    expect(await recentFolders(home, chats, (path) => path === both)).toEqual([linked, codex, claude])
    // Forgotten (Liam's list), until it's used again after that.
    expect(await recentFolders(home, chats, () => false, { [both!]: 5000_000 })).toEqual([linked, codex, claude])
    expect(await recentFolders(home, chats, () => false, { [both!]: 4999_000 })).toEqual([both, linked, codex, claude])
  })

  it('lists nothing without chats or session files', async () => {
    expect(await recentFolders(tempDir(), [], () => false)).toEqual([])
  })

  it('lists a git worktree as its repo, once, unless it’s the chat’s own folder', async () => {
    const root = tempDir()
    const { repo, worktree } = fakeRepo(root, 'app')
    const other = worktree('other')
    const third = worktree('third')
    const plain = join(root, 'plain')
    mkdirSync(plain)
    const chats = [
      { folder: third, lastActiveAt: 3000 },
      { folder: plain, lastActiveAt: 2000 },
      { folder: other, lastActiveAt: 1000 },
    ] as Chat[]
    const home = tempDir()

    // The repo was only ever used through its worktrees, and comes as used when the newest was.
    expect(await recentFolders(home, chats, () => false)).toEqual([repo, plain])
    expect(await recentFolders(home, [...chats, { folder: repo, lastActiveAt: 500 } as Chat], () => false)).toEqual([
      repo,
      plain,
    ])
    // The chat on screen is linked to a worktree: it stays, and the others are its repo.
    expect(await recentFolders(home, chats, () => false, {}, other)).toEqual([repo, plain, other])
    // Forgetting the repo forgets its worktrees' use until they're used again.
    expect(await recentFolders(home, chats, () => false, { [repo]: 3000 })).toEqual([plain])
  })
})

/** A repo in `root` whose `.git` is a folder, and its linked worktrees, each with a `.git` file. */
function fakeRepo(root: string, name: string): { repo: string; worktree: (branch: string) => string } {
  const repo = join(root, name)
  mkdirSync(join(repo, '.git', 'worktrees'), { recursive: true })
  const worktree = (branch: string): string => {
    const path = join(root, 'worktrees', `${name}-${branch}`)
    mkdirSync(path, { recursive: true })
    mkdirSync(join(repo, '.git', 'worktrees', branch))
    writeFileSync(join(path, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', branch)}\n`)
    return path
  }
  return { repo, worktree }
}

describe('worktreeRepo', () => {
  it('finds a worktree’s repo from its .git file, and nothing for a repo or another folder', async () => {
    const root = tempDir()
    const { repo, worktree } = fakeRepo(root, 'app')
    expect(await worktreeRepo(worktree('fix'))).toBe(repo)
    expect(await worktreeRepo(repo)).toBeNull()
    expect(await worktreeRepo(root)).toBeNull()
    expect(await worktreeRepo(join(root, 'gone'))).toBeNull()

    // A relative gitdir, as `worktree.useRelativePaths` writes.
    const relative = join(root, 'relative')
    mkdirSync(relative)
    writeFileSync(join(relative, '.git'), 'gitdir: ../app/.git/worktrees/rel\n')
    expect(await worktreeRepo(relative)).toBe(repo)

    // A submodule's .git file points into the repo's .git/modules: it's a folder of its own.
    const submodule = join(repo, 'lib')
    mkdirSync(submodule)
    writeFileSync(join(submodule, '.git'), 'gitdir: ../.git/modules/lib\n')
    expect(await worktreeRepo(submodule)).toBeNull()

    // Layouts with no `<repo>/.git` to find the repo by are folders of their own, as git writes them.
    for (const folder of oddLayouts(root)) expect(await worktreeRepo(folder)).toBeNull()
  })

  it('lists the layouts it can’t map to a repo as themselves', async () => {
    const root = tempDir()
    const folders = oddLayouts(root)
    const chats = folders.map((folder, i) => ({ folder, lastActiveAt: 1000 - i })) as Chat[]
    expect(await recentFolders(tempDir(), chats, () => false)).toEqual(folders)
  })
})

/**
 * Folders whose `.git` file has no `<repo>/.git` above its `gitdir`, as git 2.5x writes them: a
 * worktree of a bare repo, a `--separate-git-dir` repo and its worktree, and a submodule's worktree.
 */
function oddLayouts(root: string): string[] {
  const made = (name: string, gitdir: string): string => {
    const path = join(root, name)
    mkdirSync(path)
    writeFileSync(join(path, '.git'), `gitdir: ${gitdir}\n`)
    return path
  }
  return [
    made('bare-tree', join(root, 'bare.git', 'worktrees', 'bare-tree')),
    made('sep', join(root, 'sep-store')),
    made('sep-tree', join(root, 'sep-store', 'worktrees', 'sep-tree')),
    made('sub-tree', join(root, 'super', '.git', 'modules', 'lib', 'worktrees', 'sub-tree')),
  ]
}

describe('listFolders (Liam’s list)', () => {
  it('lists the folders inside one, in Finder’s order, without its files or packages', async () => {
    const dir = tempDir()
    for (const name of ['b', 'A', 'folder 10', 'folder 2', '.hidden', 'Mangle.app']) mkdirSync(join(dir, name))
    writeFileSync(join(dir, 'notes.txt'), 'x')
    expect(await listFolders(dir)).toEqual(['.hidden', 'A', 'b', 'folder 2', 'folder 10'])
    expect(await listFolders(join(dir, 'notes.txt'))).toBeNull()
    expect(await listFolders(join(dir, 'gone'))).toBeNull()
  })
})

describe('isPackage', () => {
  it('tells an app or a library from a folder', () => {
    expect(isPackage('/Applications/Tool.app')).toBe(true)
    expect(isPackage('/Applications/Tool.app/')).toBe(true)
    expect(isPackage('/Users/me/Pictures/Photos Library.photoslibrary')).toBe(true)
    expect(isPackage('/Users/me/dev/my.app.site')).toBe(false)
    expect(isPackage('/Users/me/dev/pockagent')).toBe(false)
  })
})
