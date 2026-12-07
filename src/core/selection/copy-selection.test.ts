import { describe, expect, it } from 'vitest'
import { copiedEmptySelection, copySelection, type SelectionClipboard } from './copy-selection'

/**
 * Chromium's custom clipboard data, laid out as it writes it (a Pickle): the payload's size, how
 * many entries, then each type and its value as a length and UTF-16 text, padded to 4 bytes.
 */
function chromiumCustomData(entries: Record<string, string>): Uint8Array {
  const parts: Uint8Array[] = []
  const string16 = (text: string): Uint8Array => {
    const bytes = new Uint8Array(4 + Math.ceil((text.length * 2) / 4) * 4)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, text.length, true)
    for (let i = 0; i < text.length; i++) view.setUint16(4 + i * 2, text.charCodeAt(i), true)
    return bytes
  }
  for (const [type, value] of Object.entries(entries)) parts.push(string16(type), string16(value))
  const size = 4 + parts.reduce((n, p) => n + p.byteLength, 0)
  const out = new Uint8Array(4 + size)
  const view = new DataView(out.buffer)
  view.setUint32(0, size, true)
  view.setUint32(4, Object.keys(entries).length, true)
  let at = 8
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

/**
 * A clipboard holding strings, and an app that copies `selection` (if any) when ⌘C is pressed,
 * its text landing after `delay` looks. `late`: it copies after the wait instead.
 */
function setup({
  board = ['ORIGINAL'],
  selection = 'picked',
  delay = 2,
  isPrivate = false,
  late = false,
  custom = new Uint8Array() as Uint8Array,
} = {}) {
  const state = { board: [...board], looks: 0, count: 7, writes: 0 }
  const clipboard: SelectionClipboard<string[]> = {
    save: async () => [...state.board],
    restore: async (saved) => {
      state.board = saved
      state.writes++
      state.count++
    },
    readText: async () => {
      if (++state.looks > delay) state.board = [selection]
      return state.board[0] ?? ''
    },
    isPrivate: async () => isPrivate,
  }
  const copies = !!selection && !late
  return {
    state,
    deps: {
      clipboard,
      pressCopy: async () => {
        if (copies) {
          state.board = []
          state.count++
        }
        return { changed: copies, count: state.count, webCustomData: custom }
      },
      changesAfter: async (count: number) => {
        if (late && selection) {
          state.board = [selection]
          state.count++
        }
        return state.count !== count
      },
      sleep: async () => {},
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('copySelection', () => {
  it('returns the copied text and puts back what was on the clipboard', async () => {
    const { state, deps } = setup()
    expect(await copySelection(deps)).toBe('picked')
    expect(state.board).toEqual(['ORIGINAL'])
  })

  it('gives null when nothing was copied, and leaves the clipboard alone', async () => {
    const { state, deps } = setup({ selection: '' })
    expect(await copySelection(deps)).toBeNull()
    await settle()
    expect(state.board).toEqual(['ORIGINAL'])
    expect(state.writes).toBe(0)
  })

  it('puts the clipboard back when the app copies after the wait', async () => {
    const { state, deps } = setup({ late: true })
    expect(await copySelection(deps)).toBeNull()
    await settle()
    expect(state.board).toEqual(['ORIGINAL'])
    expect(state.writes).toBe(1)
  })

  it('takes the copy even when it matches what was on the clipboard', async () => {
    const { deps } = setup({ board: ['same'], selection: 'same' })
    expect(await copySelection(deps)).toBe('same')
  })

  it('gives null for the line VS Code copies when nothing is selected', async () => {
    const custom = chromiumCustomData({
      'vscode-editor-data': JSON.stringify({ version: 1, isFromEmptySelection: true, mode: 'typescript' }),
    })
    const { state, deps } = setup({ selection: 'const line = 1\n', custom })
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

describe('copiedEmptySelection', () => {
  it('reads VS Code’s mark in Chromium’s custom data', () => {
    const data = (isFromEmptySelection: boolean) =>
      chromiumCustomData({ 'vscode-editor-data': JSON.stringify({ version: 1, isFromEmptySelection }) })
    expect(copiedEmptySelection(data(true))).toBe(true)
    expect(copiedEmptySelection(data(false))).toBe(false)
    expect(copiedEmptySelection(chromiumCustomData({ 'text/x-custom': 'hello' }))).toBe(false)
    expect(copiedEmptySelection(new Uint8Array())).toBe(false)
  })
})
