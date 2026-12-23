import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FolderWatcher, mattersToKnowledge, watchFolder, type Watch } from './folder-watch'

describe('mattersToKnowledge', () => {
  it('counts files the index reads, and folders, not git’s, packages’ or files it doesn’t read', () => {
    expect(['notes/a.md', 'b.pdf', 'trips', 'trips/2026', 'trips/.gitignore', null].every(mattersToKnowledge)).toBe(
      true,
    )
    expect(
      [
        '.git/index',
        'app/node_modules/x/readme.md',
        '.DS_Store',
        'photo.png',
        '.env',
        'pnpm-lock.yaml',
        // Hidden folders are never read (Review): Obsidian's settings change as you type.
        '.obsidian/workspace.json',
        '.obsidian/plugins',
        '.config/gh/hosts.yml',
      ].some(mattersToKnowledge),
    ).toBe(false)
  })
})

function fake() {
  const watched = new Map<string, { onChange: (path: string | null) => void; onError: (e: Error) => void }>()
  const watch: Watch = (folder, onChange, onError) => {
    if (folder === '/gone') throw new Error('ENOENT')
    watched.set(folder, { onChange, onError })
    return { close: () => watched.delete(folder) }
  }
  return { watched, watch }
}

describe('FolderWatcher', () => {
  afterEach(() => vi.useRealTimers())

  it('waits until the folder is quiet, then says once that it changed', () => {
    vi.useFakeTimers()
    const { watched, watch } = fake()
    const changed = vi.fn()
    const watcher = new FolderWatcher(changed, watch, 100)
    watcher.set(['/a'])
    const tell = watched.get('/a')!.onChange
    tell('x.md')
    vi.advanceTimersByTime(60)
    tell('y.md')
    tell('.DS_Store')
    vi.advanceTimersByTime(99)
    expect(changed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(changed.mock.calls).toEqual([['/a']])
    // Only changes that matter start the wait.
    tell('photo.png')
    vi.advanceTimersByTime(500)
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('lets go of a folder it can’t watch, or that went, and stops what it’s told to', () => {
    vi.useFakeTimers()
    const { watched, watch } = fake()
    const changed = vi.fn()
    const watcher = new FolderWatcher(changed, watch, 100)
    watcher.set(['/a', '/b', '/gone'])
    expect(watcher.folders()).toEqual(['/a', '/b'])
    watched.get('/b')!.onError(new Error('gone'))
    expect(watcher.folders()).toEqual(['/a'])
    // A change waiting when it stops is dropped.
    watched.get('/a')!.onChange('x.md')
    watcher.set([])
    vi.advanceTimersByTime(500)
    expect(changed).not.toHaveBeenCalled()
    expect(watched.size).toBe(0)
  })

  it('hears a file written anywhere in the folder', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'watch-'))
    mkdirSync(join(folder, 'deep', 'er'), { recursive: true })
    const heard: (string | null)[] = []
    const handle = watchFolder(
      folder,
      (path) => heard.push(path),
      () => {},
    )
    try {
      // FSEvents starts a moment after it's asked.
      await new Promise((resolve) => setTimeout(resolve, 200))
      writeFileSync(join(folder, 'deep', 'er', 'note.md'), 'hello')
      await vi.waitFor(() => expect(heard).toContain('deep/er/note.md'), { timeout: 5000, interval: 50 })
    } finally {
      handle.close()
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
