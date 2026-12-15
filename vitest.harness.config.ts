import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * `pnpm harness:check` (12.6): the installed Claude Code and Codex against fake model servers, kept
 * out of `pnpm test` since it needs them installed and takes a while. See docs/harness-check.md.
 */
export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared'), '@core': resolve('src/core') } },
  test: {
    include: ['src/**/*.check.ts'],
    environment: 'node',
    // What each check found (the version, what it sends) prints as it goes.
    disableConsoleIntercept: true,
    testTimeout: 60_000,
  },
})
