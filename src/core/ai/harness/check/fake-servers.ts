import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'

/**
 * Stand-ins for the model servers, for the harness check (12.6): the real `claude` and `codex` talk
 * to these on 127.0.0.1 instead of Anthropic's and OpenAI's, so a check sends nothing and costs
 * nothing, and every request they make is kept to look at. A proxy that refuses everything else
 * catches anything they try to reach on their own.
 */

/** One request a harness sent. */
export interface Sent {
  method: string
  path: string
  headers: IncomingMessage['headers']
  body: unknown
}

/** What a fake server answers a model request with: the next of its scripted replies. */
export type Reply = (sent: Sent, res: ServerResponse) => void

export interface FakeServer {
  url: string
  sent: Sent[]
  close(): Promise<void>
}

const readBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve) => {
    let text = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => (text += chunk))
    req.on('end', () => {
      try {
        resolve(text ? JSON.parse(text) : undefined)
      } catch {
        resolve(text)
      }
    })
  })

function listen(handle: (req: IncomingMessage, res: ServerResponse) => void): Promise<{
  url: string
  close(): Promise<void>
  onConnect(listener: (req: IncomingMessage, socket: Socket) => void): void
}> {
  const server = createServer(handle)
  const sockets = new Set<Socket>()
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy()
            server.close(() => done())
          }),
        onConnect: (listener) => server.on('connect', listener),
      }),
    ),
  )
}

/**
 * A model server: each request is kept, and one the model would answer (`isTurn`) gets the next of
 * `replies`; anything else (a model list, a token count) gets a 404.
 */
export async function fakeServer(isTurn: (sent: Sent) => boolean, replies: Reply[]): Promise<FakeServer> {
  const sent: Sent[] = []
  let next = 0
  const server = await listen(async (req, res) => {
    const request = {
      method: req.method ?? 'GET',
      path: req.url ?? '/',
      headers: req.headers,
      body: await readBody(req),
    }
    sent.push(request)
    if (isTurn(request) && next < replies.length) return replies[next++]!(request, res)
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"message":"Not here."}}')
  })
  return { url: server.url, sent, close: server.close }
}

/** Server-sent events, as both APIs stream them: each `[event, data]` in turn, then the end. */
export function streamEvents(res: ServerResponse, events: [string, unknown][]): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  res.end()
}

/** A proxy that refuses every connection and keeps where each was going. */
export interface NoNetwork {
  url: string
  /** The hosts something tried to reach, as `host:port`. */
  tried: string[]
  close(): Promise<void>
}

export async function noNetwork(): Promise<NoNetwork> {
  const tried: string[] = []
  const proxy = await listen((req, res) => {
    // A plain http:// request through the proxy carries its whole address.
    tried.push(new URL(req.url ?? '/', 'http://unknown').host)
    res.writeHead(403).end()
  })
  proxy.onConnect((req, socket) => {
    tried.push(req.url ?? 'unknown')
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  return { url: proxy.url, tried, close: proxy.close }
}
