import { describe, expect, it } from 'vitest'
import type { AutomationAccess } from '@shared/came-from'
import type { HelperLine, RunHelper } from './ai/harness/helper/helper'
import { automationAccess, cameFrom, type CameFromMac } from './came-from'

/** A Mac in front of which is `app`, where macOS says `access`, and which counts what was read. */
function mac(
  app: { name: string; bundleId: string } | null,
  access: AutomationAccess = 'allowed',
  over: Partial<CameFromMac> = {},
) {
  const read: string[] = []
  const fake: CameFromMac = {
    app: async () => app,
    access: async () => access,
    tab: async (id) => {
      read.push(`tab ${id}`)
      return { url: 'https://example.com/post', title: 'How we ship', private: false }
    },
    finderSelection: async () => {
      read.push('finder')
      return ['/Users/me/a.pdf', '/Users/me/notes']
    },
    ...over,
  }
  return { fake, read }
}

const chrome = { name: 'Google Chrome', bundleId: 'com.google.Chrome' }
const finder = { name: 'Finder', bundleId: 'com.apple.finder' }

describe('where you came from (10.1)', () => {
  it('offers a browser’s tab, by the browser’s short name', async () => {
    const { fake } = mac(chrome)
    expect(await cameFrom(fake)).toEqual({
      app: { name: 'Chrome', bundleId: 'com.google.Chrome' },
      tab: { url: 'https://example.com/post', title: 'How we ship' },
    })
  })

  it('never asks macOS by itself: until it may, it offers to', async () => {
    const asking = mac(chrome, 'ask')
    expect(await cameFrom(asking.fake)).toEqual({ app: { name: 'Chrome', bundleId: 'com.google.Chrome' }, tab: 'ask' })
    expect(asking.read).toEqual([])
    // You clicked "Show its tab": now macOS may ask.
    expect((await cameFrom(asking.fake, { asking: true }))?.tab).toMatchObject({ title: 'How we ship' })
    expect(asking.read).toEqual(['tab com.google.Chrome'])
    // Turned down in System Settings: just the browser's name.
    expect(await cameFrom(mac(chrome, 'denied').fake)).toEqual({
      app: { name: 'Chrome', bundleId: 'com.google.Chrome' },
    })
  })

  it('offers a tab only when its page could be fetched (Review 1)', async () => {
    const tabAt = (url: string) =>
      mac(chrome, 'allowed', { tab: async () => ({ url, title: 'x', private: false }) }).fake
    expect((await cameFrom(tabAt('chrome://newtab/')))?.tab).toBeUndefined()
    expect((await cameFrom(tabAt('file:///Users/me/a.html')))?.tab).toBeUndefined()
    // Local-only mode: only pages on your network.
    const localOnly = { reachable: (url: string) => url.startsWith('http://192.168.') }
    expect((await cameFrom(tabAt('https://example.com/'), localOnly))?.tab).toBeUndefined()
    expect((await cameFrom(tabAt('http://192.168.1.2/'), localOnly))?.tab).toMatchObject({ url: 'http://192.168.1.2/' })
  })

  it('offers nothing at all from a private window', async () => {
    const { fake } = mac(chrome, 'allowed', { tab: async () => ({ url: 'https://x.test', title: 'x', private: true }) })
    expect(await cameFrom(fake)).toBeNull()
  })

  it('offers Finder’s selection, or nothing when none', async () => {
    expect(await cameFrom(mac(finder).fake)).toEqual({ app: finder, files: ['/Users/me/a.pdf', '/Users/me/notes'] })
    expect(await cameFrom(mac(finder, 'ask').fake)).toEqual({ app: finder, files: 'ask' })
    expect(await cameFrom(mac(finder, 'allowed', { finderSelection: async () => [] }).fake)).toBeNull()
    expect(await cameFrom(mac(finder, 'denied').fake)).toBeNull()
  })

  it('offers any other app by its name, without asking it anything', async () => {
    const { fake, read } = mac({ name: 'Xcode', bundleId: 'com.apple.dt.Xcode' }, 'ask')
    expect(await cameFrom(fake)).toEqual({ app: { name: 'Xcode', bundleId: 'com.apple.dt.Xcode' } })
    expect(read).toEqual([])
    expect(await cameFrom(mac(null).fake)).toBeNull()
  })

  it('reads macOS’s answer from the helper', async () => {
    const saying = (access: string): RunHelper =>
      async function* () {
        yield { type: 'automation', access } as HelperLine
      }
    expect(await automationAccess(saying('allowed'), 'com.apple.Safari')).toBe('allowed')
    expect(await automationAccess(saying('denied'), 'com.apple.Safari')).toBe('denied')
    expect(await automationAccess(saying('not-running'), 'com.apple.Safari')).toBe('ask')
  })
})
