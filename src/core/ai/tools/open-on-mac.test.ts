import { describe, expect, it } from 'vitest'
import { openTools } from './open-on-mac'

const signal = new AbortController().signal

function setup(localOnly = false) {
  const opened: string[] = []
  const [link, app] = openTools({
    openLink: async (url) => void opened.push(url),
    openApp: async (name) => void opened.push(`app:${name}`),
    localOnly: () => localOnly,
  })
  return { link: link!, app: app!, opened }
}

describe('opening a link or an app (9.10)', () => {
  it('asks first, per site for a link and per app, and only opens real links and app names', async () => {
    const { link, app, opened } = setup()
    expect(link.needsApproval && app.needsApproval).toBe(true)
    expect(link.scope!({ url: 'https://docs.example.com/a?q=1' })).toBe('docs.example.com')
    expect(() => link.scope!({ url: 'file:///etc/passwd' })).toThrow(/http/)
    await link.execute({ url: 'https://example.com/' }, { signal })
    expect(app.scope!({ name: 'Notes.app' })).toBe('Notes')
    expect(() => app.scope!({ name: '/Applications/Utilities/Terminal.app' })).toThrow(/name/)
    expect(() => app.scope!({ name: '-n Safari' })).toThrow(/name/)
    await app.execute({ name: 'Visual Studio Code' }, { signal })
    expect(opened).toEqual(['https://example.com/', 'app:Visual Studio Code'])
  })

  it('opens only links on your own network in local-only mode', async () => {
    const { link } = setup(true)
    expect(() => link.scope!({ url: 'https://example.com' })).toThrow(/Local only|local/i)
    expect(link.scope!({ url: 'http://192.168.1.5:8080/' })).toBeTruthy()
  })
})
