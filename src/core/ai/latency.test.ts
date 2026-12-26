import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getGlobalDispatcher, setGlobalDispatcher } from 'undici'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ConnectionTiming } from '@shared/types'
import { keepConnectionsOpen, timeConnection, warmConnection } from './latency'

/** A server on this Mac that counts the connections and requests it gets. */
async function server(): Promise<{
  url: string
  connections: () => number
  requests: () => number
  close: () => void
}> {
  let connections = 0
  let requests = 0
  const http: Server = createServer((_request, response) => {
    requests++
    response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"no key"}')
  })
  // Keeps connections and says nothing of how long, as the providers do, so the client decides.
  http.keepAliveTimeout = 0
  http.on('connection', () => connections++)
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const { port } = http.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/v1/models`,
    connections: () => connections,
    requests: () => requests,
    close: () => http.close(),
  }
}

/** A finished connection goes back to the pool a moment after its answer is read. */
const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const servers: { close: () => void }[] = []
const started = async (): ReturnType<typeof server> => {
  const s = await server()
  servers.push(s)
  return s
}

// The worker runs other files after this one (vitest.config.ts), so they get Node's own back.
const before = getGlobalDispatcher()
beforeAll(() => keepConnectionsOpen())
afterAll(() => setGlobalDispatcher(before))
afterEach(() => {
  for (const s of servers.splice(0)) s.close()
})

describe('warmConnection', () => {
  it('leaves a connection open that the next request uses', async () => {
    const s = await started()
    await warmConnection(s.url)
    expect(s.connections()).toBe(1)
    await settle()
    await (await fetch(s.url)).arrayBuffer()
    expect(s.requests()).toBe(2)
    expect(s.connections()).toBe(1)
  })

  it('keeps it open past the 4 s Node gives it', { timeout: 10_000 }, async () => {
    const s = await started()
    await warmConnection(s.url)
    await settle(4500)
    await (await fetch(s.url)).arrayBuffer()
    expect(s.connections()).toBe(1)
  })

  it('does nothing while a connection to the host is still open', async () => {
    const s = await started()
    await warmConnection(s.url)
    await warmConnection(s.url)
    expect(s.requests()).toBe(1)
  })

  it('never throws, offline or refused', async () => {
    await expect(warmConnection('http://127.0.0.1:9/')).resolves.toBeUndefined()
  })
})

describe('timeConnection', () => {
  it('says how long connecting took, then that the next request found one open', async () => {
    const s = await started()
    const first: ConnectionTiming = {}
    await timeConnection(first, async () => (await fetch(s.url)).arrayBuffer())
    expect(first.connecting).toBeTypeOf('number')
    expect(first.answered).toBeGreaterThanOrEqual(first.sent!)
    await settle()

    const second: ConnectionTiming = {}
    await timeConnection(second, async () => (await fetch(s.url)).arrayBuffer())
    expect(second.connecting).toBeNull()
    expect(second.answered).toBeTypeOf('number')
  })
})
