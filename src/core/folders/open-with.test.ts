import { describe, expect, it } from 'vitest'
import { openWith, TEXTEDIT } from './open-with'

const file = (path: string, more: Partial<Parameters<typeof openWith>[0]> = {}) =>
  openWith({ path, mode: 0o644, dir: false, editor: null, installedEditors: ['com.microsoft.VSCode'], ...more })

describe('openWith', () => {
  it('uses the editor Settings picks for anything, scripts too', () => {
    expect(file('/r/build.command', { editor: 'dev.zed.Zed', mode: 0o755 })).toEqual({ app: 'dev.zed.Zed' })
  })

  it('opens documents in their own app with Default app', () => {
    for (const name of ['notes.md', 'report.PDF', 'photo.heic', 'budget.xlsx', 'a.txt'])
      expect(file(`/r/${name}`), name).toBe('default-app')
  })

  it('sends code and anything that could run to an editor instead', () => {
    for (const name of [
      'app.ts',
      'tool.py',
      'run.command',
      'x.terminal',
      'go.webloc',
      'f.fileloc',
      'Makefile',
      'script',
    ])
      expect(file(`/r/${name}`), name).toEqual({ app: 'com.microsoft.VSCode' })
  })

  it('never opens an executable in its default app, whatever its name', () => {
    expect(file('/r/notes.txt', { mode: 0o755 })).toEqual({ app: 'com.microsoft.VSCode' })
  })

  it('falls back to TextEdit with no editor installed', () => {
    expect(file('/r/tool.py', { installedEditors: [] })).toEqual({ app: TEXTEDIT })
  })

  it('shows a folder or an app in Finder', () => {
    expect(file('/Applications/Thing.app', { dir: true })).toBe('reveal')
  })
})
