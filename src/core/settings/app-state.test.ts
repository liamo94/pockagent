import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppState } from './app-state'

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

  it('ignores what isn’t a path with a time in state.json', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-test-')), 'state.json')
    writeFileSync(path, JSON.stringify({ forgottenFolders: { '/dev/a': 5, '/dev/b': 'x' } }))
    expect(new AppState(path).forgottenFolders()).toEqual({ '/dev/a': 5 })
    writeFileSync(path, JSON.stringify({ forgottenFolders: 'nonsense' }))
    expect(new AppState(path).forgottenFolders()).toEqual({})
  })
})
