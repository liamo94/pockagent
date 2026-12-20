import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// electron-builder packs every package in `dependencies`, with all of its own dependencies, into
// the app (13.11). Vite bundles what the renderer imports, so a library only the renderer uses
// belongs in `devDependencies`, or the download carries a second, raw copy of it: Mermaid's was
// 123 MB. Main, preload and the command-line tool load theirs from node_modules at run time.

const RUNTIME = ['src/main', 'src/core', 'src/preload', 'src/shared', 'src/cli']

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('what the app carries', () => {
  it('lists in dependencies only what main, preload or the command-line tool imports', () => {
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      dependencies: Record<string, string>
    }
    const code = RUNTIME.flatMap(sources)
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
    const unused = Object.keys(dependencies).filter((name) => {
      const quoted = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      return !new RegExp(`['"]${quoted}(/[^'"]*)?['"]`).test(code)
    })
    expect(unused, 'move these to devDependencies (the renderer bundles what it uses)').toEqual([])
  })
})
