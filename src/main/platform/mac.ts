import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { app, clipboard, ClipboardItem, systemPreferences } from 'electron'
import type { Platform } from './index'
import { notYet } from './not-yet'

const run = promisify(execFile)

/** The focused text's selection, through the Accessibility API. Many native apps answer; browsers and Electron apps often don't. */
const AX_SELECTION = `function run() {
  const front = Application('System Events').applicationProcesses.whose({ frontmost: true })[0]
  try {
    const text = front.attributes.byName('AXFocusedUIElement').value().attributes.byName('AXSelectedText').value()
    return typeof text === 'string' ? text : ''
  } catch (e) {
    return ''
  }
}`

/**
 * Presses ⌘C in the frontmost app. The shortcut that got us here may still be held, and its keys
 * would turn this into ⌃⌥⌘C, so wait (up to a second) for them to come up first.
 */
const PRESS_COPY = `ObjC.import('AppKit')
function run() {
  const held = (1 << 17) | (1 << 18) | (1 << 19) | (1 << 20)
  for (let i = 0; i < 50 && ($.NSEvent.modifierFlags & held); i++) delay(0.02)
  Application('System Events').keystroke('c', { using: 'command down' })
}`

const jxa = async (script: string): Promise<string> =>
  (await run('osascript', ['-l', 'JavaScript', '-e', script])).stdout.replace(/\n$/, '')

/** What's on the clipboard, every type read out now, since a read item's data can't be fetched once it changes. */
async function saveClipboard(): Promise<ClipboardItem[]> {
  const items = await clipboard.read().catch(() => [])
  return Promise.all(
    items.map(
      async (item) =>
        new ClipboardItem(
          Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)]))),
        ),
    ),
  )
}

/** Copies the selection with ⌘C, for apps the Accessibility API can't read, and puts back what was on the clipboard. */
async function copySelection(): Promise<string | null> {
  const saved = await saveClipboard()
  clipboard.clear()
  try {
    await jxa(PRESS_COPY)
    // The app copies in its own time; half a second is plenty, and nothing means nothing was selected.
    for (let i = 0; i < 25; i++) {
      const text = await clipboard.readText()
      if (text) return text
      await sleep(20)
    }
    return null
  } finally {
    if (saved.length > 0) await clipboard.write(saved).catch(() => {})
    else clipboard.clear()
  }
}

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
  selectedText: async () => {
    const text = await jxa(AX_SELECTION).catch(() => '')
    return text.trim() ? text : copySelection()
  },
  captureScreen: notYet,
  frontmostApp: notYet,
}
