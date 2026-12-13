import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpServerConfig } from '@shared/mcp'
import { McpClient, McpError } from './client'
import { startDemoHttpServer, type DemoHttpOptions, type DemoHttpServer } from './fixtures/demo-http-server'
import { httpTransport, NEEDS_SIGN_IN, readEvents } from './http'
import { OAuth, type OAuthState } from './oauth'
import { McpServers } from './servers'

const open: (() => Promise<void>)[] = []
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()))
})

async function demo(options: DemoHttpOptions = {}): Promise<DemoHttpServer> {
  const server = await startDemoHttpServer(options)
  open.push(() => server.close())
  return server
}

async function connect(url: string, headers: Record<string, string> = {}) {
  const transport = httpTransport({ url, headers })
  const client = new McpClient(transport, { name: 'pockagent', version: '1' })
  open.push(() => client.close())
  await client.connect()
  return { client, transport }
}

describe('MCP over HTTP (9.7)', () => {
  it('speaks Streamable HTTP, keeping the session the server gave', async () => {
    const server = await demo()
    const { client, transport } = await connect(server.url)
    expect(transport.kind()).toBe('streamable-http')
    expect((await client.listTools()).map((t) => t.name)).toEqual(['echo', 'add'])
    expect(await client.callTool('add', { a: 2, b: 3 })).toMatchObject({ content: [{ text: '5' }] })
  })

  it('reads answers that come as an event stream', async () => {
    const server = await demo({ stream: true })
    const { client } = await connect(server.url)
    expect(await client.callTool('echo', { text: 'hi' })).toMatchObject({ content: [{ text: 'Echo: hi' }] })
  })

  it('falls back to the older HTTP+SSE transport when the server refuses a POST', async () => {
    const server = await demo({ legacy: true })
    const { client, transport } = await connect(server.url)
    expect(transport.kind()).toBe('sse')
    expect(await client.callTool('echo', { text: 'old' })).toMatchObject({ content: [{ text: 'Echo: old' }] })
    expect(server.seen).toContain('GET /mcp')
    expect(server.seen).toContain('POST /messages')
  })

  it('sends its headers, and says a refused key is a key to check, not a sign-in', async () => {
    const server = await demo({ apiKey: 'k1' })
    const { client } = await connect(server.url, { 'X-API-Key': 'k1' })
    expect(await client.callTool('echo', { text: 'keyed' })).toBeTruthy()
    await expect(connect(server.url, { 'X-API-Key': 'wrong' })).rejects.toThrow('check the key in its headers')
  })

  it('says it needs a sign-in when the server wants a bearer token', async () => {
    const server = await demo({ oauth: true })
    const error = await connect(server.url).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(McpError)
    expect((error as McpError).code).toBe(NEEDS_SIGN_IN)
  })

  it('reads server-sent events, data over several lines included', async () => {
    const text = 'event: endpoint\ndata: /messages\n\n: a comment\ndata: one\ndata: two\n\n'
    const body = new Response(text).body!
    const events = []
    for await (const event of readEvents(body)) events.push(event)
    expect(events).toEqual([
      { event: 'endpoint', data: '/messages' },
      { event: 'message', data: 'one\ntwo' },
    ])
  })
})

describe('signing in with OAuth (9.7)', () => {
  /** A server wanting a sign-in, and McpServers with a sign-in whose "browser" follows the redirect. */
  async function signedInSetup(options: DemoHttpOptions = {}) {
    const server = await demo({ oauth: true, ...options })
    const config: McpServerConfig = {
      id: 'web',
      name: 'Web',
      type: 'http',
      url: server.url,
      command: '',
      args: [],
      env: {},
      secretEnv: [],
      cwd: null,
      headers: {},
      secretHeaders: [],
      enabled: true,
    }
    let saved: OAuthState | null = null
    const browser = vi.fn((url: string) => void fetch(url).catch(() => {}))
    const mcp = new McpServers({
      configs: () => [config],
      secrets: async () => ({ env: {}, headers: {} }),
      onChange: () => {},
      auth: () =>
        new OAuth({
          serverUrl: server.url,
          serverName: 'Web',
          load: async () => saved,
          save: async (state) => void (saved = state),
          openBrowser: browser,
        }),
    })
    open.push(() => mcp.stopAll())
    return { server, mcp, browser, saved: () => saved }
  }

  it('waits for a sign-in, then registers, signs in with PKCE in the browser, and connects', async () => {
    const { server, mcp, browser, saved } = await signedInSetup()
    expect(await mcp.ensure(['web'])).toEqual([expect.objectContaining({ id: 'web', signIn: true })])
    expect(mcp.info()[0]).toMatchObject({ state: 'sign-in', signedIn: false })

    await mcp.signIn('web')
    const authorize = new URL(browser.mock.calls[0]![0])
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('resource')).toBe(server.url)
    expect(authorize.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    expect(authorize.searchParams.get('scope')).toBe('tools')
    expect(mcp.info()[0]).toMatchObject({ state: 'running', signedIn: true, transport: 'streamable-http' })
    expect(saved()?.tokens?.refreshToken).toMatch(/^r-/)
    const echo = mcp.tools().find((t) => t.name === 'mcp__web__echo')!
    expect(await echo.execute({ text: 'in' }, { signal: new AbortController().signal })).toBe('Echo: in')
  })

  it('renews a token that ran out with the refresh token, without asking', async () => {
    const { server, mcp } = await signedInSetup()
    await mcp.ensure(['web'])
    await mcp.signIn('web')
    server.expire()
    const add = mcp.tools().find((t) => t.name === 'mcp__web__add')!
    const signIn = vi.fn()
    expect(await add.execute({ a: 1, b: 2 }, { signal: new AbortController().signal, signIn })).toBe('3')
    expect(signIn).not.toHaveBeenCalled()
  })

  it('asks in the reply when the sign-in can’t be renewed, then tries the call again', async () => {
    const { server, mcp } = await signedInSetup()
    await mcp.ensure(['web'])
    await mcp.signIn('web')
    server.revoke()
    const echo = mcp.tools().find((t) => t.name === 'mcp__web__echo')!
    const signIn = vi.fn(async () => {
      await mcp.signIn('web')
      return true
    })
    expect(await echo.execute({ text: 'again' }, { signal: new AbortController().signal, signIn })).toBe('Echo: again')
    expect(signIn).toHaveBeenCalledWith({ id: 'web', name: 'Web' })
    // Skipping it fails the call, saying why.
    server.revoke()
    await expect(
      echo.execute({ text: 'no' }, { signal: new AbortController().signal, signIn: async () => false }),
    ).rejects.toThrow('You aren’t signed in to Web')
  })

  it('signs out, keeping the registration for next time', async () => {
    const { mcp, saved } = await signedInSetup()
    await mcp.ensure(['web'])
    await mcp.signIn('web')
    await mcp.signOut('web')
    expect(saved()).toMatchObject({ client: { clientId: 'client-1' } })
    expect(saved()?.tokens).toBeUndefined()
    expect(await mcp.ensure(['web'])).toEqual([expect.objectContaining({ signIn: true })])
  })
})
