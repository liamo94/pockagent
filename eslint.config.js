import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import { createRequire } from 'node:module'

// `pnpm lint` keeps a cache, which starts again when a plugin's version changes. React Hooks says
// it's 7.0.0 whatever version is installed, so it's given its real one.
const reactHooksVersion = createRequire(import.meta.url)('eslint-plugin-react-hooks/package.json').version

/** Keeps the layers apart: see docs/ARCHITECTURE.md. */
const layer = (files, banned, message) => ({
  files,
  rules: {
    'no-restricted-imports': ['error', { patterns: banned.map((group) => ({ group: [group], message })) }],
  },
})

export default tseslint.config(
  { ignores: ['out', 'dist', 'src/renderer/src/components/ui', 'integrations'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': { ...reactHooks, meta: { ...reactHooks.meta, version: reactHooksVersion } } },
    rules: reactHooks.configs.recommended.rules,
  },
  layer(
    ['src/shared/**/*.ts'],
    ['electron', 'node:*', '@core/*', '**/core/**', '**/main/**', '**/renderer/**', 'react'],
    'shared/ is types and pure helpers used by both sides: no Electron, Node, core or UI code.',
  ),
  layer(
    ['src/core/**/*.ts'],
    ['electron', '**/main/**', '**/renderer/**', 'react'],
    'core/ runs without Electron so it can be tested and read on its own. Put Electron code in main/.',
  ),
  layer(
    ['src/renderer/**/*.{ts,tsx}'],
    ['electron', 'node:*', '@core/*', '**/core/**', '**/main/**'],
    'The UI only talks to main through window.pockagent (shared/api.ts).',
  ),
)
