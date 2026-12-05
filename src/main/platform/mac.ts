import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app, systemPreferences } from 'electron'
import type { Platform } from './index'
import { notYet } from './not-yet'

const run = promisify(execFile)

export const mac: Platform = {
  // Undoes the app.hide() from returnFocus, which would otherwise keep the window hidden.
  unhide: () => app.show(),
  // Hiding the app makes macOS activate whichever app was in front before it.
  returnFocus: () => app.hide(),
  canPaste: () => systemPreferences.isTrustedAccessibilityClient(false),
  requestPastePermission: () => {
    systemPreferences.isTrustedAccessibilityClient(true)
  },
  paste: async () => {
    await run('osascript', ['-e', 'tell application "System Events" to keystroke "v" using command down'])
  },
  openWith: async (path, bundleId) => {
    await run('open', ['-b', bundleId, path])
  },
  selectedText: notYet,
  captureScreen: notYet,
  frontmostApp: notYet,
}
