// A small MCP server on the web, for pockagent's tests and for trying 9.7 in development. It speaks
// Streamable HTTP (answering in JSON or as an event stream) or the older HTTP+SSE transport, and
// can want an API key header or an OAuth sign-in, with its own sign-in service (protected resource
// metadata, authorization server metadata, registration, authorize, token) on the same port.
//
// Run it with `node src/core/ai/mcp/fixtures/demo-http-server.ts [--oauth] [--legacy] [--key=…]`
// (Node strips the types) and add the address it prints in Settings → MCP servers.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

export interface DemoHttpOptions {
  /** The older HTTP+SSE transport, rather than Streamable HTTP. */
  legacy?: boolean
  /** Streamable HTTP answers as an event stream rather than JSON. */
  stream?: boolean
  /** Wants an OAuth sign-in. */
  oauth?: boolean
  /** Wants this in an `X-API-Key` header. */
  apiKey?: string
  /** How long an access token lasts, in seconds. */
  tokenLifetime?: number
  port?: number
}

export interface DemoHttpServer {
  /** The MCP address. */
  url: string
  /** Every request it got, as "METHOD /path". */
  seen: string[]
  /** Forgets every token, refresh tokens too, so the next request needs a new sign-in. */
  revoke(): void
  /** Makes access tokens stop working, but not refresh tokens. */
  expire(): void
  close(): Promise<void>
}

type Message = { jsonrpc: '2.0'; id?: number | string; method?: string; params?: Record<string, unknown> }

const TOOLS = [
  {
    name: 'echo',
    description: 'Says the text back.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'add',
    description: 'Adds two numbers.',
    inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] },
  },
]

export async function startDemoHttpServer(options: DemoHttpOptions = {}): Promise<DemoHttpServer> {
  const seen: string[] = []
  const clients = new Map<string, string[]>()
  const codes = new Map<string, { challenge: string; redirectUri: string; resource: string }>()
  let access = new Set<string>()
  let refresh = new Set<string>()
  let streams: ServerResponse[] = []
  let origin = ''

  const answer = (message: Message): Message | null => {
    if (message.id === undefined) return null
    const reply = (result: unknown): Message & { result: unknown } => ({ jsonrpc: '2.0', id: message.id, result })
    switch (message.method) {
      case 'initialize':
        return reply({
          protocolVersion: options.legacy ? '2024-11-05' : (message.params?.protocolVersion ?? '2025-06-18'),
          capabilities: { tools: {} },
          serverInfo: { name: 'demo-http', version: '1.0.0' },
        })
      case 'tools/list':
        return reply({ tools: TOOLS })
      case 'tools/call': {
        const args = (message.params?.arguments ?? {}) as { text?: string; a?: number; b?: number }
        const text = message.params?.name === 'add' ? String((args.a ?? 0) + (args.b ?? 0)) : `Echo: ${args.text}`
        return reply({ content: [{ type: 'text', text }] })
      }
      case 'ping':
        return reply({})
    }
    return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `No ${message.method}` } } as Message
  }

  const read = (req: IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => resolve(body))
    })
  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void =>
    void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))

  /** Whether the request may reach the MCP address; answers 401 if not. */
  const allowed = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (options.apiKey && req.headers['x-api-key'] !== options.apiKey) {
      json(res, 401, { error: 'A key is needed.' })
      return false
    }
    if (!options.oauth) return true
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (token && access.has(token)) return true
    res
      .writeHead(401, {
        'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="tools"`,
      })
      .end()
    return false
  }

  const tokens = (): Record<string, unknown> => {
    const accessToken = `a-${randomBytes(6).toString('hex')}`
    const refreshToken = `r-${randomBytes(6).toString('hex')}`
    access.add(accessToken)
    refresh.add(refreshToken)
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      refresh_token: refreshToken,
      ...(options.tokenLifetime && { expires_in: options.tokenLifetime }),
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', origin)
    seen.push(`${req.method} ${url.pathname}`)

    // The sign-in service.
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp' && options.oauth) {
      return json(res, 200, {
        resource: `${origin}/mcp`,
        authorization_servers: [`${origin}/auth`],
        scopes_supported: ['tools'],
      })
    }
    if (url.pathname === '/.well-known/oauth-authorization-server/auth' && options.oauth) {
      return json(res, 200, {
        issuer: `${origin}/auth`,
        authorization_endpoint: `${origin}/auth/authorize`,
        token_endpoint: `${origin}/auth/token`,
        registration_endpoint: `${origin}/auth/register`,
        code_challenge_methods_supported: ['S256'],
      })
    }
    if (url.pathname === '/auth/register' && req.method === 'POST') {
      const body = JSON.parse(await read(req)) as { redirect_uris: string[] }
      const id = `client-${clients.size + 1}`
      clients.set(id, body.redirect_uris)
      return json(res, 201, { client_id: id, redirect_uris: body.redirect_uris, token_endpoint_auth_method: 'none' })
    }
    if (url.pathname === '/auth/authorize') {
      // Signs you in at once, as if you'd clicked Allow, and sends the browser back with a code.
      const q = url.searchParams
      const redirectUri = q.get('redirect_uri') ?? ''
      if (!clients.get(q.get('client_id') ?? '')?.includes(redirectUri) || q.get('code_challenge_method') !== 'S256') {
        return json(res, 400, { error: 'invalid_request' })
      }
      const code = randomBytes(8).toString('hex')
      codes.set(code, { challenge: q.get('code_challenge') ?? '', redirectUri, resource: q.get('resource') ?? '' })
      const back = new URL(redirectUri)
      back.searchParams.set('code', code)
      back.searchParams.set('state', q.get('state') ?? '')
      return void res.writeHead(302, { location: back.href }).end()
    }
    if (url.pathname === '/auth/token' && req.method === 'POST') {
      const form = new URLSearchParams(await read(req))
      if (form.get('grant_type') === 'authorization_code') {
        const code = codes.get(form.get('code') ?? '')
        codes.delete(form.get('code') ?? '')
        const verified =
          code &&
          code.redirectUri === form.get('redirect_uri') &&
          code.resource === form.get('resource') &&
          createHash('sha256')
            .update(form.get('code_verifier') ?? '')
            .digest('base64url') === code.challenge
        return verified ? json(res, 200, tokens()) : json(res, 400, { error: 'invalid_grant' })
      }
      if (form.get('grant_type') === 'refresh_token' && refresh.delete(form.get('refresh_token') ?? '')) {
        return json(res, 200, tokens())
      }
      return json(res, 400, { error: 'invalid_grant', error_description: 'That refresh token isn’t valid.' })
    }

    // The older transport: an event stream from GET, and messages POSTed where it says.
    if (options.legacy) {
      if (url.pathname === '/mcp' && req.method === 'GET') {
        if (!allowed(req, res)) return
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        res.write(`event: endpoint\ndata: /messages?session=1\n\n`)
        streams.push(res)
        return
      }
      if (url.pathname === '/messages' && req.method === 'POST') {
        if (!allowed(req, res)) return
        const reply = answer(JSON.parse(await read(req)) as Message)
        res.writeHead(202).end()
        if (reply) for (const stream of streams) stream.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`)
        return
      }
      return void res.writeHead(405).end()
    }

    // Streamable HTTP.
    if (url.pathname !== '/mcp') return void res.writeHead(404).end()
    if (req.method === 'GET') return void res.writeHead(405).end()
    if (req.method === 'DELETE') return void res.writeHead(200).end()
    if (!allowed(req, res)) return
    const message = JSON.parse(await read(req)) as Message
    if (message.method !== 'initialize' && req.headers['mcp-session-id'] !== 'session-1') {
      return json(res, 400, { error: 'No session.' })
    }
    const reply = answer(message)
    const session: Record<string, string> = message.method === 'initialize' ? { 'mcp-session-id': 'session-1' } : {}
    if (!reply) return void res.writeHead(202, session).end()
    if (options.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream', ...session })
      res.end(`event: message\ndata: ${JSON.stringify(reply)}\n\n`)
    } else json(res, 200, reply, session)
  })

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  return {
    url: `${origin}/mcp`,
    seen,
    revoke: () => {
      access = new Set()
      refresh = new Set()
    },
    expire: () => {
      access = new Set()
    },
    close: () =>
      new Promise((resolve) => {
        for (const stream of streams) stream.end()
        streams = []
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

// Run on its own: prints the address to add in Settings.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flag = (name: string): string | undefined =>
    process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))?.split('=')[1] ??
    (process.argv.includes(`--${name}`) ? '' : undefined)
  const demo = await startDemoHttpServer({
    oauth: flag('oauth') !== undefined,
    legacy: flag('legacy') !== undefined,
    stream: flag('stream') !== undefined,
    ...(flag('key') ? { apiKey: flag('key') } : {}),
    ...(flag('port') ? { port: Number(flag('port')) } : {}),
  })
  process.stdout.write(`${demo.url}\n`)
}
