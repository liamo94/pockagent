import { describe, expect, it } from 'vitest'
import type { Chat } from './types'
import { busyAlongside, filesFolder, inOwnWorktree, setupSummary, toMake } from './worktrees'

const tree = {
  path: '/data/worktrees/app-abcdef12/web',
  top: '/data/worktrees/app-abcdef12',
  branch: 'pockagent/abcdef12',
  repo: '/dev/app',
}
const chat = (patch: Partial<Chat> = {}): Chat =>
  ({
    folder: '/dev/app/web',
    worktree: tree,
    worksInFolder: true,
    model: { providerId: 'codex', modelId: 'gpt' },
    ...patch,
  }) as Chat

describe('where a chat’s files are (15.1)', () => {
  it('is its worktree once made, for Claude Code and Codex working in the folder', () => {
    expect(filesFolder(chat())).toBe(tree.path)
    expect(filesFolder(chat({ model: { providerId: 'claude-code~work', modelId: 'opus' } }))).toBe(tree.path)
  })

  it('is the folder until it’s made, without one, or where no harness works in it', () => {
    expect(inOwnWorktree(chat({ worktree: 'new' }))).toBe(true)
    expect(filesFolder(chat({ worktree: 'new' }))).toBe('/dev/app/web')
    expect(filesFolder(chat({ worktree: null }))).toBe('/dev/app/web')
    expect(filesFolder(chat({ worksInFolder: false }))).toBe('/dev/app/web')
    expect(filesFolder(chat({ model: { providerId: 'anthropic', modelId: 'claude' } }))).toBe('/dev/app/web')
    expect(filesFolder(chat({ folder: null }))).toBeNull()
  })
})

describe('what setting a worktree up did, in a line (15.1b)', () => {
  it('says what was copied and run, and how it ended', () => {
    expect(setupSummary({ copied: ['.env'], missing: [], command: 'pnpm install', exitCode: 0 })).toEqual({
      text: 'Copied .env, then ran pnpm install',
      failed: false,
    })
    expect(setupSummary({ copied: [], missing: ['.env'], command: 'pnpm install', exitCode: 1 })).toEqual({
      text: 'Ran pnpm install, which failed (exit 1). Not found: .env',
      failed: true,
    })
    expect(setupSummary({ copied: ['.env'], missing: [] }).text).toBe('Copied .env')
    expect(setupSummary({ copied: [], missing: [], command: 'make', exitCode: null, timedOut: true }).text).toBe(
      'Ran make, which timed out',
    )
    expect(setupSummary({ copied: [], missing: [], command: 'x'.repeat(60), exitCode: 0 }).text).toBe(
      `Ran ${'x'.repeat(39)}…`,
    )
  })
})

describe('another chat replying in the same folder (15.1c)', () => {
  const on = (id: string, patch: Partial<Chat> = {}): Chat => chat({ id, worktree: null, deletedAt: null, ...patch })
  const busy = (ids: string[]) => (id: string) => ids.includes(id)

  it('finds one replying in the folder, or a folder inside it or around it', () => {
    const here = on('a')
    const other = on('b')
    expect(busyAlongside(here, [here, other], busy(['b']))).toBe(other)
    const inside = on('c', { folder: '/dev/app/web/src' })
    expect(busyAlongside(here, [here, inside], busy(['c']))).toBe(inside)
    const around = on('d', { folder: '/dev/app' })
    expect(busyAlongside(here, [here, around], busy(['d']))).toBe(around)
  })

  it('leaves out chats that are idle, elsewhere, in a worktree, deleted, or not working in a folder', () => {
    const here = on('a')
    const others = [
      on('idle'),
      on('elsewhere', { folder: '/dev/other' }),
      on('sibling', { folder: '/dev/app/api' }),
      on('worktree', { worktree: tree }),
      on('wanted', { worktree: 'new' }),
      on('deleted', { deletedAt: 1 }),
      on('chatting', { model: { providerId: 'anthropic', modelId: 'claude' } }),
      on('hammer-off', { worksInFolder: false }),
    ]
    expect(
      busyAlongside(here, [here, ...others], busy(others.map((c) => c.id).filter((id) => id !== 'idle'))),
    ).toBeNull()
  })

  it('says nothing for a chat that has its own worktree, or doesn’t work in the folder', () => {
    const other = on('b')
    expect(busyAlongside(on('a', { worktree: 'new' }), [other], busy(['b']))).toBeNull()
    expect(busyAlongside(on('a', { worksInFolder: false }), [other], busy(['b']))).toBeNull()
  })
})

describe('toMake', () => {
  it('is a worktree still to make: new, or removed when its chat was done', () => {
    const tree = { path: '/w', top: '/w', branch: 'pockagent/a', repo: '/r' }
    expect(toMake('new')).toBe(true)
    expect(toMake({ ...tree, removedAt: 1 })).toBe(true)
    expect(toMake(tree)).toBe(false)
    expect(toMake(null)).toBe(false)
  })
})
