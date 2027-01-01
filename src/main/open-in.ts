import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { nativeImage, shell } from 'electron'
import { isPackage } from '@core/folders/working-folder'
import { openInApp, OPEN_IN_APPS, type OpenInApp, type OpenInAppId, type OpenInChoice } from '@shared/open-in'
import { isTerminal } from '@shared/terminals'
import { platform } from './platform'
import { NotAllowed } from './platform/not-allowed'

/** How long the list of apps is kept before Spotlight is asked again, so one installed since shows. */
const KEEP_MS = 60_000

let found: { at: number; apps: Promise<OpenInChoice[]> } | null = null

/**
 * Where `app` is installed and which build it is: the first of its bundle IDs Spotlight finds, else
 * where it usually is, for a Mac with Spotlight's indexing off. Null when it isn't there.
 */
async function locate(app: OpenInApp): Promise<{ path: string; bundleId: string } | null> {
  for (const bundleId of app.bundleIds) {
    const path = await platform.appPath(bundleId)
    if (path) return { path, bundleId }
  }
  const usual = app.app.startsWith('/') ? app.app : join('/Applications', `${app.app}.app`)
  return existsSync(usual) ? { path: usual, bundleId: app.bundleIds[0]! } : null
}

/** The apps Open folder in… can use on this Mac, each with its icon, in OPEN_IN_APPS's order. */
export function openInApps(): Promise<OpenInChoice[]> {
  if (found && Date.now() - found.at < KEEP_MS) return found.apps
  const apps = Promise.all(
    OPEN_IN_APPS.map(async (app) => {
      const where = await locate(app)
      if (!where) return null
      // QuickLook's thumbnail of an app is its own icon; app.getFileIcon gives every app the same
      // one. More than the 26 pt row's 2x, so it stays sharp scaled down.
      const icon = await nativeImage.createThumbnailFromPath(where.path, { width: 64, height: 64 }).then(
        (image) => image.toDataURL(),
        () => null,
      )
      return { id: app.id, name: app.name, bundleId: where.bundleId, icon }
    }),
  ).then((apps) => apps.filter((a) => a !== null))
  found = { at: Date.now(), apps }
  return apps
}

/**
 * Opens `folder` in `appId`. Only a folder, given in full: a terminal given a script would run it,
 * and Finder given an app (a folder to `stat`) would launch it. Rejects with what to tell you.
 */
export async function openIn(folder: string, appId: OpenInAppId): Promise<void> {
  const target = openInApp(appId)
  if (!target) throw new Error('pockagent doesn’t know that app.')
  if (!isAbsolute(folder) || isPackage(folder) || !(await stat(folder).catch(() => null))?.isDirectory())
    throw new Error('That isn’t a folder pockagent can open. Link a folder from the folder chip.')
  const installed = (await openInApps()).find((a) => a.id === appId)
  try {
    switch (target.opens) {
      case 'finder': {
        const error = await shell.openPath(folder)
        if (error) throw new Error(error)
        return
      }
      case 'terminal':
        if (!isTerminal(appId)) break
        return await platform.openInTerminal(appId, folder)
    }
    return await platform.openWith(folder, installed?.bundleId ?? target.bundleIds[0]!)
  } catch (error) {
    if (error instanceof NotAllowed) throw error
    throw new Error(`Couldn’t open the folder in ${target.name}. Is it still installed?`, { cause: error })
  }
}
