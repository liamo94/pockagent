import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BY_HAND,
  EXCEPTIONS,
  allowed,
  dependencyDirs,
  licencesOf,
  mergeLicences,
  packageDir,
  readLicence,
  sourceUrl,
} from './collect'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'licences-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A package in `node_modules` under `at`, with its package.json and any other files. */
function pkg(at: string, json: Record<string, unknown>, files: Record<string, string> = {}): string {
  const dir = join(at, 'node_modules', json.name as string)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', ...json }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

describe('allowed', () => {
  it('takes licences an MIT app can carry, in any case', () => {
    expect(allowed('MIT')).toBe(true)
    expect(allowed('apache-2.0')).toBe(true)
    expect(allowed('BlueOak-1.0.0')).toBe(true)
  })

  it('needs one side of an OR and both of an AND', () => {
    expect(allowed('(MIT OR Apache-2.0)')).toBe(true)
    expect(allowed('EPL-2.0 OR GPL-3.0-or-later')).toBe(true)
    expect(allowed('GPL-3.0 OR AGPL-3.0')).toBe(false)
    expect(allowed('MIT AND ISC')).toBe(true)
    expect(allowed('MIT AND GPL-2.0')).toBe(false)
  })

  it('refuses copyleft, unknown and missing licences', () => {
    for (const licence of ['GPL-3.0', 'LGPL-2.1', 'AGPL-3.0', 'SSPL-1.0', 'UNKNOWN', 'UNLICENSED', 'SEE LICENSE'])
      expect(allowed(licence), licence).toBe(false)
  })
})

describe('packageDir', () => {
  it('finds the package a module came from, through pnpm’s folders', () => {
    expect(packageDir('/r/node_modules/.pnpm/katex@0.16.0/node_modules/katex/dist/katex.mjs')).toBe(
      '/r/node_modules/.pnpm/katex@0.16.0/node_modules/katex',
    )
    expect(packageDir('/r/node_modules/@pierre/trees/dist/index.js?commonjs-proxy')).toBe(
      '/r/node_modules/@pierre/trees',
    )
    expect(packageDir('\0/r/node_modules/react/index.js')).toBe('/r/node_modules/react')
  })

  it('leaves out our own code and virtual modules', () => {
    expect(packageDir('/r/src/main/index.ts')).toBeUndefined()
    expect(packageDir('\0vite/preload-helper.js')).toBeUndefined()
  })
})

describe('sourceUrl', () => {
  it('turns package.json’s repository into a web page', () => {
    expect(sourceUrl('github:user/repo')).toBe('https://github.com/user/repo')
    expect(sourceUrl('user/repo')).toBe('https://github.com/user/repo')
    expect(sourceUrl('gitlab:user/repo')).toBe('https://gitlab.com/user/repo')
    expect(sourceUrl({ url: 'git+https://github.com/vercel/ai.git' })).toBe('https://github.com/vercel/ai')
    expect(sourceUrl({ url: 'git://github.com/x/y.git' })).toBe('https://github.com/x/y')
    expect(sourceUrl({ url: 'git@github.com:x/y.git' })).toBe('https://github.com/x/y')
    expect(sourceUrl({ url: 'git+ssh://git@github.com/x/y.git' })).toBe('https://github.com/x/y')
  })

  it('gives nothing for one it can’t read', () => {
    expect(sourceUrl(undefined)).toBeUndefined()
    expect(sourceUrl({})).toBeUndefined()
    expect(sourceUrl({ url: 'file:../elsewhere' })).toBeUndefined()
  })
})

describe('readLicence', () => {
  it('reads the licence, its notice files and where the source is', () => {
    const dir = pkg(
      root,
      { name: 'a', license: 'Apache-2.0', repository: 'github:x/a' },
      { LICENSE: 'Apache text\n', NOTICE: 'Notice text', 'index.js': '' },
    )
    expect(readLicence(dir)).toEqual({
      name: 'a',
      version: '1.0.0',
      licence: 'Apache-2.0',
      text: 'Apache text\n\nNotice text',
      source: 'https://github.com/x/a',
    })
  })

  it('reads the old `licenses` list, and points at npm without a repository', () => {
    const dir = pkg(root, { name: 'b', licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })
    expect(readLicence(dir)).toMatchObject({
      licence: 'MIT OR Apache-2.0',
      text: '',
      source: 'https://www.npmjs.com/package/b/v/1.0.0',
    })
  })

  it('takes the file a “SEE LICENSE IN” names as the licence', () => {
    const dir = pkg(root, { name: 'c', license: 'SEE LICENSE IN TERMS.txt' }, { 'TERMS.txt': 'All rights reserved.' })
    expect(readLicence(dir)).toMatchObject({ licence: 'SEE LICENSE', text: 'All rights reserved.' })
  })

  it('knows what a package that names none is under, from its LICENSE file', () => {
    expect(readLicence(pkg(root, { name: 'khroma' }, { license: 'The MIT License' }))?.licence).toBe('MIT')
    expect(readLicence(pkg(root, { name: 'nameless' }))?.licence).toBe('UNKNOWN')
  })

  it('skips a package.json with no name, as a dist folder’s', () => {
    const dir = join(root, 'dist')
    mkdirSync(dir)
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
    expect(readLicence(dir)).toBeUndefined()
  })
})

describe('dependencyDirs', () => {
  it('walks dependencies and optional ones, skipping what the app leaves out', () => {
    pkg(root, { name: 'top', dependencies: { inner: '1', 'node-addon-api': '1' }, optionalDependencies: { gone: '1' } })
    pkg(root, { name: 'inner', dependencies: { top: '1' } })
    pkg(root, { name: 'node-addon-api' })
    pkg(root, { name: '@anthropic-ai/claude-agent-sdk-darwin-arm64' })
    pkg(root, {
      name: '@anthropic-ai/claude-agent-sdk',
      optionalDependencies: { '@anthropic-ai/claude-agent-sdk-darwin-arm64': '1' },
    })
    const names = dependencyDirs(root, ['top', '@anthropic-ai/claude-agent-sdk']).map(
      (dir) => (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string }).name,
    )
    expect(names.sort()).toEqual(['@anthropic-ai/claude-agent-sdk', 'inner', 'top'])
  })

  it('fails on a dependency that isn’t installed', () => {
    pkg(root, { name: 'top', dependencies: { missing: '1' } })
    expect(() => dependencyDirs(root, ['top'])).toThrow(/Can't find missing/)
  })
})

describe('licencesOf', () => {
  it('lists each name and version once, sorted', () => {
    const b = pkg(root, { name: 'b', license: 'MIT' })
    const a = pkg(root, { name: 'a', license: 'ISC' })
    expect(licencesOf([b, a, b]).map((l) => l.name)).toEqual(['a', 'b'])
  })

  it('fails the build on a licence an MIT app can’t carry, naming the package', () => {
    const gpl = pkg(root, { name: 'gpl', license: 'GPL-3.0' })
    expect(() => licencesOf([gpl])).toThrow(/gpl@1\.0\.0 \(GPL-3\.0\)/)
  })

  it('lets the exceptions through, each with its reason', () => {
    const sdk = pkg(
      root,
      { name: '@anthropic-ai/claude-agent-sdk', license: 'SEE LICENSE IN LICENSE.md' },
      { 'LICENSE.md': '©' },
    )
    expect(EXCEPTIONS['@anthropic-ai/claude-agent-sdk']).toBeTruthy()
    expect(licencesOf([sdk])).toHaveLength(1)
  })
})

describe('mergeLicences', () => {
  it('merges main’s and the renderer’s lists, one per name and version', () => {
    const l = (name: string, version = '1.0.0') => ({ name, version, licence: 'MIT', text: '', source: '' })
    expect(mergeLicences([l('b'), l('a')], [l('a'), l('a', '2.0.0')]).map((x) => `${x.name}@${x.version}`)).toEqual([
      'a@1.0.0',
      'a@2.0.0',
      'b@1.0.0',
    ])
  })
})

describe('the app’s own', () => {
  it('can carry every package it keeps outside the bundle', () => {
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(() => licencesOf(dependencyDirs(process.cwd(), Object.keys(dependencies)))).not.toThrow()
  })

  it('credits Lobe Icons, whose logos it copied, with their MIT notice', () => {
    expect(BY_HAND.find((l) => l.name === 'Lobe Icons')?.text).toContain('Copyright (c) 2023 LobeHub')
  })
})
