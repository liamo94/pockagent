import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// scripts/changelog.mjs (13.2): CHANGELOG.md, the notes for people using pockagent.
const script = resolve('scripts/changelog.mjs')
const dir = mkdtempSync(join(tmpdir(), 'pockagent-changelog-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

let count = 0
/** A changelog and package.json in a folder of their own. */
function files(changelog: string, version = '0.9.0'): { cwd: string; changelog: string; pkg: string } {
  const cwd = join(dir, String(count++))
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'CHANGELOG.md'), changelog)
  writeFileSync(join(cwd, 'package.json'), `{\n  "name": "pockagent",\n  "version": "${version}"\n}\n`)
  return { cwd, changelog: join(cwd, 'CHANGELOG.md'), pkg: join(cwd, 'package.json') }
}

function run(cwd: string, ...args: string[]): { ok: boolean; out: string; err: string } {
  // Without CI's skip, which a pull request labelled "no changelog" sets.
  const env = { ...process.env, CHANGELOG_SKIP: '' }
  const result = spawnSync('node', [script, ...args], { cwd, encoding: 'utf8', env })
  return { ok: result.status === 0, out: result.stdout.trim(), err: result.stderr.trim() }
}

const RELEASED = `# Changelog

## Unreleased

- Settings → About shows the version.

## 0.9.1 (3 January 2027)

- Replies stop when you press ⌘.

## 0.9.0 (20 December 2026)

The first public beta.
`

describe('CHANGELOG.md (13.2)', () => {
  it("is in shape, and package.json's version isn't behind it", () => {
    expect(run(resolve('.'), 'check')).toMatchObject({ ok: true, err: '' })
  })

  it('finds a changelog out of shape', () => {
    const { cwd } = files(
      '# Changelog\n\n## 0.9.0 (20 December 2026)\n\n- one\n\n## 0.9.1 (Jan 3)\n\n## 0.9.2 (3 Smarch 2027)\n\n- two\n',
      '0.8.0',
    )
    const { ok, err } = run(cwd, 'check')
    expect(ok).toBe(false)
    expect(err).toContain('first section should be "## Unreleased"')
    expect(err).toContain('"## 0.9.1 (Jan 3)" should read')
    expect(err).toContain("0.9.2's date has no month")
    expect(err).toContain('0.9.2 should come before 0.9.0, newest first')
    expect(err).toContain("package.json's version, 0.8.0, is older than the newest notes, 0.9.0")
  })

  it('puts a beta before its release', () => {
    const beta = RELEASED.replace('## 0.9.1 (3', '## 0.9.1-beta.2 (2 January 2027)\n\n- b\n\n## 0.9.1-beta.1 (3')
    expect(run(files(beta, '0.9.1-beta.2').cwd, 'check').ok).toBe(true)
    const wrong = RELEASED.replace('## 0.9.1 (3', '## 0.9.1-beta.1 (4 January 2027)\n\n- b\n\n## 0.9.1 (3')
    expect(run(files(wrong, '0.9.1').cwd, 'check').err).toContain('0.9.1 should come before 0.9.1-beta.1')
  })

  it('releases: Unreleased moves under the version, and package.json follows', () => {
    const { cwd, changelog, pkg } = files(RELEASED, '0.9.1')
    expect(run(cwd, 'release', '0.9.2')).toMatchObject({ ok: true })
    const text = readFileSync(changelog, 'utf8')
    expect(text).toMatch(/## Unreleased\n\n## 0\.9\.2 \(\d{1,2} [A-Z][a-z]+ \d{4}\)\n\n- Settings → About/)
    expect(readFileSync(pkg, 'utf8')).toBe('{\n  "name": "pockagent",\n  "version": "0.9.2"\n}\n')
    expect(run(cwd, 'check').ok).toBe(true)
    expect(run(cwd, 'notes', '0.9.2').out).toBe('- Settings → About shows the version.')
    // Nothing new to release, and a version that's out already.
    expect(run(cwd, 'release', '0.9.3').err).toContain('nothing under "## Unreleased"')
    expect(run(files(RELEASED, '0.9.1').cwd, 'release', '0.9.1').err).toContain('0.9.1 is out already')
    expect(run(files(RELEASED, '0.9.1').cwd, 'release', '1.0').err).toContain("isn't a version")
  })

  it("prints a version's notes for its GitHub release", () => {
    const { cwd } = files(RELEASED, '0.9.1')
    expect(run(cwd, 'notes', '0.9.0').out).toBe('The first public beta.')
    expect(run(cwd, 'notes', '0.8.0').err).toContain('no notes for 0.8.0')
  })

  it('fails a pull request that changes the app without a line under Unreleased', () => {
    const { cwd, changelog } = files(RELEASED, '0.9.1')
    const git = (...args: string[]): string =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
    git('init', '-q', '-b', 'main')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('switch', '-qc', 'change')
    const commit = (file: string, text: string): void => {
      mkdirSync(join(cwd, file, '..'), { recursive: true })
      writeFileSync(join(cwd, file), text)
      git('add', '.')
      git('commit', '-qm', file)
    }

    // Tests and docs alone need no notes.
    commit('src/core/a.test.ts', 'test')
    commit('docs/x.md', 'docs')
    expect(run(cwd, 'pr', 'main').ok).toBe(true)

    commit('src/core/a.ts', 'code')
    const missing = run(cwd, 'pr', 'main')
    expect(missing.ok).toBe(false)
    expect(missing.err).toContain('src/core/a.ts')
    expect(missing.err).toContain('"no changelog"')
    const skipped = spawnSync('node', [script, 'pr', 'main'], { cwd, env: { ...process.env, CHANGELOG_SKIP: '1' } })
    expect(skipped.status).toBe(0)

    commit('CHANGELOG.md', readFileSync(changelog, 'utf8').replace('- Settings', '- Something new.\n- Settings'))
    expect(run(cwd, 'pr', 'main').ok).toBe(true)
  })
})
