import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// electron-builder packs every package in `dependencies`, with all of its own dependencies, raw
// into the app (13.11). Vite bundles the rest: the renderer's libraries, and since 13.14 main's,
// preload's and the command-line tool's too, minified into out/. So `dependencies` holds only the
// packages that must be a folder of their own in the app at run time, each for a reason below;
// everything else is a devDependency. Mermaid's raw copy alone was 123 MB.
// scripts/check-package.mjs checks a built app has every package its bundled code loads by name.

const AT_RUN_TIME: Record<string, string> = {
  'better-sqlite3-multiple-ciphers': 'a native module: its .node binary loads from a file',
  '@jitl/quickjs-wasmfile-release-sync': 'loads its .wasm from beside itself (import.meta.url)',
  '@anthropic-ai/claude-agent-sdk': 'finds Claude Code relative to its own folder when it isn’t given a path',
  undici: 'the AI SDK requires it by name when it downloads a picture (createRequire(…)("undici"))',
}

const RUNTIME = ['src/main', 'src/core', 'src/preload', 'src/shared', 'src/cli']

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> }

describe('what the app carries', () => {
  it('keeps only the packages needed as folders at run time in dependencies', () => {
    expect(Object.keys(dependencies).sort(), 'bundle the rest: move them to devDependencies').toEqual(
      Object.keys(AT_RUN_TIME).sort(),
    )
  })

  it('imports every one of them', () => {
    const code = RUNTIME.flatMap(sources)
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
    const unused = Object.keys(dependencies).filter((name) => {
      const quoted = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      return !new RegExp(`['"]${quoted}(/[^'"]*)?['"]`).test(code)
    })
    expect(unused).toEqual([])
  })
})

// electron-builder.yml keeps only Chromium's English strings (13.15), so Intl's default is English
// whatever your Mac's language: the UI and shared code pass locale() (shared/locale.ts) wherever
// they write a date, a time or a number for you. Words for a model (core/) stay in English on
// purpose.
const FOR_YOU = ['src/renderer/src', 'src/shared']

function formatting(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return formatting(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !path.endsWith('shared/locale.ts') ? [path] : []
  })
}

/** Calls of `name(` whose first argument is missing or `undefined`. */
function defaulted(code: string, name: RegExp): number {
  let found = 0
  for (const match of code.matchAll(name)) {
    const rest = code.slice(match.index + match[0].length).trimStart()
    if (rest.startsWith(')') || /^undefined\b/.test(rest)) found++
  }
  return found
}

/** `a.localeCompare(b)` with no locale: one argument, counting brackets. */
function oneArgumentCompares(code: string): number {
  let found = 0
  for (const match of code.matchAll(/\.localeCompare\(/g)) {
    let depth = 1
    let commas = 0
    for (let i = match.index + match[0].length; i < code.length && depth > 0; i++) {
      const c = code[i]
      if (c === '(' || c === '[' || c === '{') depth++
      else if (c === ')' || c === ']' || c === '}') depth--
      else if (c === ',' && depth === 1) commas++
    }
    if (commas === 0) found++
  }
  return found
}

describe('dates and numbers for you', () => {
  it('are written in your locale, not Intl’s English default', () => {
    const offenders = FOR_YOU.flatMap(formatting).flatMap((path) => {
      const code = readFileSync(path, 'utf8')
      const count =
        defaulted(code, /\.toLocale(?:Date|Time)?String\(/g) +
        defaulted(code, /new Intl\.\w+\(/g) +
        oneArgumentCompares(code) +
        (code.match(/navigator\.languages?\b/g)?.length ?? 0)
      return count > 0 ? [`${path} (${count})`] : []
    })
    expect(offenders, 'pass locale() from @shared/locale').toEqual([])
  })
})
