// Builds pockagent's Swift helper (native/helper) into out/helper, when its source has changed.
// It needs the Xcode command line tools (xcode-select --install). On other platforms it does nothing.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const SOURCE = 'native/helper'
const OUT = 'out/helper/pockagent-helper'

if (process.platform !== 'darwin') process.exit(0)

const sources = readdirSync(SOURCE)
  .filter((name) => name.endsWith('.swift'))
  .map((name) => join(SOURCE, name))
const newest = Math.max(...[...sources, 'scripts/build-helper.mjs'].map((path) => statSync(path).mtimeMs))
if (existsSync(OUT) && statSync(OUT).mtimeMs > newest) process.exit(0)

mkdirSync('out/helper', { recursive: true })
process.stdout.write('Building the Swift helper…\n')
// Apple Intelligence needs Apple silicon and macOS 26, so that's all it's built for.
execFileSync('xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macos26.0', ...sources, '-o', OUT], {
  stdio: 'inherit',
})
