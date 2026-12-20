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
const PLIST = join(SOURCE, 'Info.plist')
const newest = Math.max(...[...sources, PLIST, 'scripts/build-helper.mjs'].map((path) => statSync(path).mtimeMs))
if (existsSync(OUT) && statSync(OUT).mtimeMs > newest) process.exit(0)

mkdirSync('out/helper', { recursive: true })
process.stdout.write('Building the Swift helper…\n')
// Built for Apple silicon on macOS 15 and later (13.1); Apple Intelligence and SpeechAnalyzer need
// macOS 26, so the helper checks for them when it runs. Its Info.plist
// goes inside the binary, so macOS can name it when it asks about your calendar (9.10). Each rebuild
// is a new program to macOS, so in development it may ask again after one.
const plist = ['-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', PLIST]
execFileSync('xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macos15.0', ...sources, ...plist, '-o', OUT], {
  stdio: 'inherit',
})
// Signed again (ad hoc) under its bundle ID, so the signature covers the Info.plist and macOS knows
// it by that name rather than the file's.
execFileSync('codesign', ['--sign', '-', '--force', '--identifier', 'co.liamo.pockagent.helper', OUT], {
  stdio: 'inherit',
})
