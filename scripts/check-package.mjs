// Checks a packaged app's code runs (13.14): `pnpm check:package [path/to/pockagent.app]`, after a
// build, and `pnpm release` before notarizing. It runs as the app's own Node (ELECTRON_RUN_AS_NODE),
// which reads app.asar like a folder, so no window opens and nothing asks the Keychain.
//
// 1. Main's libraries are bundled into out/main. A library that loads another package by name at
//    run time (the AI SDK's `createRequire(…)("undici")`) needs that package in app.asar's
//    node_modules, so it's in package.json's `dependencies`. This finds every package name the
//    bundled code loads and fails on any the app doesn't carry.
// 2. out/main/self-check.js (src/main/self-check.ts) reads a PDF, a web page and a Word file, runs
//    JavaScript, copies an encrypted database and has each provider send a request, all offline.
import { execFileSync } from 'node:child_process'
import { builtinModules } from 'node:module'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import console from 'node:console'
import process from 'node:process'

const [app, repo] = [process.argv[2] ?? 'dist/mac-arm64/pockagent.app', process.argv[3] ?? '.'].map((p) => resolve(p))

if (!process.versions.electron) {
  // Run again as the app's Node.
  const binary = join(app, 'Contents', 'MacOS', 'pockagent')
  if (!existsSync(binary)) {
    console.error(`✗ No app at ${app}. Build one first: pnpm package.`)
    process.exit(1)
  }
  try {
    execFileSync(binary, [fileURLToPath(import.meta.url), app, repo], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
  } catch {
    process.exit(1)
  }
  process.exit(0)
}

const asar = join(app, 'Contents', 'Resources', 'app.asar')
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.js') ? [path] : []
  })

// Every bare name the bundled code imports or requires, by any of the ways it's written.
const LOADS = [
  /\bfrom\s*["'`]([^"'`./][^"'`]*)["'`]/g,
  /\bimport\(\s*["'`]([^"'`./][^"'`]*)["'`]\s*\)/g,
  /\brequire\(\s*["'`]([^"'`./][^"'`]*)["'`]\s*\)/g,
  // createRequire(…)("name")
  /\)\(\s*["'`]([^"'`./][^"'`]*)["'`]\s*\)/g,
]
const builtin = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`), 'electron'])
// Names the `)("name")` pattern catches that aren't packages being loaded: electron-updater (13.4)
// names its logger `debug("electron-builder")`.
const NOT_LOADED = new Set(['electron-builder'])
const packageOf = (name) =>
  name
    .split('/')
    .slice(0, name.startsWith('@') ? 2 : 1)
    .join('/')
// Only names of real packages: `)("text")` matches plenty of other calls.
const isPackage = (name) =>
  [join(repo, 'node_modules'), join(repo, 'node_modules', '.pnpm', 'node_modules')].some((dir) =>
    existsSync(join(dir, name, 'package.json')),
  )

const loaded = new Set()
for (const file of files(join(asar, 'out', 'main'))) {
  const code = readFileSync(file, 'utf8')
  for (const pattern of LOADS)
    for (const [, name] of code.matchAll(pattern)) {
      if (builtin.has(name) || builtin.has(name.split('/')[0]) || NOT_LOADED.has(name)) continue
      if (isPackage(packageOf(name))) loaded.add(packageOf(name))
    }
}
const missing = [...loaded].filter((name) => !existsSync(join(asar, 'node_modules', name, 'package.json')))
console.log(`Packages the bundled code loads at run time: ${[...loaded].sort().join(', ')}`)
if (missing.length > 0) {
  console.error(`✗ Not in the app: ${missing.join(', ')}. Add them to dependencies in package.json.`)
  process.exit(1)
}

// A folder in the app's node_modules without its package.json is left over from a `files` rule
// that let part of an excluded package back in (a licence, say).
const folders = readdirSync(join(asar, 'node_modules')).flatMap((name) =>
  name.startsWith('@') ? readdirSync(join(asar, 'node_modules', name)).map((inner) => `${name}/${inner}`) : [name],
)
const partial = folders.filter((name) => !existsSync(join(asar, 'node_modules', name, 'package.json')))
if (partial.length > 0) {
  console.error(`✗ Part of a package in the app: ${partial.join(', ')}. Check electron-builder.yml's files.`)
  process.exit(1)
}

// Settings → About → Licences (13.5b) lists what the build bundled and what the app carries raw:
// every package in the app's node_modules must be on it.
const listed = new Set(JSON.parse(readFileSync(join(asar, 'out', 'main', 'licences.json'), 'utf8')).map((l) => l.name))
const unlisted = folders.filter((name) => !listed.has(name))
if (unlisted.length > 0) {
  console.error(`✗ In the app but not in its licences: ${unlisted.join(', ')}. See src/core/licences/collect.ts.`)
  process.exit(1)
}

// Main finds the preload script and the page from where its code sits (`../preload/index.cjs`).
// Code that moves into out/main/chunks/ (shared with another entry) would look in the wrong place.
const besides = files(join(asar, 'out', 'main')).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/import\.meta\.dirname\s*,\s*["'`](\.\.\/[^"'`]+)["'`]/g)].map(([, path]) =>
    join(file, '..', path),
  ),
)
const lost = besides.filter((path) => !existsSync(path))
if (besides.length === 0 || lost.length > 0) {
  console.error(`✗ Main looks for files that aren't there: ${lost.join(', ') || 'found no paths to check'}`)
  process.exit(1)
}

try {
  execFileSync(process.execPath, [join(asar, 'out', 'main', 'self-check.js')], { stdio: 'inherit' })
} catch {
  console.error('✗ The self-check failed.')
  process.exit(1)
}
console.log(`✓ ${app} runs its bundled code.`)
