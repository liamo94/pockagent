import { vi } from 'vitest'

// vi.waitFor checks again every 50 ms unless told otherwise, so a test that waits for a reply to
// finish sits idle for most of that 50 ms each time. The 249 waits in our tests added about 12 s to
// chat-service.test.ts alone. Checking every 5 ms finds the same thing sooner; a test that passes its
// own interval keeps it. Fake timers move on by the interval at each check, so they move at the same
// pace as before. Wrapped once: this file runs before every test file, and a worker can keep `vi`.
const WRAPPED = Symbol.for('pockagent.waitFor')
const marked = vi as typeof vi & { [WRAPPED]?: true }
if (!marked[WRAPPED]) {
  const waitFor = vi.waitFor
  vi.waitFor = ((callback, options = {}) =>
    waitFor(callback, {
      interval: 5,
      ...(typeof options === 'number' ? { timeout: options } : options),
    })) as typeof vi.waitFor
  marked[WRAPPED] = true
}
