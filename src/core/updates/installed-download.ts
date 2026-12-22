import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions } from '@shared/updates'

/**
 * electron-updater keeps each update it downloads twice in its cache folder
 * (~/Library/Caches/pockagent-updater): `update.zip`, which the next update compares against to
 * download only what changed, and `pending/`, the copy Squirrel.Mac installs. Once that version
 * is the one running, `pending/` is a second copy of a 120 MB zip that stays until the next
 * update. This removes it then, and leaves one that's still waiting to be installed.
 * True when it removed it.
 */
export function clearInstalledDownload(cacheDir: string, running: string): boolean {
  const pending = join(cacheDir, 'pending')
  let fileName: unknown
  try {
    fileName = (JSON.parse(readFileSync(join(pending, 'update-info.json'), 'utf8')) as { fileName?: unknown }).fileName
  } catch {
    return false
  }
  // The zip's name keeps its version (electron-builder.yml): pockagent-0.9.1-arm64-mac.zip.
  const version = typeof fileName === 'string' ? /-(\d+\.\d+\.\d+)-/.exec(fileName)?.[1] : undefined
  if (!version || compareVersions(version, running) > 0) return false
  rmSync(pending, { recursive: true, force: true })
  return true
}

/** The cache folder's name, from the app-update.yml electron-builder writes into a release. */
export function updaterCacheName(appUpdateYml: string): string | null {
  return /^updaterCacheDirName:\s*(\S+)\s*$/m.exec(appUpdateYml)?.[1] ?? null
}
