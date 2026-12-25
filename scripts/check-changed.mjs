// The quick check while you work: pnpm typecheck (incremental), then ESLint on the files you
// changed and the tests that import them (vitest related). "Changed" means against where this
// branch left origin/main, committed or not, plus new files git doesn't ignore.
//
//   pnpm check:changed            the quick check
//   pnpm check:changed HEAD       against another commit: HEAD is only what isn't committed yet
//   pnpm check:changed --list     only prints the changed files
//
// It can miss things the full checks catch: a test that reads a file instead of importing it, or a
// lint rule that looks across files. Run the full checks once before you commit:
// pnpm typecheck && pnpm lint && pnpm test.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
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

const changed = [
  ...new Set([
    ...lines(git('diff', '--name-only', '--diff-filter=ACMR', base())),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ]),
].filter((file) => existsSync(file))

if (process.argv.includes('--list')) {
  console.log(changed.join('\n'))
  process.exit(0)
}
if (changed.length === 0) {
  console.log(`Nothing changed against ${asked ?? 'origin/main'}.`)
  process.exit(0)
}

// What vitest related can't follow from imports: a change to any of these runs every test.
const EVERYTHING = /^(package\.json|pnpm-lock\.yaml|vitest\.[\w.]+|tsconfig[\w.]*\.json)$/
const code = changed.filter((file) => /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(file))
const lintable = code.filter((file) => !/^(out|dist|integrations|src\/renderer\/src\/components\/ui)\//.test(file))
const everything = changed.some((file) => EVERYTHING.test(file))

const steps = [
  ['pnpm', ['-s', 'typecheck']],
  ...(lintable.length > 0
    ? [
        [
          'pnpm',
          [
            'exec',
            'eslint',
            '--cache',
            '--cache-strategy',
            'content',
            '--cache-location',
            '.cache/eslint/',
            ...lintable,
          ],
        ],
      ]
    : []),
  ...(everything
    ? [['pnpm', ['exec', 'vitest', 'run']]]
    : code.length > 0
      ? [['pnpm', ['exec', 'vitest', 'related', '--run', '--passWithNoTests', ...code]]]
      : []),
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
