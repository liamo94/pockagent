import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, autoUpdater as squirrel } from 'electron'
import electronUpdater from 'electron-updater'
import { clearInstalledDownload, updaterCacheName } from '@core/updates/installed-download'
import type { UpdateFeed } from '@core/updates/updates'

/**
 * GitHub's releases as core's UpdateFeed (13.4), through electron-updater. It reads where to look
 * from app-update.yml, which electron-builder writes into the app from electron-builder.yml's
 * `publish`, and each release's latest-mac.yml, which CI uploads.
 * Squirrel.Mac installs the zip, and only over an app signed with the same Developer ID, so a
 * development build never updates.
 */
export function githubReleases(onQuitting: () => void): UpdateFeed {
  // electron-updater is CommonJS: its named export lives on the default one once bundled.
  const { autoUpdater } = electronUpdater
  autoUpdater.autoDownload = true
  // Quitting installs a downloaded version, so Restart to update is only ever a shortcut.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.autoRunAppAfterInstall = true
  // Only full releases, and never back to an older one: there are no beta builds (Liam, 21
  // December 2026), so a release marked a prerelease on GitHub is never offered.
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  // Its log goes to the terminal in development only; the status says what went wrong.
  autoUpdater.logger = app.isPackaged && !process.env.POCKAGENT_UPDATE_URL ? null : console
  // Trying updates without GitHub: a folder of latest-mac.yml and a zip, served over HTTP.
  if (process.env.POCKAGENT_UPDATE_URL)
    autoUpdater.setFeedURL({ provider: 'generic', url: process.env.POCKAGENT_UPDATE_URL })
  // Installing closes every window before it quits, and the chat window only hides unless it's quitting.
  squirrel.on('before-quit-for-update', onQuitting)
  return {
    check: async () => {
      const result = await autoUpdater.checkForUpdates()
      if (!result?.isUpdateAvailable || !result.downloadPromise) return null
      return { version: result.updateInfo.version, downloaded: staged(result.downloadPromise) }
    },
    onProgress: (listener) => autoUpdater.on('download-progress', (progress) => listener(progress.percent)),
    install: () => autoUpdater.quitAndInstall(),
  }
}

/**
 * Removes the second copy of the update that's now running from electron-updater's cache, in
 * ~/Library/Caches (core/updates/installed-download.ts). At launch, before any check.
 */
export function clearInstalledUpdate(): void {
  try {
    const name = updaterCacheName(readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf8'))
    if (name) clearInstalledDownload(join(homedir(), 'Library', 'Caches', name), app.getVersion())
  } catch {
    // It's only space: the next update's download clears the folder anyway.
  }
}

/** A development build's: nothing to check, since Squirrel only updates a signed, installed app. */
export const noUpdates: UpdateFeed = {
  check: async () => null,
  onProgress: () => {},
  install: () => {},
}

/**
 * Settles once Squirrel.Mac has the update ready to install. electron-updater's download finishes
 * when it has handed the zip to Squirrel, before Squirrel has unpacked it and checked its
 * signature, and a zip Squirrel refuses would otherwise still read as ready, with Restart doing
 * nothing.
 */
function staged(download: Promise<unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      squirrel.off('update-downloaded', ready)
      squirrel.off('error', failed)
    }
    const ready = (): void => {
      stop()
      resolve()
    }
    const failed = (error: Error): void => {
      stop()
      reject(error)
    }
    squirrel.on('update-downloaded', ready)
    squirrel.on('error', failed)
    download.catch(failed)
  })
}
