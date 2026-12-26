import { describe, expect, it } from 'vitest'
import { openAtLine } from './open-at-line'

describe('openAtLine', () => {
  it('runs VS Code’s and its forks’ own command with --goto, not their file link, which asks first', () => {
    expect(openAtLine('com.microsoft.VSCode', '/Users/me/My App/a.ts', 42, 7)).toEqual({
      inApp: 'Contents/Resources/app/bin/code',
      args: ['--goto', '/Users/me/My App/a.ts:42:7'],
    })
    expect(openAtLine('com.microsoft.VSCodeInsiders', '/a.ts', 3, null)).toEqual({
      inApp: 'Contents/Resources/app/bin/code-insiders',
      args: ['--goto', '/a.ts:3:1'],
    })
    expect(openAtLine('com.todesktop.230313mzl4w4u92', '/a.ts', 3, null)).toEqual({
      inApp: 'Contents/Resources/app/bin/cursor',
      args: ['--goto', '/a.ts:3:1'],
    })
    expect(openAtLine('com.exafunction.windsurf', '/a.ts', 3, null)).toEqual({
      inApp: 'Contents/Resources/app/bin/windsurf',
      args: ['--goto', '/a.ts:3:1'],
    })
  })

  it('gives Zed its file link', () => {
    expect(openAtLine('dev.zed.Zed', '/a#b.ts', 3, null)).toEqual({ url: 'zed://file/a%23b.ts:3:1' })
  })

  it('runs Sublime Text’s own command, and Xcode’s', () => {
    expect(openAtLine('com.sublimetext.4', '/a b.ts', 3, 2)).toEqual({
      inApp: 'Contents/SharedSupport/bin/subl',
      args: ['/a b.ts:3:2'],
    })
    expect(openAtLine('com.apple.dt.Xcode', '/a.swift', 9, null)).toEqual({
      file: '/usr/bin/xed',
      args: ['--line', '9', '/a.swift'],
    })
  })

  it('has no way for TextEdit', () => {
    expect(openAtLine('com.apple.TextEdit', '/a.txt', 1, null)).toBeNull()
  })
})
