import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import { FolderHolds, updateHold } from './folder-holds'

describe('FolderHolds', () => {
  it('holds a folder until let go, by its full path', () => {
    const holds = new FolderHolds()
    const release = holds.hold('/repo/wt/', 'Updating feature.')
    expect(holds.why('/repo/wt')).toBe('Updating feature.')
    expect(() => holds.hold('/repo/wt', 'Again')).toThrow('Updating feature.')
    release()
    expect(holds.why('/repo/wt')).toBeNull()
  })
  it('refuses while a chat working in the folder replies, and holds it otherwise', async () => {
    const holds = new FolderHolds()
    const chat = { id: 'c1', title: 'Fix the login', folder: '/repo', worktree: null } as unknown as Chat
    let running = true
    const hold = await updateHold({ chats: async () => [chat], isRunning: () => running, holds }, '/repo', 'feature')
    expect(() => hold()).toThrow('“Fix the login” is replying in this folder.')
    expect(holds.why('/repo')).toBeNull()
    running = false
    const release = hold()
    expect(holds.why('/repo')).toBe('pockagent is updating feature. Send again in a moment.')
    release()
    expect(holds.why('/repo')).toBeNull()
  })
})
