import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = { '@shared': resolve('src/shared') }
const core = { '@core': resolve('src/core') }

export default defineConfig({
  main: {
    resolve: { alias: { ...shared, ...core } },
    // The command-line tool (10.8) is built beside main, and run by the app's own Node.
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), cli: resolve('src/cli/index.ts') } } },
  },
  preload: {
    resolve: { alias: shared },
    // Sandboxed preload scripts must be CommonJS.
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    resolve: { alias: { ...shared, '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss()],
  },
})
