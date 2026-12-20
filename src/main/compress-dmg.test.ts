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

function zlibDmg(name: string): string {
  const folder = join(dir, `${name}-in`)
  mkdirSync(folder)
  writeFileSync(join(folder, 'notes.txt'), 'pockagent '.repeat(10_000))
  const dmg = join(dir, `${name}.dmg`)
  execFileSync('hdiutil', ['create', '-quiet', '-srcfolder', folder, '-volname', name, '-format', 'UDZO', dmg])
  return dmg
}

// hdiutil takes a few seconds for even a small dmg, so it's one test.
describe.skipIf(process.platform !== 'darwin')('compress-dmg', () => {
  it('turns a zlib dmg into a signed LZMA one with the same files in it', { timeout: 60_000 }, () => {
    const dmg = zlibDmg('plain')
    expect(format(dmg)).toBe('UDZO')
    // "-" signs ad hoc; pnpm release passes its Developer ID.
    execFileSync('node', ['scripts/compress-dmg.mjs', dmg, '-'])
    expect(format(dmg)).toBe('ULMO')
    expect(() => execFileSync('codesign', ['--verify', '--strict', dmg], { stdio: 'pipe' })).not.toThrow()
    const mount = join(dir, 'mount')
    execFileSync('hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', mount, dmg])
    try {
      expect(readFileSync(join(mount, 'notes.txt'), 'utf8')).toBe('pockagent '.repeat(10_000))
    } finally {
      execFileSync('hdiutil', ['detach', '-quiet', mount])
    }
  })
})
