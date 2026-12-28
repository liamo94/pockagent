// The launch check (the 10x win hunt): how long until the composer is there, on a copy of a data
// folder, first on a fresh copy (nothing of it cached yet, and any migration runs) and then again.
// The folder itself is never opened: a migration would change it, so each run copies it (APFS
// clones, instant). Compare builds on copies of the same folder, taking turns, since other work on
// the Mac moves the numbers.
// pnpm build, then: node scripts/screenshots/launch.mjs <data folder, as an absolute path> [runs]
/* global console */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import process from 'node:process'
import { launch } from './app.mjs'

const USAGE = 'Usage: launch.mjs <data folder, as an absolute path> [runs]'
const from = process.argv[2]
if (!from || !isAbsolute(from) || !existsSync(join(from, 'chats.sqlite'))) throw new Error(USAGE)
const RUNS = Number(process.argv[3] ?? 5)
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error(USAGE)

/** Milliseconds from launching to a composer on screen. */
async function composerAfter(dataDir) {
  const start = Date.now()
  const { app, page } = await launch(dataDir)
  try {
    await page.waitForSelector('[data-composer-input]', { timeout: 120_000 })
    return Date.now() - start
  } finally {
    // Not in the way of the error that got here, if there was one.
    await app.close().catch(() => {})
  }
}

const fresh = []
const again = []
for (let run = 1; run <= RUNS; run++) {
  const scratch = mkdtempSync(join(tmpdir(), 'pockagent-launch-'))
  const dir = join(scratch, 'data')
  try {
    execFileSync('cp', ['-c', '-R', from, dir])
    fresh.push(await composerAfter(dir))
    again.push(await composerAfter(dir))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log(`run ${run}: fresh copy ${fresh.at(-1)} ms, again ${again.at(-1)} ms`)
}
const summary = (list) => {
  const sorted = [...list].sort((a, b) => a - b)
  return `median ${sorted[Math.floor(sorted.length / 2)]} ms (${sorted[0]} to ${sorted.at(-1)})`
}
console.log(`Composer on screen. Fresh copy: ${summary(fresh)}. Again: ${summary(again)}.`)
