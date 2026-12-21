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

/** hdiutil, tried again after 2 and 4 s, as the script does: on GitHub's Macs it now and then fails
 * at once, then works. */
function hdiutil(args: string[]): void {
  for (let attempt = 1; ; attempt++) {
    try {
      execFileSync('hdiutil', args, { stdio: ['ignore', 'ignore', 'pipe'] })
      return
    } catch (error) {
      if (attempt === 3) {
        const why = String((error as { stderr?: Buffer }).stderr ?? error)
        throw new Error(`hdiutil ${args[0]} failed: ${why}`, { cause: error })
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 2000)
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
describe.skipIf(process.platform !== 'darwin')('compress-dmg', () => {
  it('turns a zlib dmg into a signed LZMA one with the same files in it', { timeout: 120_000 }, () => {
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
