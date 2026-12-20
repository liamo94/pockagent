// electron-builder's afterPack hook (13.1): signs the Swift helper before the app is signed around
// it. electron-builder would sign it too, but as "pockagent-helper" with Electron's entitlements;
// the helper needs its own name (macOS knows it by co.liamo.pockagent.helper when it asks about your
// calendar) and its own entitlements (native/helper/entitlements.plist), so electron-builder skips it
// (signIgnore) and it's signed here. Unsigned builds (`pnpm package`) keep the ad hoc signature
// scripts/build-helper.mjs gave it.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const name = context.packager.platformSpecificBuildOptions.identity
  if (!name) return
  // electron-builder takes the certificate's name without its kind; codesign needs it, or "Liam
  // O'Donnell (TEAM)" could match an Apple Distribution certificate too.
  const identity = name.startsWith('Developer ID Application: ') ? name : `Developer ID Application: ${name}`
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const helper = join(app, 'Contents', 'Resources', 'helper', 'pockagent-helper')
  execFileSync(
    'codesign',
    [
      '--force',
      '--sign',
      identity,
      '--identifier',
      'co.liamo.pockagent.helper',
      '--options',
      'runtime',
      '--timestamp',
      '--entitlements',
      'native/helper/entitlements.plist',
      helper,
    ],
    { stdio: 'inherit' },
  )
}
