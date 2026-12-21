// Compresses a dmg with LZMA (13.13): `node scripts/compress-dmg.mjs <dmg> [identity]`.
//
// electron-builder makes a zlib dmg (UDZO) and its settings won't take LZMA (ULMO), which macOS
// has opened since 10.15. The same app in an LZMA dmg is 102 MB where zlib's is 135 MB; it takes
// about 3 s longer to open and copy. Converting drops the dmg's signature, so with an identity
// (`pnpm release` passes its Developer ID) it's signed again, as electron-builder signed it, before
// it's notarized. src/main/compress-dmg.test.ts runs it on a small dmg.
import { execFileSync } from 'node:child_process'
import { renameSync, rmSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'

const [dmg, identity] = process.argv.slice(2)
if (!dmg?.endsWith('.dmg')) {
  console.error('Usage: node scripts/compress-dmg.mjs <dmg> [identity]')
  process.exit(1)
}

/**
 * Runs hdiutil, trying again (after 2, 4 and 6 s) when it fails: on GitHub's Macs it sometimes
 * fails at once on a dmg it handles fine a moment later. Its own error says why, so it's kept.
 */
function hdiutil(args, before = () => {}) {
  for (let attempt = 1; ; attempt++) {
    before()
    try {
      execFileSync('hdiutil', args, { stdio: ['ignore', 'ignore', 'pipe'] })
      return
    } catch (error) {
      const why = error.stderr?.toString().trim() || error.message
      if (attempt === 4) throw new Error(`hdiutil ${args[0]} failed: ${why}`, { cause: error })
      console.error(`hdiutil ${args[0]} failed, trying again: ${why}`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 2000)
    }
  }
}

const lzma = dmg.replace(/\.dmg$/, '.lzma.dmg')
// A failed convert can leave part of the dmg behind, which the next try would refuse to replace.
hdiutil(['convert', dmg, '-format', 'ULMO', '-o', lzma], () => rmSync(lzma, { force: true }))
hdiutil(['verify', lzma])
renameSync(lzma, dmg)
if (identity) execFileSync('codesign', ['--sign', identity, dmg], { stdio: 'inherit' })
