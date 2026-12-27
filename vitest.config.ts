import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared'), '@core': resolve('src/core') } },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    // Each worker runs file after file without starting again, so the libraries a file imports are
    // loaded once per worker, not once per file: half the CPU of a full run. A file that changes
    // something shared (an environment variable, a global, fake timers) has to put it back after.
    // A `vi.mock` doesn't reach a module another file has loaded already: import what uses the
    // mocked module fresh, after `vi.resetModules()` (claude-code/cli-asks.test.ts).
    isolate: false,
  },
})
