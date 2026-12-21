// `pnpm release` (13.1): builds pockagent, signs it with your Developer ID, notarizes it with Apple
// and staples the ticket, then checks Gatekeeper would open it. The dmg lands in dist/.
//
//   pnpm release                 sign and notarize
//   pnpm release --no-notarize   sign only, to try signing without waiting for Apple
//
// Signing uses the first "Developer ID Application" certificate in your Keychain, or
// POCKAGENT_SIGN_IDENTITY. Notarizing signs in to Apple with one of:
//   - a notarytool profile in your Keychain, APPLE_KEYCHAIN_PROFILE (default "pockagent-notary"),
//     made once with `xcrun notarytool store-credentials pockagent-notary --key <AuthKey.p8>
//     --key-id <id> --issuer <issuer>` (an App Store Connect API key, Users and Access →
//     Integrations);
//   - or that key itself, APPLE_API_KEY (the .p8's path), APPLE_API_KEY_ID and APPLE_API_ISSUER,
//     as CI does (13.3).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import console from 'node:console'
import process from 'node:process'

const notarize = !process.argv.includes('--no-notarize')

function run(command, args, options = {}) {
  console.log(`\n$ ${[command, ...args].join(' ')}`)
  return execFileSync(command, args, { stdio: 'inherit', ...options })
}

function output(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' })
}

function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

if (process.platform !== 'darwin' || process.arch !== 'arm64') fail('pnpm release runs on an Apple silicon Mac.')

// The certificate to sign with.
let identity = process.env.POCKAGENT_SIGN_IDENTITY
if (!identity) {
  const found = output('security', ['find-identity', '-v', '-p', 'codesigning']).match(
    /"(Developer ID Application: [^"]+)"/,
  )
  if (!found) fail('No "Developer ID Application" certificate in your Keychain. Download one from developer.apple.com.')
  identity = found[1]
}
console.log(`Signing as ${identity}`)

// How notarytool signs in to Apple: an API key in the environment (CI), else a Keychain profile.
const apiKey = process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER
const profile = process.env.APPLE_KEYCHAIN_PROFILE || 'pockagent-notary'
const notaryAuth = apiKey
  ? [
      '--key',
      process.env.APPLE_API_KEY,
      '--key-id',
      process.env.APPLE_API_KEY_ID,
      '--issuer',
      process.env.APPLE_API_ISSUER,
    ]
  : ['--keychain-profile', profile]
if (notarize && !apiKey) {
  try {
    // Fails fast, before a build, when the profile is missing or its key was revoked.
    output('xcrun', ['notarytool', 'history', '--keychain-profile', profile, '--output-format', 'json'])
  } catch {
    fail(
      `No working notarytool profile "${profile}". Make one with:\n  xcrun notarytool store-credentials ${profile} --key <AuthKey.p8> --key-id <id> --issuer <issuer>\nor run pnpm release --no-notarize to sign only.`,
    )
  }
}

// Build, sign and (through electron-builder, which reads APPLE_* from the environment) notarize and
// staple the app, then make the dmg around it. electron-builder takes the certificate's name
// without its kind.
const bin = (name) => join('node_modules', '.bin', name)
run(bin('electron-vite'), ['build'])
run('node', ['scripts/build-helper.mjs'])
run(
  bin('electron-builder'),
  [
    '--mac',
    '--arm64',
    '--publish',
    'never',
    `-c.mac.identity=${identity.replace(/^Developer ID Application: /, '')}`,
    `-c.mac.notarize=${notarize}`,
  ],
  { env: { ...process.env, ...(notarize && !apiKey && { APPLE_KEYCHAIN_PROFILE: profile }) } },
)

const app = join('dist', 'mac-arm64', 'pockagent.app')
// This version's, as dist/ can hold older builds.
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dmg = join('dist', `pockagent-${version}-arm64.dmg`)
// The zip auto-update downloads (13.4), made around the app after it was notarized and stapled.
const zip = join('dist', `pockagent-${version}-arm64-mac.zip`)
if (![app, dmg, zip].every(existsSync)) fail(`electron-builder finished without ${app}, ${dmg} and ${zip}.`)
// Auto-update (13.4): where to look, inside the app, and the release's description of the zip, beside
// it. Without either, nobody on this version would hear of the next. It's latest-mac.yml for a beta
// too: electron-builder names it by the version's channel for other providers, but not for GitHub's,
// and electron-updater, asking a beta release for beta-mac.yml, falls back to it.
const feed = join('dist', 'latest-mac.yml')
const appUpdate = join(app, 'Contents', 'Resources', 'app-update.yml')
if (!existsSync(feed) || !existsSync(appUpdate)) fail(`electron-builder finished without ${feed} and ${appUpdate}.`)
if (!readFileSync(feed, 'utf8').includes(`pockagent-${version}-arm64-mac.zip`))
  fail(`${feed} doesn't describe pockagent-${version}-arm64-mac.zip.`)

// The bundled code runs from inside the signed app, offline (13.14), before the dmg goes to Apple.
run('node', ['scripts/check-package.mjs', app])

// LZMA where electron-builder used zlib: 102 MB where it was 135 MB (13.13). Converting drops the
// signature electron-builder gave the dmg, so it's signed again.
run('node', ['scripts/compress-dmg.mjs', dmg, identity])

// Notarize and staple the dmg too, so a downloaded dmg opens without a network check.
if (notarize) {
  run('xcrun', ['notarytool', 'submit', dmg, ...notaryAuth, '--wait'])
  run('xcrun', ['stapler', 'staple', dmg])
}

// Checks: every signature holds, the helper kept its name, and Gatekeeper accepts the app.
run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app])
run('codesign', ['--verify', '--strict', '--verbose=2', dmg])
if (!output('hdiutil', ['imageinfo', dmg]).includes('Format: ULMO')) fail(`${dmg} isn't LZMA-compressed (ULMO).`)
// codesign describes a signature on stderr.
const helper = spawnSync('codesign', ['-dv', join(app, 'Contents', 'Resources', 'helper', 'pockagent-helper')], {
  encoding: 'utf8',
}).stderr
if (!helper.includes('Identifier=co.liamo.pockagent.helper') || !helper.includes('(runtime)'))
  fail(`The helper isn't signed as co.liamo.pockagent.helper with the hardened runtime:\n${helper}`)
// The app in the zip, as auto-update unpacks it: still signed, and stapled.
const unzipped = mkdtempSync(join(tmpdir(), 'pockagent-zip-'))
try {
  run('ditto', ['-x', '-k', zip, unzipped])
  const zipped = join(unzipped, 'pockagent.app')
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', zipped])
  if (notarize) run('xcrun', ['stapler', 'validate', zipped])
} finally {
  rmSync(unzipped, { recursive: true, force: true })
}
if (notarize) {
  run('xcrun', ['stapler', 'validate', app])
  run('xcrun', ['stapler', 'validate', dmg])
  run('spctl', ['--assess', '--type', 'execute', '--verbose=2', app])
}
console.log(`\n✓ ${notarize ? 'Signed and notarized' : 'Signed (not notarized)'}: ${dmg}, ${zip} and ${feed}`)
