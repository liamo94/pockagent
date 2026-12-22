import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import { findFolder, folderPath, isPackage, listFolders, recentFolders, sessionCwd } from './working-folder'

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
})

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
