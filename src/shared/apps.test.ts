import { describe, expect, it } from 'vitest'
import { parseInstalledApps } from './apps'

describe('parseInstalledApps (10.2)', () => {
  it('reads Spotlight’s lines, by name, without apps inside apps', () => {
    const listing = [
      '/Applications/Xcode.app   kMDItemCFBundleIdentifier = com.apple.dt.Xcode   kMDItemDisplayName = Xcode',
      '/Applications/Xcode.app/Contents/Developer/Applications/Simulator.app   kMDItemCFBundleIdentifier = com.apple.iphonesimulator   kMDItemDisplayName = Simulator',
      '/System/Applications/Notes.app   kMDItemCFBundleIdentifier = com.apple.Notes   kMDItemDisplayName = Notes.app',
      '/Applications/Odd.app   kMDItemCFBundleIdentifier = (null)   kMDItemDisplayName = Odd',
      '/Applications/Google Chrome.app   kMDItemCFBundleIdentifier = com.google.Chrome   kMDItemDisplayName = Google Chrome',
      '',
    ].join('\n')
    expect(parseInstalledApps(listing)).toEqual([
      { bundleId: 'com.google.Chrome', name: 'Google Chrome' },
      { bundleId: 'com.apple.Notes', name: 'Notes' },
      { bundleId: 'com.apple.dt.Xcode', name: 'Xcode' },
    ])
  })
})
