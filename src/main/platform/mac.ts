import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { app, clipboard, ClipboardItem, desktopCapturer, systemPreferences } from 'electron'
import { copySelection, type Copied, type SelectionClipboard } from '@core/selection/copy-selection'
import { afinfoSeconds } from '@shared/audio'
import { isPrivateClipboard } from '../clipboard'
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
 * Presses ⌘C in the frontmost app, then waits up to half a second for the clipboard's change count
 * to go up, and says what happened as copySelection's `Copied`, with Chromium's custom data in
 * base64. The shortcut that got us here may still be held, and its keys would turn this into
 * ⌃⌥⌘C, so it waits (up to a second) for them to come up first.
 */
const PRESS_COPY = `ObjC.import('AppKit')
function run() {
  const held = (1 << 17) | (1 << 18) | (1 << 19) | (1 << 20)
  for (let i = 0; i < 50 && ($.NSEvent.modifierFlags & held); i++) delay(0.02)
  const board = $.NSPasteboard.generalPasteboard
  // The count comes through the bridge as a string.
  const count = () => Number(board.changeCount)
  const before = count()
  Application('System Events').keystroke('c', { using: 'command down' })
  for (let i = 0; i < 25 && count() === before; i++) delay(0.02)
  const changed = count() !== before
  let custom = ''
  if (changed) {
    // The count goes up as the app clears the clipboard, a moment before it writes.
    delay(0.05)
    const data = board.dataForType('org.chromium.web-custom-data')
    if (!data.isNil()) custom = data.base64EncodedStringWithOptions(0).js
  }
  return JSON.stringify({ changed, count: count(), custom })
}`

/** Waits up to a second for the clipboard's change count to move from the one given: "changed" if it does. */
const CHANGES_AFTER = `ObjC.import('AppKit')
function run(argv) {
  const board = $.NSPasteboard.generalPasteboard
  for (let i = 0; i < 50; i++) {
    if (Number(board.changeCount) !== Number(argv[0])) return 'changed'
    delay(0.02)
  }
  return ''
}`

const jxa = async (script: string, ...args: string[]): Promise<string> =>
  (await run('osascript', ['-l', 'JavaScript', '-e', script, ...args])).stdout.replace(/\n$/, '')

/** Presses ⌘C for copySelection (PRESS_COPY). */
async function pressCopy(): Promise<Copied> {
  const { changed, count, custom } = JSON.parse(await jxa(PRESS_COPY)) as {
    changed: boolean
    count: number
    custom: string
  }
  return { changed, count, webCustomData: new Uint8Array(Buffer.from(custom, 'base64')) }
}

/** The real clipboard for copySelection. Every type is read out on save, since a read item's data can't be fetched once it changes. */
const selectionClipboard: SelectionClipboard<ClipboardItem[]> = {
  save: async () => {
    const items = await clipboard.read().catch(() => [])
    return Promise.all(
      items.map(
        async (item) =>
          new ClipboardItem(
            Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)]))),
          ),
      ),
    )
  },
  restore: async (saved) => {
    if (saved.length > 0) await clipboard.write(saved).catch(() => {})
    else clipboard.clear()
  },
  readText: () => clipboard.readText(),
  isPrivate: isPrivateClipboard,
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
  // In the background (-g), so pockagent keeps the keyboard.
  openApp: async (name, command) => {
    const [file, ...args] = command ?? []
    try {
      if (file) return void (await run(file, args))
    } catch {
      // Not installed, or it failed: opening the app may still do.
    }
    await run('open', ['-g', '-a', name])
  },
  selectedText: async () => {
    const text = await jxa(AX_SELECTION).catch(() => '')
    if (text.trim()) return text
    return copySelection({
      clipboard: selectionClipboard,
      pressCopy,
      changesAfter: async (count) => (await jxa(CHANGES_AFTER, String(count))) === 'changed',
      sleep,
    })
  },
  canCaptureScreen: () => systemPreferences.getMediaAccessStatus('screen') === 'granted',
  requestScreenPermission: () => {
    // Asking for the screen is what puts pockagent in the Screen Recording list (and prompts, the first time).
    void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => {})
  },
  captureScreen: async () => {
    const file = join(app.getPath('temp'), `pockagent-screenshot-${process.pid}-${Date.now()}.png`)
    try {
      // macOS's own picker: drag a region, or Space then click a window. -o leaves out the
      // window's shadow and -x the shutter sound.
      await run('screencapture', ['-i', '-o', '-x', file])
      return new Uint8Array(await readFile(file))
    } catch {
      return null // Esc leaves no file
    } finally {
      await rm(file, { force: true })
    }
  },
  shrinkAudio: async (data, name) => {
    const dir = await mkdtemp(join(app.getPath('temp'), 'pockagent-audio-'))
    try {
      const from = join(dir, `in${/\.[^.]+$/.exec(name)?.[0] ?? ''}`)
      const to = join(dir, 'out.m4a')
      await writeFile(from, data)
      // AAC at 24 kbps, one channel, 16 kHz: what speech needs, and what transcription models
      // listen at anyway.
      await run('afconvert', ['-f', 'm4af', '-d', 'aac@16000', '-c', '1', '-b', '24000', from, to])
      return new Uint8Array(await readFile(to))
    } catch (error) {
      throw new Error(`${name} couldn’t be made small enough to transcribe.`, { cause: error })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
  audioSeconds: async (data, name) => {
    const dir = await mkdtemp(join(app.getPath('temp'), 'pockagent-audio-'))
    try {
      const file = join(dir, `in${/\.[^.]+$/.exec(name)?.[0] ?? ''}`)
      await writeFile(file, data)
      return afinfoSeconds((await run('afinfo', [file])).stdout)
    } catch {
      return null // a format it doesn't read, like Ogg
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
  quarantine: async (path) => {
    // Flags, then when (seconds since 1970, in hex), then who. Gatekeeper checks it the first time
    // the file, or an app or script in it, is opened.
    const value = `0081;${Math.floor(Date.now() / 1000).toString(16)};pockagent;`
    await run('xattr', ['-w', 'com.apple.quarantine', value, path]).catch(() => {})
  },
  frontmostApp: notYet,
}
