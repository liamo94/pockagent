import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import type { Licence } from '@shared/types'

/**
 * Other people's licences (13.5b): every package the built app carries, its licence and the notice
 * files it asks to ship. Vite bundles the libraries into out/, so their LICENSE files aren't in
 * the app: the build collects them from the packages its modules came from
 * (electron.vite.config.ts), and Settings → About → Licences shows them.
 */

/**
 * Licences that let a library ship inside an MIT app, as SPDX ids. Anything else fails the build.
 * EPL-2.0 and MPL-2.0 cover only the library's own files: unmodified, with its licence and where
 * its source is (each entry's `source`), they ship in an app under any licence. elkjs, mermaid's
 * layout engine, is EPL-2.0.
 */
export const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'EPL-2.0',
  'ISC',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'Python-2.0',
  'Unlicense',
  'W3C-20150513',
  'WTFPL',
  'Zlib',
])

/**
 * Packages whose licence isn't one of those, and why they may ship anyway. Each is a separate
 * package in the app's node_modules, not mixed into our code.
 */
export const EXCEPTIONS: Record<string, string> = {
  // "© Anthropic PBC. All rights reserved", used under Anthropic's terms: it's how pockagent runs
  // the Claude Code you installed, as T3 Code and Zed do.
  '@anthropic-ai/claude-agent-sdk': 'Anthropic’s terms',
}

/** Packages whose package.json names no licence, by what their LICENSE file says. */
export const UNSTATED: Record<string, string> = {
  khroma: 'MIT',
}

/**
 * Dependencies electron-builder.yml leaves out of the app, so they aren't listed: the Agent SDK's
 * own copy of Claude Code (we run the one you installed) and the headers better-sqlite3 needs
 * only to compile.
 */
export const LEFT_OUT = [/^@anthropic-ai\/claude-agent-sdk-/, /^node-addon-api$/]

/** Whether an SPDX expression ("MIT", "(MIT OR Apache-2.0)", "MIT AND ISC") is allowed. */
export function allowed(expression: string): boolean {
  // Some packages write theirs in lower case ("apache-2.0").
  const known = new Map([...ALLOWED].map((id) => [id.toLowerCase(), id]))
  const ids = (list: string): string[] => list.replace(/[()]/g, '').split(/\s+(?:AND|OR)\s+/i)
  const ok = (id: string): boolean => known.has(id.trim().toLowerCase())
  if (/\s+OR\s+/i.test(expression) && !/\s+AND\s+/i.test(expression)) return ids(expression).some(ok)
  return ids(expression).every(ok)
}

/** The folder of the package a module came from, or undefined for our own code and virtual modules. */
export function packageDir(moduleId: string): string | undefined {
  const path = moduleId.replace(/^\0/, '').split('?')[0] ?? ''
  const marker = `${sep}node_modules${sep}`
  const at = path.lastIndexOf(marker)
  if (at < 0) return undefined
  const rest = path.slice(at + marker.length).split(sep)
  const name = rest[0]?.startsWith('@') ? rest.slice(0, 2) : rest.slice(0, 1)
  if (!name[0] || name[0] === '.pnpm') return undefined
  return path.slice(0, at + marker.length) + name.join(sep)
}

interface PackageJson {
  name?: string
  version?: string
  license?: string | { type?: string }
  licenses?: { type?: string }[]
  repository?: string | { url?: string }
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

const NOTICE_FILES = /^(licen[cs]e|copying|notice)([.-].*)?$/i

/** A package's licence and notice files. A package folder nested inside another (a `dist/`'s) is walked up from. */
export function readLicence(dir: string): Licence | undefined {
  const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson
  if (!json.name || !json.version) return undefined
  const licence =
    typeof json.license === 'string'
      ? json.license
      : (json.license?.type ?? json.licenses?.map((l) => l.type).join(' OR ') ?? UNSTATED[json.name] ?? 'UNKNOWN')
  const files = readdirSync(dir)
    .filter((file) => NOTICE_FILES.test(file))
    .sort()
  // "SEE LICENSE IN LICENSE.md": that file is the licence.
  const seeIn = /^SEE LICEN[CS]E IN (.+)$/i.exec(licence)?.[1]
  if (seeIn && !files.includes(seeIn) && existsSync(join(dir, seeIn))) files.push(seeIn)
  const text = files.map((file) => readFileSync(join(dir, file), 'utf8').trim()).join('\n\n')
  return {
    name: json.name,
    version: json.version,
    licence: seeIn ? 'SEE LICENSE' : licence,
    text,
    source: sourceUrl(json.repository) ?? `https://www.npmjs.com/package/${json.name}/v/${json.version}`,
  }
}

/** A package.json `repository` as a web page: "github:x/y", "x/y", "git+https://…git" and the like. */
export function sourceUrl(repository: PackageJson['repository']): string | undefined {
  const url = typeof repository === 'string' ? repository : repository?.url
  if (!url) return undefined
  const short = /^(?:(github|gitlab|bitbucket):)?([\w.-]+\/[\w.-]+)$/.exec(url)
  if (short)
    return `https://${short[1] === 'gitlab' ? 'gitlab.com' : short[1] === 'bitbucket' ? 'bitbucket.org' : 'github.com'}/${short[2]}`
  const web = url
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^(?:ssh:\/\/)?git@([^:/]+)[:/]/, 'https://$1/')
    .replace(/\.git$/, '')
  return /^https?:\/\//.test(web) ? web : undefined
}

/**
 * The packages left out of the bundle, which the app carries in node_modules as they are
 * (package.json's `dependencies`), with everything they depend on.
 */
export function dependencyDirs(root: string, names: string[]): string[] {
  const seen = new Set<string>()
  const visit = (from: string, name: string, optional: boolean): void => {
    if (LEFT_OUT.some((pattern) => pattern.test(name))) return
    let dir: string
    try {
      dir = dirname(realpathSync(createRequire(join(from, 'package.json')).resolve(`${name}/package.json`)))
    } catch {
      // An optional dependency for another platform, or one with no package.json export: find its folder.
      const found = [from, root].map((base) => join(base, 'node_modules', name)).find((d) => existsSync(d))
      if (!found) {
        if (optional) return
        throw new Error(`Can't find ${name}, a dependency of ${from}`)
      }
      dir = realpathSync(found)
    }
    if (seen.has(dir)) return
    seen.add(dir)
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson
    for (const dep of Object.keys(json.dependencies ?? {})) visit(dir, dep, false)
    for (const dep of Object.keys(json.optionalDependencies ?? {})) visit(dir, dep, true)
  }
  for (const name of names) visit(root, name, false)
  return [...seen]
}

/** Package folders as licences, one per name and version, sorted by name. Throws on a licence the app can't carry. */
export function licencesOf(dirs: Iterable<string>): Licence[] {
  const byKey = new Map<string, Licence>()
  for (const dir of new Set(dirs)) {
    const licence = readLicence(dir)
    if (licence) byKey.set(`${licence.name}@${licence.version}`, licence)
  }
  const list = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  const refused = list.filter((l) => !allowed(l.licence) && !(l.name in EXCEPTIONS))
  if (refused.length > 0) {
    throw new Error(
      `These packages' licences aren't on the list an MIT app can carry (src/core/licences/collect.ts): ${refused
        .map((l) => `${l.name}@${l.version} (${l.licence})`)
        .join(', ')}`,
    )
  }
  return list
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

/**
 * What the app carries that isn't a package: the provider logos copied from Lobe Icons into
 * core/ai/models/providers/ (12.8), whose npm package has no LICENSE file of its own.
 */
export const BY_HAND: Licence[] = [
  {
    name: 'Lobe Icons',
    version: '1.107.0',
    licence: 'MIT',
    text: `MIT License\n\nCopyright (c) 2023 LobeHub\n\n${MIT_TEXT}`,
    source: 'https://github.com/lobehub/lobe-icons',
  },
]

/** Merges the lists the build wrote (main's and the renderer's), one entry per name and version. */
export function mergeLicences(...lists: Licence[][]): Licence[] {
  const byKey = new Map<string, Licence>()
  for (const licence of lists.flat()) byKey.set(`${licence.name}@${licence.version}`, licence)
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
}
