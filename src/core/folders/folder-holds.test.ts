import { describe, expect, it } from 'vitest'
import type { Chat } from '@shared/types'
import { FolderHolds, sharesFiles, updateHold } from './folder-holds'

describe('FolderHolds', () => {
  it('holds a folder until let go, by its full path', () => {
    const holds = new FolderHolds()
    const release = holds.hold('/repo/wt/', 'Updating feature.')
    expect(holds.why('/repo/wt')).toBe('Updating feature.')
    expect(() => holds.hold('/repo/wt', 'Again')).toThrow('Updating feature.')
    release()
    expect(holds.why('/repo/wt')).toBeNull()
  })
  it('lets the reply holding its pass start while held, once', () => {
    const holds = new FolderHolds()
    expect(() => holds.letOne('/repo')).toThrow('isn’t held')
    const release = holds.hold('/repo', 'Updating.')
    const pass = holds.letOne('/repo')
    expect(holds.why('/repo')).toBe('Updating.')
    expect(holds.why('/repo', 'guess')).toBe('Updating.')
    expect(holds.why('/repo/', pass)).toBeNull()
    expect(holds.why('/repo', pass)).toBe('Updating.')
    const next = holds.letOne('/repo')
    expect(holds.why('/repo', holds.letOne('/repo'))).toBeNull()
    expect(holds.why('/repo', next)).toBe('Updating.')
    const left = holds.letOne('/repo')
    release()
    holds.hold('/repo', 'Again')
    expect(holds.why('/repo', left)).toBe('Again')
  })

  it('refuses while a chat working in the folder replies, and holds it otherwise', async () => {
    const holds = new FolderHolds()
    const chat = { id: 'c1', title: 'Fix the login', folder: '/repo', worktree: null } as unknown as Chat
    let running = true
    const hold = updateHold({ chats: async () => [chat], isRunning: () => running, holds }, '/repo', 'feature')
    await expect(hold()).rejects.toMatchObject({
      message: expect.stringContaining('“Fix the login” is replying'),
      later: true,
    })
    expect(holds.why('/repo')).toBeNull()
    running = false
    const release = await hold()
    expect(holds.why('/repo')).toBe('pockagent is updating feature. Send again in a moment.')
    await expect(hold()).rejects.toMatchObject({ later: true })
    release()
    expect(holds.why('/repo')).toBeNull()
  })

  it('asks about the chats in the folder when it holds it, not when it was made (15.8 review)', async () => {
    const holds = new FolderHolds()
    const chats = [{ id: 'c1', title: 'Old', folder: '/repo', worktree: null }] as unknown as Chat[]
    const hold = updateHold({ chats: async () => chats, isRunning: (id) => id === 'c2', holds }, '/repo', 'feature')
    // Made in the folder, and replying, while the update fetched.
    chats.push({ id: 'c2', title: 'New', folder: '/repo', worktree: null } as unknown as Chat)
    await expect(hold()).rejects.toThrow('“New” is replying in this folder.')
  })

  it('holds a repo for a chat in a folder inside it, and the other way round (end review)', async () => {
    expect(sharesFiles('/repo', '/repo/web')).toBe(true)
    expect(sharesFiles('/repo/web/', '/repo')).toBe(true)
    expect(sharesFiles('/repo', '/repo-two')).toBe(false)
    const holds = new FolderHolds()
    const release = holds.hold('/repo', 'Updating.')
    expect(holds.why('/repo/web')).toBe('Updating.')
    expect(() => holds.hold('/repo/web', 'Again')).toThrow('Updating.')
    expect(holds.why('/repo-two')).toBeNull()
    release()
    // A chat working in a folder inside the repo stops its update.
    const chats = [{ id: 'c1', title: 'Web', folder: '/repo/web', worktree: null }] as unknown as Chat[]
    const hold = updateHold({ chats: async () => chats, isRunning: () => true, holds }, '/repo', 'feature')
    await expect(hold()).rejects.toThrow('“Web” is replying in this folder.')
  })
})
