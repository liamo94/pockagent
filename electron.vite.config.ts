import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { BY_HAND, dependencyDirs, licencesOf, packageDir } from './src/core/licences/collect'

const shared = { '@shared': resolve('src/shared') }
const core = { '@core': resolve('src/core') }
// The version Settings → About shows (13.2), the one package.json and the built app have.
const { version, dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string
  dependencies: Record<string, string>
}

/**
 * Writes licences.json beside the build: every package its modules came from, with its licence
 * and notices, for Settings → About → Licences (13.5b). Main's also lists Electron, the packages
 * it leaves outside the bundle (`dependencies`), which the app carries in node_modules, and what
 * isn't a package (`BY_HAND`). A licence an MIT app can't carry fails the build
 * (src/core/licences/collect.ts).
 */
function licences({ outside = [] as string[], main = false } = {}): Plugin {
  return {
    name: 'pockagent-licences',
    apply: 'build',
    generateBundle() {
      const dirs = [...this.getModuleIds()].map(packageDir).filter((dir) => dir !== undefined)
      const extra = main ? [resolve('node_modules/electron'), ...dependencyDirs(process.cwd(), outside)] : []
      const list = [...licencesOf([...dirs, ...extra]), ...(main ? BY_HAND : [])]
      this.emitFile({ type: 'asset', fileName: 'licences.json', source: JSON.stringify(list) })
    },
  }
}

// Minified for builds only: `pnpm dev` keeps main readable, line numbers and all.
export default defineConfig(({ command }) => ({
  main: {
    resolve: { alias: { ...shared, ...core } },
    plugins: [licences({ outside: Object.keys(dependencies), main: true })],
    // Main's libraries are bundled into out/main, minified, so the app doesn't carry them raw in
    // node_modules (13.14). Only package.json's `dependencies` stay outside, as packages: each needs
    // its own folder at run time (src/main/packaging.test.ts says why). Function names are kept, so
    // stack traces in the log still read.
    build: {
      minify: command === 'build',
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          // The command-line tool (10.8), run by the app's own Node.
          cli: resolve('src/cli/index.ts'),
          // Checks the packaged app's bundled code runs: scripts/check-package.mjs.
          'self-check': resolve('src/main/self-check.ts'),
        },
        output: { keepNames: true },
      },
    },
  },
  preload: {
    resolve: { alias: shared },
    // Sandboxed preload scripts must be CommonJS.
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    resolve: { alias: { ...shared, '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss(), licences()],
    define: { __APP_VERSION__: JSON.stringify(version) },
    // electron-vite leaves it unminified: 15 MB where minified it's 8.5 MB (13.14).
    build: { minify: command === 'build' },
  },
}))
