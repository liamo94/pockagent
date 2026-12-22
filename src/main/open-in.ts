import { stat } from 'node:fs/promises'
import { nativeImage, shell } from 'electron'
import { openInApp, OPEN_IN_APPS, warpUrl, type OpenInAppId, type OpenInChoice } from '@shared/open-in'
import { platform } from './platform'

/** Finder lives with the system's own apps, where Spotlight doesn't look. */
const FINDER = '/System/Library/CoreServices/Finder.app'
/** How long the list of apps is kept before Spotlight is asked again, so one installed since shows. */
const KEEP_MS = 60_000

let found: { at: number; apps: Promise<OpenInChoice[]> } | null = null

/** The apps Open folder in… can use on this Mac, each with its icon, in OPEN_IN_APPS's order. */
export function openInApps(): Promise<OpenInChoice[]> {
  if (found && Date.now() - found.at < KEEP_MS) return found.apps
  const apps = Promise.all(
    OPEN_IN_APPS.map(async ({ id, name, bundleId, opens }) => {
      const path = opens === 'finder' ? FINDER : await platform.appPath(bundleId)
      if (!path) return null
      // QuickLook's thumbnail of an app is its own icon; app.getFileIcon gives every app the same
      // one. Twice the 16 pt row's 2x, so it stays sharp scaled down.
      const icon = await nativeImage.createThumbnailFromPath(path, { width: 64, height: 64 }).then(
        (image) => image.toDataURL(),
        () => null,
      )
      return { id, name, icon }
    }),
  ).then((apps) => apps.filter((a) => a !== null))
  found = { at: Date.now(), apps }
  return apps
}

/**
 * Opens `folder` in `appId`. Only a folder: a terminal given a script would run it. Rejects with
 * what to tell you.
 */
export async function openIn(folder: string, appId: OpenInAppId): Promise<void> {
  const target = openInApp(appId)
  if (!target) throw new Error('pockagent doesn’t know that app.')
  if (!(await stat(folder).catch(() => null))?.isDirectory())
    throw new Error('That folder isn’t there any more. Link it again from the folder chip.')
  try {
    switch (target.opens) {
      case 'finder': {
        const error = await shell.openPath(folder)
        if (error) throw new Error(error)
        return
      }
      case 'ghostty':
        return await platform.openInGhostty(folder)
      case 'warp':
        return await shell.openExternal(warpUrl(folder))
      default:
        return await platform.openWith(folder, target.bundleId)
    }
  } catch {
    throw new Error(`Couldn’t open the folder in ${target.name}. Is it still installed?`)
  }
}
