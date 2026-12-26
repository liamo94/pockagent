// The quick check while you work: pnpm typecheck (incremental), then ESLint on the files you
// changed and the tests that import them (vitest related). "Changed" means against where this
// branch left origin/main, committed or not, deleted too, plus new files git doesn't ignore.
//
//   pnpm check:changed            the quick check
//   pnpm check:changed HEAD       against another commit: HEAD is only what isn't committed yet
//   pnpm check:changed --list     only prints the changed files
//
// Tests that read a file rather than import it are listed below (READ_BY), and a change to the
// config runs everything. It can still miss what the full checks catch, so run those once before
// you commit: pnpm typecheck && pnpm lint && pnpm test.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'

// core.quotePath=false: names with accents come back as they are, not quoted.
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8' }).trim()
const lines = (text) => text.split('\n').filter(Boolean)

const asked = process.argv.slice(2).find((arg) => !arg.startsWith('-'))

function base() {
  if (asked) return git('rev-parse', '--verify', asked)
  for (const ref of ['origin/main', 'main']) {
    try {
      return git('merge-base', 'HEAD', ref)
    } catch {
      // Not there: try the next.
    }
  }
  throw new Error('No origin/main or main to compare with')
}

process.chdir(git('rev-parse', '--show-toplevel'))
const changed = [
  ...new Set([
    ...lines(git('diff', '--name-only', '--no-renames', base())),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ]),
]

if (process.argv.includes('--list')) {
  console.log(changed.join('\n'))
  process.exit(0)
}
if (changed.length === 0) {
  console.log(`Nothing changed against ${asked ?? 'origin/main'}.`)
  process.exit(0)
}

// What vitest related can't follow: a change to any of these runs every test, or lints everything.
const TEST_EVERYTHING = /^(package\.json|pnpm-lock\.yaml|vitest\.[\w.]+|tsconfig[\w.]*\.json)$/
const LINT_EVERYTHING = /^(eslint\.config\.js|package\.json|pnpm-lock\.yaml)$/
// Tests that read these files' text or run them, rather than import them.
const READ_BY = [
  [/^src\/.*\.tsx?$/, 'src/main/packaging.test.ts'],
  [/^src\/renderer\/src\/(styles|themes\/.*)\.css$/, 'src/core/themes.test.ts'],
  [/^(CHANGELOG\.md|scripts\/changelog\.mjs)$/, 'src/main/changelog.test.ts'],
  [/^scripts\/compress-dmg\.mjs$/, 'src/main/compress-dmg.test.ts'],
  [/^\.github\/ISSUE_TEMPLATE\//, 'src/core/problems/report.test.ts'],
]
const lintable = changed.filter(
  (file) =>
    /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(file) &&
    existsSync(file) &&
    !/^(out|dist|integrations|src\/renderer\/src\/components\/ui)\//.test(file),
)
const lintAll = changed.some((file) => LINT_EVERYTHING.test(file))
const testAll = changed.some((file) => TEST_EVERYTHING.test(file))
// Every changed path, deleted ones too: vitest follows `?raw` imports of prompts and other text.
// --no-fsModuleCache: once a file is deleted and put back (a stash, a switch), vitest's cache
// remembers the missing import and runs every test of that file from then on.
const related = [
  ...new Set([
    ...changed,
    ...READ_BY.flatMap(([read, test]) => (changed.some((file) => read.test(file)) ? [test] : [])),
  ]),
]
const ESLINT = ['eslint', '--cache', '--cache-strategy', 'content', '--cache-location', '.cache/eslint/']

const steps = [
  ['pnpm', ['-s', 'typecheck']],
  ...(lintAll ? [['pnpm', ['-s', 'lint']]] : lintable.length > 0 ? [['pnpm', ['exec', ...ESLINT, ...lintable]]] : []),
  testAll
    ? ['pnpm', ['exec', 'vitest', 'run']]
    : ['pnpm', ['exec', 'vitest', 'related', '--run', '--passWithNoTests', '--no-fsModuleCache', ...related]],
]

console.log(`${changed.length} changed file${changed.length === 1 ? '' : 's'} against ${asked ?? 'origin/main'}.`)
const failed = []
for (const [command, args] of steps) {
  const shown = [command, ...args].join(' ')
  console.log(`\n$ ${shown.length > 160 ? `${shown.slice(0, 157)}…` : shown}`)
  const { status } = spawnSync(command, args, { stdio: 'inherit' })
  if (status !== 0) failed.push(args.find((arg) => !arg.startsWith('-') && arg !== 'exec'))
}
if (failed.length > 0) {
  console.log(`\nFailed: ${failed.join(', ')}`)
  process.exit(1)
}
console.log('\nQuick check passed. Before committing: pnpm typecheck && pnpm lint && pnpm test')
