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
