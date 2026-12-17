import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FolderEntry } from '@shared/folders'
import { folderFileStamp, folderOutline, folderTree, OUTLINE_LINES, readFolderFile, walkFolder } from './folder'

let root: string
let outside: string

/** Writes files under the test folder: { 'src/a.ts': 'text' }. */
async function files(tree: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(tree)) {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), text)
  }
}

beforeEach(async () => {
  outside = await mkdtemp(join(tmpdir(), 'pockagent-folder-'))
  root = join(outside, 'app')
  await mkdir(root)
})
afterEach(() => rm(outside, { recursive: true, force: true }))

const paths = (entries: FolderEntry[]): string[] => entries.map((e) => e.path)

describe('walkFolder', () => {
  it('lists nearest entries first, with file sizes', async () => {
    await files({ 'README.md': 'hello', 'src/core/a.ts': 'a', 'src/b.ts': 'bb' })
    const { name, entries, truncated } = await walkFolder(root)
    expect(name).toBe('app')
    expect(truncated).toBe(false)
    expect(paths(entries)).toEqual(['README.md', 'src', 'src/b.ts', 'src/core', 'src/core/a.ts'])
    expect(entries.find((e) => e.path === 'src/b.ts')).toEqual({ path: 'src/b.ts', dir: false, size: 2 })
  })

  it('lists ignored folders without looking in, and leaves out ignored files and .git', async () => {
    await files({
      '.gitignore': '*.log\nsecret/\n',
      '.git/HEAD': 'ref',
      '.DS_Store': '',
      'node_modules/x/index.js': '',
      'secret/key.txt': '',
      'debug.log': '',
      'index.ts': '',
    })
    const { entries } = await walkFolder(root)
    expect(entries).toEqual([
      { path: '.gitignore', dir: false, size: 14 },
      { path: 'index.ts', dir: false, size: 0 },
      { path: 'node_modules', dir: true, size: 0, ignored: true },
      { path: 'secret', dir: true, size: 0, ignored: true },
    ])
  })

  it('follows .gitignore files below the top, and .git/info/exclude', async () => {
    await files({
      '.git/info/exclude': 'scratch.txt\n',
      'scratch.txt': '',
      'pkg/.gitignore': 'gen/\n!keep.log\n*.log\n',
      'pkg/gen/out.ts': '',
      'pkg/a.log': '',
      'pkg/keep.ts': '',
      'gen/top.ts': '',
    })
    const { entries } = await walkFolder(root)
    expect(paths(entries)).toEqual(['gen', 'pkg', 'gen/top.ts', 'pkg/.gitignore', 'pkg/gen', 'pkg/keep.ts'])
    expect(entries.find((e) => e.path === 'pkg/gen')?.ignored).toBe(true)
  })

  it('lets a later rule bring back what an earlier one ignored', async () => {
    await files({ '.gitignore': '*.md\n', 'docs/.gitignore': '!*.md\n', 'docs/a.md': '', 'b.md': '' })
    expect(paths((await walkFolder(root)).entries)).toContain('docs/a.md')
    expect(paths((await walkFolder(root)).entries)).not.toContain('b.md')
  })

  it('follows the repo’s rules from above a subfolder you picked', async () => {
    await mkdir(join(outside, '.git', 'info'), { recursive: true })
    await writeFile(join(outside, '.git', 'info', 'exclude'), 'notes.md\n')
    await writeFile(join(outside, '.gitignore'), 'app/gen/\n*.tmp\n')
    await files({ 'gen/out.ts': '', 'a.tmp': '', 'notes.md': '', 'keep.ts': '' })
    const { entries } = await walkFolder(root)
    expect(entries).toEqual([
      { path: 'gen', dir: true, size: 0, ignored: true },
      { path: 'keep.ts', dir: false, size: 0 },
    ])
  })

  it('ignores the rules above when the folder you picked is itself ignored', async () => {
    await mkdir(join(outside, '.git'))
    await writeFile(join(outside, '.gitignore'), 'app/\n')
    await files({ 'a.ts': '' })
    expect(paths((await walkFolder(root)).entries)).toEqual(['a.ts'])
  })

  it('lists symlinks without following them', async () => {
    await files({ 'real/a.ts': '' })
    await symlink(outside, join(root, 'up'))
    const { entries } = await walkFolder(root)
    expect(entries).toContainEqual({ path: 'up', dir: false, size: 0, link: true })
    expect(paths(entries)).not.toContain('up/app')
  })

  it('stops at the limit and says so', async () => {
    await files({ 'a.ts': '', 'b.ts': '', 'c/d.ts': '' })
    const { entries, truncated } = await walkFolder(root, { maxEntries: 3 })
    expect(paths(entries)).toEqual(['a.ts', 'b.ts', 'c'])
    expect(truncated).toBe(true)
  })
})

describe('folderTree', () => {
  const file = (path: string): FolderEntry => ({ path, dir: false, size: 1 })
  const dir = (path: string): FolderEntry => ({ path, dir: true, size: 0 })

  it('indents names under their folders, folders first', () => {
    const tree = folderTree([
      file('README.md'),
      dir('src'),
      { path: 'node_modules', dir: true, size: 0, ignored: true },
      { path: 'link', dir: false, size: 0, link: true },
      file('src/b.ts'),
      dir('src/core'),
      file('src/core/a.ts'),
    ])
    expect(tree).toBe(
      ['node_modules/ (ignored)', 'src/', '  core/', '    a.ts', '  b.ts', 'link (link)', 'README.md'].join('\n'),
    )
  })

  it('shrinks the deepest, biggest folders to one line until it fits', () => {
    const entries = [
      dir('a'),
      dir('b'),
      file('top.ts'),
      dir('a/deep'),
      file('a/x.ts'),
      ...[1, 2, 3].map((n) => file(`b/${n}.ts`)),
      ...[1, 2, 3, 4].map((n) => file(`a/deep/${n}.ts`)),
    ]
    expect(folderTree(entries, { maxLines: 8 })).toBe(
      ['a/', '  deep/ (4 files)', '  x.ts', 'b/', '  1.ts', '  2.ts', '  3.ts', 'top.ts'].join('\n'),
    )
    expect(folderTree(entries, { maxLines: 5 })).toBe(['a/ (5 files)', 'b/ (3 files)', 'top.ts'].join('\n'))
  })

  it('cuts a folder too wide to shrink, and says when listing stopped', () => {
    const entries = [1, 2, 3, 4, 5].map((n) => file(`${n}.ts`))
    expect(folderTree(entries, { maxLines: 3, truncated: true })).toBe(
      ['1.ts', '2.ts', '(3 more not listed)', '(Listing stopped at 20,000 entries.)'].join('\n'),
    )
    expect(folderTree([])).toBe('(empty)')
  })
})

describe('readFolderFile', () => {
  it('reads a file by its path in the folder', async () => {
    await files({ 'src/a.ts': 'hello' })
    expect(new TextDecoder().decode((await readFolderFile(root, 'src/a.ts', 100)).data)).toBe('hello')
  })

  it('refuses paths outside the folder, through .. or a symlink', async () => {
    await writeFile(join(outside, 'secret.txt'), 'no')
    await symlink(join(outside, 'secret.txt'), join(root, 'sneaky.txt'))
    await expect(readFolderFile(root, '../secret.txt', 100)).rejects.toThrow('isn’t in the folder')
    await expect(readFolderFile(root, '/etc/hosts', 100)).rejects.toThrow('isn’t in the folder')
    await expect(readFolderFile(root, 'sneaky.txt', 100)).rejects.toThrow('isn’t in the folder')
  })

  it('refuses folders, missing files and files over the limit', async () => {
    await files({ 'src/a.ts': 'hello' })
    await expect(readFolderFile(root, 'src', 100)).rejects.toThrow('isn’t a file')
    await expect(readFolderFile(root, 'gone.ts', 100)).rejects.toThrow('isn’t there any more')
    await expect(readFolderFile(root, 'src/a.ts', 2)).rejects.toThrow('too large')
  })
})

describe('folderFileStamp', () => {
  it('says when a file changed and its size, and nothing for one that’s gone or outside', async () => {
    await files({ 'src/a.ts': 'hello' })
    const read = await readFolderFile(root, 'src/a.ts', 100)
    expect(await folderFileStamp(root, 'src/a.ts')).toEqual({ at: read.at, size: 5 })
    await writeFile(join(root, 'src/a.ts'), 'hello again')
    expect((await folderFileStamp(root, 'src/a.ts'))?.size).toBe(11)
    expect(await folderFileStamp(root, 'gone.ts')).toBeNull()
    expect(await folderFileStamp(root, 'src')).toBeNull()
    expect(await folderFileStamp(root, '../x')).toBeNull()
  })
})

describe('folderOutline (Liam’s list)', () => {
  it('lists a linked folder’s files for the system prompt, and nothing for one that’s gone', async () => {
    await files({ 'README.md': 'hello', 'src/a.ts': 'a', 'node_modules/x/index.js': 'x' })
    expect(await folderOutline(root)).toBe(folderTree((await walkFolder(root)).entries, { maxLines: OUTLINE_LINES }))
    expect(await folderOutline(root)).toContain('src/')
    expect(await folderOutline(join(outside, 'gone'))).toBeNull()
    expect(await folderOutline(join(root, 'README.md'))).toBeNull()
  })

  it('keeps a big folder to OUTLINE_LINES', async () => {
    const many: Record<string, string> = {}
    for (let i = 0; i < 30; i++) for (let j = 0; j < 10; j++) many[`d${i}/f${j}.ts`] = ''
    await files(many)
    expect((await folderOutline(root))!.split('\n').length).toBeLessThanOrEqual(OUTLINE_LINES + 1)
  })
})
