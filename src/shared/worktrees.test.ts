import { describe, expect, it } from 'vitest'
import type { Chat } from './types'
import { filesFolder, inOwnWorktree, setupSummary } from './worktrees'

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
