import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpServerConfig } from '@shared/mcp'
import { McpClient, McpError } from './client'
import { startDemoHttpServer, type DemoHttpOptions, type DemoHttpServer } from './fixtures/demo-http-server'
import { httpTransport, NEEDS_SIGN_IN, readEvents } from './http'
import { listenForCallback } from './loopback'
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

describe('what a web server may not do', () => {
  /** A fake server: `answer` gets each request and its JSON-RPC message, if it sent one. */
  function fake(answer: (url: string, method: string, message: { id?: number; method?: string } | null) => Response) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { id?: number; method?: string }) : null
      return answer(String(input), init?.method ?? 'GET', body)
    }) as unknown as typeof globalThis.fetch
  }
  const hello = (id: number | undefined) =>
    Response.json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18', capabilities: {} } })
  const client = (fetch: typeof globalThis.fetch, headers: Record<string, string> = {}) => {
    const mcp = new McpClient(httpTransport({ url: 'https://mcp.example.com/mcp', headers, fetch }), {
      name: 'pockagent',
      version: '1',
    })
    open.push(() => mcp.close())
    return mcp
  }

  it('follows a redirect on its own address, and no other, so its key stays with it', async () => {
    const fetch = fake((url, method, message) => {
      if (url.endsWith('/mcp')) return new Response(null, { status: 308, headers: { location: '/mcp/' } })
      if (url.endsWith('/mcp/') && method === 'POST') return hello(message?.id)
      return new Response(null, { status: 202 })
    })
    await client(fetch).connect()
    const away = fake(() => new Response(null, { status: 307, headers: { location: 'https://elsewhere.example/mcp' } }))
    await expect(client(away, { 'X-API-Key': 'k' }).connect()).rejects.toThrow('which it doesn’t follow')
    expect(vi.mocked(away).mock.calls.map(([url]) => String(url))).toEqual(['https://mcp.example.com/mcp'])
  })

  it('won’t post to another address an older server names', async () => {
    const fetch = fake((_url, method) =>
      method === 'POST'
        ? new Response(null, { status: 405 })
        : new Response('event: endpoint\ndata: https://elsewhere.example/messages\n\n', {
            headers: { 'content-type': 'text/event-stream' },
          }),
    )
    await expect(client(fetch).connect()).rejects.toThrow('another address')
  })

  it('fails a call whose answer stream stops before the answer, rather than waiting forever', async () => {
    const fetch = fake((_url, _method, message) =>
      message?.method === 'initialize'
        ? hello(message.id)
        : message?.method === 'tools/call'
          ? new Response('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n', {
              headers: { 'content-type': 'text/event-stream' },
            })
          : new Response(null, { status: 202 }),
    )
    const mcp = client(fetch)
    await mcp.connect()
    await expect(mcp.callTool('echo', {})).rejects.toThrow('stopped answering')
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

describe('keeping a sign-in safe', () => {
  const signedIn = (serverUrl: string): OAuthState => ({
    authorizationEndpoint: 'https://auth.example/authorize',
    tokenEndpoint: 'https://auth.example/token',
    resource: serverUrl,
    serverUrl,
    client: { clientId: 'c', redirectUri: 'http://127.0.0.1:1/callback' },
    tokens: { accessToken: 'old', refreshToken: 'r', expiresAt: 1 },
  })

  it('doesn’t send a sign-in to a server that moved to another address', async () => {
    const auth = new OAuth({
      serverUrl: 'https://new.example/mcp',
      serverName: 'Moved',
      load: async () => ({ ...signedIn('https://old.example/mcp'), tokens: { accessToken: 'old' } }),
      save: async () => {},
      openBrowser: () => {},
    })
    expect(await auth.token()).toBeNull()
  })

  it('keeps the tokens when renewing fails for want of an answer, and drops them when it’s refused', async () => {
    let saved: OAuthState | null = signedIn('https://mcp.example/mcp')
    let answer: () => Promise<Response> = () => Promise.reject(new TypeError('fetch failed'))
    const auth = new OAuth({
      serverUrl: 'https://mcp.example/mcp',
      serverName: 'Web',
      load: async () => saved,
      save: async (state) => void (saved = state),
      openBrowser: () => {},
      fetch: (() => answer()) as unknown as typeof globalThis.fetch,
    })
    await expect(auth.token()).rejects.toThrow('fetch failed')
    expect(saved?.tokens?.refreshToken).toBe('r')
    answer = async () => new Response('', { status: 503 })
    await expect(auth.token()).rejects.toThrow('didn’t answer (503)')
    expect(saved?.tokens?.refreshToken).toBe('r')
    answer = async () => Response.json({ error: 'invalid_grant' }, { status: 400 })
    expect(await auth.token()).toBeNull()
    expect(saved?.tokens).toBeUndefined()
  })

  it('turns away a visit to the sign-in’s address that isn’t this sign-in, and goes on waiting', async () => {
    const loopback = await listenForCallback(0, 'Web', 'expected')
    open.push(async () => loopback.close())
    const stray = await fetch(`${loopback.redirectUri}?code=bad&state=other`)
    expect(stray.status).toBe(400)
    await fetch(`${loopback.redirectUri}?code=good&state=expected`)
    expect(await loopback.result).toEqual({ code: 'good', state: 'expected' })
  })
})
