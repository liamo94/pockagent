import { describe, expect, it } from 'vitest'
import { removeServer, saveServer } from './config'

function vault() {
  const kept = new Map<string, string>()
  return {
    kept,
    secrets: {
      set: async (name: string, value: string) => void kept.set(name, value),
      remove: async (name: string) => void kept.delete(name),
    },
  }
}

const input = {
  name: 'GitHub',
  command: ' npx ',
  args: ['-y', 'server-github'],
  env: { GITHUB_TOKEN: 'ghp_secret', LOG_LEVEL: 'debug' } as Record<string, string | null>,
  cwd: '',
  enabled: true,
  type: 'stdio' as const,
  url: null,
  headers: {},
}

describe('saving MCP servers (9.6)', () => {
  it('adds one with an ID, its secrets in the Keychain and only their names in Settings', async () => {
    const { kept, secrets } = vault()
    const [server] = await saveServer([], input, secrets)
    expect(server).toEqual({
      id: 'github',
      name: 'GitHub',
      command: 'npx',
      args: ['-y', 'server-github'],
      env: { LOG_LEVEL: 'debug' },
      secretEnv: ['GITHUB_TOKEN'],
      cwd: null,
      enabled: true,
      type: 'stdio',
      url: null,
      headers: {},
      secretHeaders: [],
    })
    expect(kept.get('github:GITHUB_TOKEN')).toBe('ghp_secret')
  })

  it('keeps a hidden secret when it comes back without its value, and removes one dropped', async () => {
    const { kept, secrets } = vault()
    const added = await saveServer([], { ...input, env: { ...input.env, OTHER_TOKEN: 't' } }, secrets)
    const changed = await saveServer(
      added,
      { ...input, id: 'github', name: 'GitHub work', env: { GITHUB_TOKEN: null } },
      secrets,
    )
    expect(changed).toHaveLength(1)
    expect(changed[0]).toMatchObject({ id: 'github', name: 'GitHub work', secretEnv: ['GITHUB_TOKEN'], env: {} })
    expect([...kept.keys()]).toEqual(['github:GITHUB_TOKEN'])
    expect(await removeServer(changed, 'github', secrets)).toEqual([])
    expect(kept.size).toBe(0)
  })

  it('keeps a web server’s secret headers in the Keychain, and its sign-in until it moves (9.7)', async () => {
    const { kept, secrets } = vault()
    const web = {
      ...input,
      name: 'Linear',
      type: 'http' as const,
      command: '',
      url: 'https://mcp.linear.app/mcp',
      env: {},
      headers: { Authorization: 'Bearer abc', 'X-Team': 'eng' },
    }
    const [server] = await saveServer([], web, secrets)
    expect(server).toMatchObject({ id: 'linear', url: 'https://mcp.linear.app/mcp', headers: { 'X-Team': 'eng' } })
    expect(server!.secretHeaders).toEqual(['Authorization'])
    expect(kept.get('linear:header:Authorization')).toBe('Bearer abc')
    kept.set('linear:oauth', '{}')
    await saveServer([server!], { ...web, id: 'linear', headers: { Authorization: null } }, secrets)
    expect(kept.has('linear:oauth')).toBe(true)
    await saveServer([server!], { ...web, id: 'linear', url: 'https://other.example/mcp' }, secrets)
    expect(kept.has('linear:oauth')).toBe(false)
    await expect(saveServer([], { ...web, url: 'mcp.linear.app' }, secrets)).rejects.toThrow('https://')
  })

  it('needs a name and a command', async () => {
    const { secrets } = vault()
    await expect(saveServer([], { ...input, name: ' ' }, secrets)).rejects.toThrow('name')
    await expect(saveServer([], { ...input, command: '' }, secrets)).rejects.toThrow('program')
  })
})
