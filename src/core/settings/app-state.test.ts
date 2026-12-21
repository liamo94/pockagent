import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppState, RECOVERY_NUDGE_AGAIN_MS } from './app-state'

describe('forgotten folders (Liam’s list)', () => {
  it('remembers when each was forgotten, across a restart, and takes one back for Undo', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-test-')), 'state.json')
    let now = 1000
    const state = new AppState(path, () => now)
    state.forgetFolder('/dev/a')
    now = 2000
    state.forgetFolder('/dev/b')
    expect(new AppState(path).forgottenFolders()).toEqual({ '/dev/a': 1000, '/dev/b': 2000 })
    state.forgetFolder('/dev/a', false)
    expect(new AppState(path).forgottenFolders()).toEqual({ '/dev/b': 2000 })
  })

  it('keeps the newest 200', () => {
    let now = 0
    const state = new AppState(null, () => ++now)
    for (let i = 0; i < 205; i++) state.forgetFolder(`/dev/${i}`)
    const kept = state.forgottenFolders()
    expect(Object.keys(kept)).toHaveLength(200)
    expect(kept['/dev/4']).toBeUndefined()
    expect(kept['/dev/5']).toBeDefined()
    expect(kept['/dev/204']).toBeDefined()
  })

  it('ignores what isn’t a path with a time in state.json', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-test-')), 'state.json')
    writeFileSync(path, JSON.stringify({ forgottenFolders: { '/dev/a': 5, '/dev/b': 'x' } }))
    expect(new AppState(path).forgottenFolders()).toEqual({ '/dev/a': 5 })
    writeFileSync(path, JSON.stringify({ forgottenFolders: 'nonsense' }))
    expect(new AppState(path).forgottenFolders()).toEqual({})
  })
})

describe('the recovery code nudge (pre-release review)', () => {
  it('asks once there are 3 chats, a week after Later, and never once the code is saved', () => {
    let now = 1000
    const state = new AppState(null, () => now)
    expect(state.recoveryNudge(2)).toBe(false)
    expect(state.recoveryNudge(3)).toBe(true)
    state.recoveryNudgeLater()
    now += RECOVERY_NUDGE_AGAIN_MS - 1
    expect(state.recoveryNudge(3)).toBe(false)
    now += 1
    expect(state.recoveryNudge(3)).toBe(true)
    state.setRecoveryCodeSaved(true)
    expect(state.recoveryNudge(10)).toBe(false)
  })
})
