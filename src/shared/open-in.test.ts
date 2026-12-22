import { describe, expect, it } from 'vitest'
import { openInApp, openInMatches, OPEN_IN_APPS, opensWithOpen, warpUrl } from './open-in'

const app = (id: string) => openInApp(id)!
const matching = (query: string) => OPEN_IN_APPS.filter((a) => openInMatches(query, a)).map((a) => a.id)

describe('openInMatches', () => {
  it('finds the app a search names, with or without "open in"', () => {
    expect(matching('open in vs')).toEqual(['vscode'])
    expect(matching('open in vscode')).toEqual(['vscode'])
    expect(matching('zed')).toEqual(['zed'])
    expect(matching('open zed')).toEqual(['zed'])
    expect(matching('open folder in sublime')).toEqual(['sublime'])
    expect(matching('reveal')).toEqual(['finder'])
  })

  it('finds every terminal for "terminal"', () => {
    expect(matching('open in terminal')).toEqual(['terminal', 'iterm', 'ghostty', 'warp'])
  })

  it('lists nothing until the search names an app', () => {
    expect(matching('open')).toEqual([])
    expect(matching('open in')).toEqual([])
    expect(matching('open in:')).toEqual([])
    expect(matching('')).toEqual([])
  })

  it('wants each word at the start of one, not letters inside', () => {
    expect(openInMatches('ode', app('vscode'))).toBe(false)
    expect(openInMatches('open in xyz', app('vscode'))).toBe(false)
    expect(matching('code')).toEqual(['vscode'])
  })
})

describe('opensWithOpen', () => {
  it('says the search starts with "open"', () => {
    expect(opensWithOpen('open in vs')).toBe(true)
    expect(opensWithOpen('  Open zed')).toBe(true)
    expect(opensWithOpen('opener')).toBe(false)
    expect(opensWithOpen('code')).toBe(false)
  })
})

describe('warpUrl', () => {
  it('opens a new tab in the folder', () => {
    expect(warpUrl('/Users/me/my app')).toBe('warp://action/new_tab?path=%2FUsers%2Fme%2Fmy%20app')
  })
})
