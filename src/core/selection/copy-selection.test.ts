import { describe, expect, it } from 'vitest'
import { copySelection, type SelectionClipboard } from './copy-selection'

/** A clipboard holding strings, and an app that copies `selection` (if any) after `delay` looks. */
function setup({ board = ['ORIGINAL'], selection = 'picked', delay = 2, isPrivate = false } = {}) {
  const state = { board: [...board], looks: 0 }
  const clipboard: SelectionClipboard<string[]> = {
    save: async () => [...state.board],
    restore: async (saved) => void (state.board = saved),
    clear: () => void (state.board = []),
    readText: async () => {
      if (selection && ++state.looks > delay) state.board = [selection]
      return state.board[0] ?? ''
    },
    isPrivate: async () => isPrivate,
  }
  return { state, deps: { clipboard, pressCopy: async () => {}, sleep: async () => {} } }
}

describe('copySelection', () => {
  it('returns the copied text and puts back what was on the clipboard', async () => {
    const { state, deps } = setup()
    expect(await copySelection(deps)).toBe('picked')
    expect(state.board).toEqual(['ORIGINAL'])
  })

  it('gives null when nothing was selected, and still puts the clipboard back', async () => {
    const { state, deps } = setup({ selection: '' })
    expect(await copySelection(deps)).toBeNull()
    expect(state.board).toEqual(['ORIGINAL'])
  })

  it('leaves an empty clipboard empty', async () => {
    const { state, deps } = setup({ board: [] })
    expect(await copySelection(deps)).toBe('picked')
    expect(state.board).toEqual([])
  })

  it('won’t copy over a password, so the password manager can still clear it', async () => {
    const { state, deps } = setup({ isPrivate: true })
    await expect(copySelection(deps)).rejects.toThrow(/password/)
    expect(state.board).toEqual(['ORIGINAL'])
    expect(state.looks).toBe(0)
  })

  it('puts the clipboard back when pressing ⌘C fails', async () => {
    const { state, deps } = setup()
    const failing = { ...deps, pressCopy: () => Promise.reject(new Error('osascript failed')) }
    await expect(copySelection(failing)).rejects.toThrow('osascript failed')
    expect(state.board).toEqual(['ORIGINAL'])
  })
})
