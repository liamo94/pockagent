import { describe, expect, it } from 'vitest'
import type { Chat } from './types'
import { filesFolder, inOwnWorktree } from './worktrees'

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
