import diagnostics from 'node:diagnostics_channel'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { keepConnectionsOpen } from './latency'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  KEPT_ALIVE,
  retryLimits,
  SilenceError,
  silenceFor,
  UNDICI_TIMEOUT,
  UNPROVEN,
  Watchdog,
} from './stream-watchdog'
import { classifyError } from './errors'

describe('silenceFor', () => {
  it('watches providers on the internet only', () => {
    // A local app can take minutes to load a model; a harness goes quiet while its tools run.
    expect(silenceFor({ auth: 'local' })).toBeNull()
    expect(silenceFor({ auth: 'cli' })).toBeNull()
  })

  it('cuts sooner only where keep-alives fill the gaps', () => {
    expect(silenceFor({ auth: 'api-key', keepsAlive: true })).toEqual({ first: UNPROVEN, between: KEPT_ALIVE })
    expect(silenceFor({ auth: 'api-key' })).toEqual({ first: UNPROVEN, between: UNPROVEN })
    expect(UNPROVEN).toBeLessThan(UNDICI_TIMEOUT)
  })
})

describe('retryLimits', () => {
  it('leaves a retry only what’s left of 299 s since the first try began, if a minute is', () => {
    const limits = { first: UNPROVEN, between: KEPT_ALIVE }
    expect(retryLimits(limits, 121_000)).toEqual({ first: 178_000, between: KEPT_ALIVE })
    expect(retryLimits(limits, 200_000)).toEqual({ first: 99_000, between: 99_000 })
    expect(retryLimits(limits, 0)).toEqual({ first: UNPROVEN, between: KEPT_ALIVE })
    expect(retryLimits(limits, 239_000)).toEqual({ first: 60_000, between: 60_000 })
    expect(retryLimits(limits, 239_001)).toBeNull()
    expect(retryLimits(limits, 400_000)).toBeNull()
  })
})

describe('SilenceError', () => {
  it('is a dropped connection, tried again only after a short limit', () => {
    const error = new SilenceError(false, KEPT_ALIVE)
    expect(classifyError(error)).toEqual({
      kind: 'dropped',
      message: 'Nothing came back from the provider for 2 minutes. Check your connection and retry.',
    })
    expect(error.retries).toBe(true)
    const long = new SilenceError(true, UNPROVEN)
    expect(long.retries).toBe(false)
    expect(long.message).toBe(
      'The provider stopped sending for 4 min 50 s, so the connection was probably lost. Retry to get the whole reply.',
    )
  })
})

describe('Watchdog', () => {
  afterEach(() => vi.useRealTimers())

  it('uses the first limit until the model begins writing, then the one between', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const quiet = new Watchdog({ first: 10_000, between: 3000 })
    vi.advanceTimersByTime(9999)
    expect(quiet.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(quiet.signal.reason).toBe(quiet.error)
    expect(quiet.error).toMatchObject({ begun: false, message: expect.stringContaining('Nothing came back') })

    // Headers and keep-alives reset the wait but don't shorten it: the request may still be queued.
    const waiting = new Watchdog({ first: 10_000, between: 3000 })
    waiting.heard()
    vi.advanceTimersByTime(9999)
    expect(waiting.signal.aborted).toBe(false)
    waiting.heard()
    vi.advanceTimersByTime(9999)
    expect(waiting.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(waiting.error).toMatchObject({ begun: false })

    // The model begins at 5 s: from then on, 3 s of quiet is enough, and bytes still reset it.
    const talking = new Watchdog({ first: 10_000, between: 3000 })
    vi.advanceTimersByTime(5000)
    talking.began()
    vi.advanceTimersByTime(2999)
    talking.heard()
    vi.advanceTimersByTime(2999)
    expect(talking.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(talking.error).toMatchObject({ begun: true, message: expect.stringContaining('stopped sending for 3 s') })

    // The first limit's timer doesn't hold up the shorter one once the model has begun.
    const early = new Watchdog({ first: 10_000, between: 3000 })
    early.began()
    vi.advanceTimersByTime(3000)
    expect(early.signal.aborted).toBe(true)
  })

  it('sets one timer for the whole limit, not one per part', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const watchdog = new Watchdog({ first: 1000, between: 1000 })
    for (let i = 0; i < 10_000; i++) watchdog.heard()
    expect(vi.getTimerCount()).toBe(1)
    watchdog.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('over HTTP', () => {
    let server: Server
    afterEach(() => {
      server?.closeAllConnections()
      server?.close()
    })

    // The app's own dispatcher (npm undici), whose diagnostics the watchdog hears in the app.
    beforeAll(() => keepConnectionsOpen())

    /** A server that answers with `send`, and its address. */
    async function serve(send: (res: ServerResponse, req: IncomingMessage) => void): Promise<string> {
      server = createServer((req, res) => send(res, req))
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      return `http://127.0.0.1:${(server.address() as { port: number }).port}`
    }

    /** Reads `url` inside the watchdog, as the agent loop's request is made: true if it finished. */
    async function read(watchdog: Watchdog, url: string, body?: string): Promise<boolean> {
      try {
        const response = await watchdog.run(() =>
          fetch(url, { signal: watchdog.signal, ...(body && { method: 'POST', body }) }),
        )
        await response.text()
        return true
      } catch {
        return false
      } finally {
        watchdog.stop()
      }
    }

    it('counts bytes no stream part shows, like SSE comments', async () => {
      // OpenRouter's keep-alive: a comment every 50 ms for six times the limit, then an event. The
      // clock is fake and moves on only once the last bytes have reached the client, so a busy
      // machine can't stretch a gap past the limit: only bytes the watchdog doesn't count fail it.
      let response!: ServerResponse
      const url = await serve((res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.flushHeaders()
        response = res
      })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      let reached = (): void => {}
      const arrived = (): void => reached()
      const reach = (): Promise<void> => new Promise((resolve) => (reached = resolve))
      diagnostics.subscribe('undici:request:headers', arrived)
      diagnostics.subscribe('undici:request:bodyChunkReceived', arrived)
      try {
        const watchdog = new Watchdog({ first: 100, between: 100 })
        let reaching = reach()
        const reading = read(watchdog, url)
        await reaching
        for (let n = 0; n < 12; n++) {
          vi.advanceTimersByTime(50)
          expect(watchdog.signal.aborted).toBe(false)
          reaching = reach()
          response.write(': OPENROUTER PROCESSING\n\n')
          await reaching
        }
        response.end('data: {}\n\n')
        expect(await reading).toBe(true)
        expect(watchdog.error).toBeNull()
      } finally {
        diagnostics.unsubscribe('undici:request:headers', arrived)
        diagnostics.unsubscribe('undici:request:bodyChunkReceived', arrived)
      }
    })

    it('waits for a slow upload to finish before it counts', async () => {
      // 6 MB read at about 3 MB a second: two seconds of sending, more than the limit. The last MB
      // or two sit in the system's send buffer, which drains well inside it.
      const url = await serve((res, req) => {
        req.on('data', (chunk: Buffer) => {
          req.pause()
          setTimeout(() => req.resume(), chunk.length / 3000)
        })
        req.on('end', () => res.end('ok'))
      })
      const watchdog = new Watchdog({ first: 1500, between: 1500 })
      const started = Date.now()
      expect(await read(watchdog, url, 'a'.repeat(6_000_000))).toBe(true)
      expect(watchdog.error).toBeNull()
      expect(Date.now() - started).toBeGreaterThan(1700)
    })

    it('still gives up once the upload is done and nothing comes back', async () => {
      const url = await serve((_res, req) => req.resume())
      const watchdog = new Watchdog({ first: 200, between: 200 })
      expect(await read(watchdog, url, 'a'.repeat(1_000_000))).toBe(false)
      expect(watchdog.error).toMatchObject({ begun: false })
    })

    it('gives up on a connection that goes quiet', async () => {
      const url = await serve((res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write('data: {}\n\n')
      })
      const watchdog = new Watchdog({ first: 300, between: 100 })
      const started = Date.now()
      expect(await read(watchdog, url)).toBe(false)
      // Bytes came, but no stream part said the model had begun: the first limit, and its message.
      expect(watchdog.error).toMatchObject({ begun: false })
      expect(Date.now() - started).toBeGreaterThanOrEqual(300)
    })

    it('ignores requests made outside it', async () => {
      const url = await serve((res) => {
        res.writeHead(200)
        setTimeout(() => res.end('ok'), 200)
      })
      const watchdog = new Watchdog({ first: 100, between: 100 })
      await fetch(url).then((r) => r.text())
      expect(watchdog.error).toMatchObject({ begun: false })
    })
  })
})
