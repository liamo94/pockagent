// Packs pockagent's Alfred workflow (10.7): an .alfredworkflow is a zip of the workflow's folder.
// Run `node integrations/alfred/build.mjs`, then open integrations/pockagent.alfredworkflow.
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', 'pockagent.alfredworkflow')
execFileSync('plutil', ['-lint', join(here, 'info.plist')], { stdio: 'inherit' })
execFileSync('zip', [
  '-j',
  '-q',
  '-FS',
  out,
  join(here, 'info.plist'),
  join(here, '..', 'raycast', 'assets', 'icon.png'),
])
console.log(`Wrote ${out}`)
