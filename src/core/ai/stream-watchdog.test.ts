import { createServer, type Server, type ServerResponse } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_SILENCE, SilenceError, silenceFor, Watchdog } from './stream-watchdog'
import { classifyError } from './errors'
import { planRetry } from './retry'

describe('silenceFor', () => {
  it('watches providers on the internet only', () => {
    expect(silenceFor('api-key')).toBe(CLOUD_SILENCE)
    // A local app can take minutes to load a model; a harness goes quiet while its tools run.
    expect(silenceFor('local')).toBeNull()
    expect(silenceFor('cli')).toBeNull()
  })

  it('stays under undici’s own 300 s', () => {
    expect(CLOUD_SILENCE.first).toBeLessThan(300_000)
    expect(CLOUD_SILENCE.between).toBeLessThan(300_000)
  })
})

describe('SilenceError', () => {
  it('is a dropped connection, so a reply with nothing yet is tried again', () => {
    const error = new SilenceError(false, 120_000)
    expect(classifyError(error)).toEqual({
      kind: 'dropped',
      message: 'Nothing came back from the provider for 2 minutes. Check your connection and retry.',
    })
    expect(planRetry(error, 0)).toEqual({ delay: 1000, reason: 'Connection dropped' })
    expect(new SilenceError(true, 90_000).message).toBe(
      'The provider stopped sending for 90 s, so the connection was probably lost. Retry to get the whole reply.',
    )
  })
})

describe('Watchdog', () => {
  afterEach(() => vi.useRealTimers())

  it('gives up once nothing has arrived for the first limit, then the one between', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const quiet = new Watchdog({ first: 10_000, between: 3000 })
    vi.advanceTimersByTime(9999)
    expect(quiet.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(quiet.signal.reason).toBe(quiet.error)
    expect(quiet.error).toMatchObject({ heardBefore: false })

    // Something arrives at 5 s: from then on, 3 s of quiet is enough.
    const talking = new Watchdog({ first: 10_000, between: 3000 })
    vi.advanceTimersByTime(5000)
    talking.heard()
    vi.advanceTimersByTime(2999)
    talking.heard()
    vi.advanceTimersByTime(2999)
    expect(talking.signal.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    expect(talking.error).toMatchObject({ heardBefore: true, message: expect.stringContaining('for 3 s') })

    // The first limit's timer doesn't hold up the shorter one once something has arrived.
    const early = new Watchdog({ first: 10_000, between: 3000 })
    early.heard()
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

    /** A server that answers with `send`, and its address. */
    async function serve(send: (res: ServerResponse) => void): Promise<string> {
      server = createServer((_req, res) => send(res))
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      return `http://127.0.0.1:${(server.address() as { port: number }).port}`
    }

    /** Reads `url` inside the watchdog, as the agent loop's request is made: true if it finished. */
    async function read(watchdog: Watchdog, url: string): Promise<boolean> {
      try {
        const response = await watchdog.run(() => fetch(url, { signal: watchdog.signal }))
        await response.text()
        return true
      } catch {
        return false
      } finally {
        watchdog.stop()
      }
    }

    it('counts bytes no stream part shows, like SSE comments', async () => {
      // OpenRouter's keep-alive: a comment every 50 ms for six times the limit, then an event.
      const url = await serve((res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        let n = 0
        const timer = setInterval(() => {
          if (++n < 12) return void res.write(': OPENROUTER PROCESSING\n\n')
          clearInterval(timer)
          res.end('data: {}\n\n')
        }, 50)
      })
      const watchdog = new Watchdog({ first: 200, between: 100 })
      expect(await read(watchdog, url)).toBe(true)
      expect(watchdog.error).toBeNull()
    })

    it('gives up on a connection that goes quiet', async () => {
      const url = await serve((res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write('data: {}\n\n')
      })
      const watchdog = new Watchdog({ first: 1000, between: 100 })
      const started = Date.now()
      expect(await read(watchdog, url)).toBe(false)
      expect(watchdog.error).toMatchObject({ heardBefore: true })
      expect(Date.now() - started).toBeLessThan(1000)
    })

    it('ignores requests made outside it', async () => {
      const url = await serve((res) => {
        res.writeHead(200)
        setTimeout(() => res.end('ok'), 200)
      })
      const watchdog = new Watchdog({ first: 100, between: 100 })
      await fetch(url).then((r) => r.text())
      expect(watchdog.error).toMatchObject({ heardBefore: false })
    })
  })
})
