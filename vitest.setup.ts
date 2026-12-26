import { afterAll, vi } from 'vitest'

// vi.waitFor checks again every 50 ms unless told otherwise, so a test that waits for a reply to
// finish sits idle for most of that 50 ms each time. The 249 waits in our tests added about 12 s to
// chat-service.test.ts alone. With real timers it checks every 5 ms instead, finding the same thing
// sooner. Under fake timers each check moves the clock on by the interval, so those keep 50 ms, as
// does a test that passes its own interval. Wrapped once: this file runs before every test file, and
// a worker can keep `vi` between files.
const WRAPPED = Symbol.for('pockagent.waitFor')
const marked = vi as typeof vi & { [WRAPPED]?: true }
if (!marked[WRAPPED]) {
  const waitFor = vi.waitFor
  vi.waitFor = ((callback, options = {}) =>
    waitFor(callback, {
      interval: vi.isFakeTimers() ? 50 : 5,
      ...(typeof options === 'number' ? { timeout: options } : options),
    })) as typeof vi.waitFor
  marked[WRAPPED] = true
}

// A worker runs file after file (vitest.config.ts), so what a file stubs or fakes and doesn't put back,
// even after a failed test, is put back before the next file.
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
