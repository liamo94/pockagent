import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// scripts/compress-dmg.mjs (13.13), which `pnpm release` runs on the dmg electron-builder made.
const dir = mkdtempSync(join(tmpdir(), 'pockagent-dmg-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const format = (dmg: string): string | undefined =>
  execFileSync('hdiutil', ['imageinfo', '-plist', dmg], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).match(/<key>Format<\/key>\s*<string>([^<]+)<\/string>/)?.[1]

/** hdiutil, tried again for about a minute and a half, as the script does: XProtect can hold a dmg
 * that's just been made on GitHub's Macs (scripts/compress-dmg.mjs). */
function hdiutil(args: string[]): void {
  for (const wait of [2, 5, 10, 20, 30, 30, null]) {
    try {
      execFileSync('hdiutil', args, { stdio: ['ignore', 'ignore', 'pipe'] })
      return
    } catch (error) {
      if (wait === null) {
        const why = String((error as { stderr?: Buffer }).stderr ?? error)
        throw new Error(`hdiutil ${args[0]} failed: ${why}`, { cause: error })
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait * 1000)
    }
  }
}

function zlibDmg(name: string): string {
  const folder = join(dir, `${name}-in`)
  mkdirSync(folder)
  writeFileSync(join(folder, 'notes.txt'), 'pockagent '.repeat(10_000))
  const dmg = join(dir, `${name}.dmg`)
  // -ov: a try that failed may have left part of it.
  hdiutil(['create', '-ov', '-srcfolder', folder, '-volname', name, '-format', 'UDZO', dmg])
  return dmg
}

// hdiutil takes a few seconds for even a small dmg, so it's one test, given time for tries again.
// At about 11 s it was the slowest file in `pnpm test`, and the whole run waited on it. So it runs on
// CI's Macs (GitHub sets CI), with POCKAGENT_SLOW_TESTS=1, and whenever the script or this test
// differs from origin/main (or git can't say). `pnpm release` checks the real dmg's format and
// signature after the script too.
function changed(): boolean {
  try {
    execFileSync(
      'git',
      ['diff', '--quiet', 'origin/main', '--', 'scripts/compress-dmg.mjs', 'src/main/compress-dmg.test.ts'],
      {
        stdio: 'ignore',
      },
    )
    return false
  } catch {
    return true
  }
}
const runs = process.platform === 'darwin' && (!!(process.env.CI || process.env.POCKAGENT_SLOW_TESTS) || changed())
describe.skipIf(!runs)('compress-dmg', () => {
  it('turns a zlib dmg into a signed LZMA one with the same files in it', { timeout: 300_000 }, () => {
    const dmg = zlibDmg('plain')
    expect(format(dmg)).toBe('UDZO')
    // "-" signs ad hoc; pnpm release passes its Developer ID.
    execFileSync('node', ['scripts/compress-dmg.mjs', dmg, '-'])
    expect(format(dmg)).toBe('ULMO')
    expect(() => execFileSync('codesign', ['--verify', '--strict', dmg], { stdio: 'pipe' })).not.toThrow()
    const mount = join(dir, 'mount')
    hdiutil(['attach', '-nobrowse', '-readonly', '-mountpoint', mount, dmg])
    try {
      expect(readFileSync(join(mount, 'notes.txt'), 'utf8')).toBe('pockagent '.repeat(10_000))
    } finally {
      hdiutil(['detach', mount])
    }
  })
})
