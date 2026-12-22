import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join } from 'node:path'
import { EDITORS, type EditorId } from '@shared/editors'
import { nativeImage, shell } from 'electron'
import { isPackage } from '@core/folders/working-folder'
import { openInApp, OPEN_IN_APPS, warpUrl, type OpenInApp, type OpenInAppId, type OpenInChoice } from '@shared/open-in'
import { platform } from './platform'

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
      // one. Twice the 16 pt row's 2x, so it stays sharp scaled down.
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
      case 'ghostty':
        return await platform.openInGhostty(folder)
      case 'warp':
        return await shell.openExternal(warpUrl(folder))
      default:
        return await platform.openWith(folder, installed?.bundleId ?? target.bundleIds[0]!)
    }
  } catch {
    throw new Error(`Couldn’t open the folder in ${target.name}. Is it still installed?`)
  }
}

/** Kinds macOS runs, or installs, when they're opened: never opened from Find file, only shown. */
const RUNS = new Set([
  '.app',
  '.command',
  '.tool',
  '.terminal',
  '.pkg',
  '.mpkg',
  '.workflow',
  '.scpt',
  '.applescript',
  '.jar',
])

/**
 * Opens a file from Find file in folder… in the editor Settings picks, or its default app. A file
 * that would run (a script marked executable, an app, a .command) is shown in Finder instead, as a
 * link to one is.
 */
export async function openFile(path: string, editor: EditorId): Promise<void> {
  const info = await stat(path).catch(() => null)
  if (!info) throw new Error(`${basename(path)} isn’t there any more.`)
  const { name, bundleId } = EDITORS[editor]
  if (bundleId) {
    try {
      return await platform.openWith(path, bundleId)
    } catch {
      throw new Error(`Couldn’t open ${basename(path)} in ${name}. You can pick another editor in Settings.`)
    }
  }
  if (info.isDirectory() || RUNS.has(extname(path).toLowerCase()) || info.mode & 0o111)
    return shell.showItemInFolder(path)
  const error = await shell.openPath(path)
  if (error) throw new Error(`Couldn’t open ${basename(path)}: ${error}`)
}
