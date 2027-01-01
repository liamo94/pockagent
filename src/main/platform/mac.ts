import { execFile } from 'node:child_process'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { app, clipboard, ClipboardItem, desktopCapturer, systemPreferences } from 'electron'
import { openAtLine } from '@core/folders/open-at-line'
import { withAudioFile, withAudioFolder } from '@core/lib/audio-files'
import { copySelection, type Copied, type SelectionClipboard } from '@core/selection/copy-selection'
import { afinfoSeconds } from '@shared/audio'
import { isPrivateClipboard } from '../clipboard'
import { BROWSERS } from '@shared/came-from'
import { parseInstalledApps } from '@shared/apps'
import { warpUrl } from '@shared/open-in'
import { shellLine, shellWord, TERMINAL_NAMES, type TerminalId } from '@shared/terminals'
import type { Platform } from './index'
import { NotAllowed } from './not-allowed'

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

/**
 * A script that asks another app something (10.1): given up on after 5 seconds, so a busy app can't
 * keep its chip waiting, or 2 minutes when macOS may be asking you whether pockagent may.
 */
const appleEvents = async (waitForYou: boolean, script: string, ...args: string[]): Promise<string> =>
  (
    await run('osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: waitForYou ? 120_000 : 5000 })
  ).stdout.trim()

/**
 * A browser's front tab as JSON (10.1), by how its dictionary has it: Chromium's say a window is
 * incognito, Arc's too; Safari's dictionary doesn't say whether a window is private.
 */
const TAB_OF = {
  safari: `function run(argv) {
  const doc = Application(argv[0]).documents[0]
  if (!doc.exists()) return ''
  return JSON.stringify({ url: doc.url() || '', title: doc.name() || '', private: false })
}`,
  chromium: `function run(argv) {
  const win = Application(argv[0]).windows[0]
  if (!win.exists()) return ''
  const tab = win.activeTab()
  return JSON.stringify({ url: tab.url() || '', title: tab.title() || '', private: win.mode() === 'incognito' })
}`,
  arc: `function run(argv) {
  const win = Application(argv[0]).windows[0]
  if (!win.exists()) return ''
  const tab = win.activeTab()
  return JSON.stringify({ url: tab.url() || '', title: tab.title() || '', private: !!win.incognito() })
}`,
}

/** Finder's selected files and folders, as paths. */
const FINDER_SELECTION = `function run() {
  const paths = Application('com.apple.finder').selection().map((item) => {
    const url = item.url()
    if (!url.startsWith('file://')) return null
    try {
      const path = decodeURIComponent(url.slice('file://'.length))
      return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
    } catch (e) {
      return null
    }
  })
  return JSON.stringify(paths.filter(Boolean))
}`

/**
 * A new tab in a running Ghostty (1.4 has AppleScript), in the folder given, running the command
 * when there's one; "closed" when it isn't running, since a fresh one takes them as it starts.
 */
const GHOSTTY_TAB = `on run argv
  if application id "com.mitchellh.ghostty" is not running then return "closed"
  tell application id "com.mitchellh.ghostty"
    set config to {initial working directory:item 1 of argv}
    if (count of argv) > 1 then set config to config & {command:item 2 of argv}
    if (count of windows) > 0 then
      new tab in front window with configuration config
    else
      new window with configuration config
    end if
    activate
  end tell
  return "opened"
end run`

/**
 * iTerm types what it's given into a new tab of its front window, into a new window when it's
 * running with none (it stays open after its last closes), or into the window it opens as it starts
 * when it wasn't running.
 */
const ITERM_TAB = `on run argv
  set wasRunning to application id "com.googlecode.iterm2" is running
  tell application id "com.googlecode.iterm2"
    if wasRunning and (count of windows) > 0 then
      tell current window to set newTab to (create tab with default profile)
      set theSession to current session of newTab
    else if wasRunning then
      create window with default profile
      set theSession to current session of current window
    else
      activate
      repeat 50 times
        if (count of windows) > 0 then exit repeat
        delay 0.1
      end repeat
      if (count of windows) = 0 then create window with default profile
      set theSession to current session of current window
    end if
    tell theSession to write text (item 1 of argv)
    activate
  end tell
end run`

/**
 * Terminal has no tab command: `do script` opens a window, or uses the one it opens as it starts
 * when it wasn't running, so there aren't two.
 */
const TERMINAL_WINDOW = `on run argv
  set wasRunning to application id "com.apple.Terminal" is running
  tell application id "com.apple.Terminal"
    if wasRunning then
      do script (item 1 of argv)
    else
      activate
      repeat 50 times
        if (count of windows) > 0 then exit repeat
        delay 0.1
      end repeat
      if (count of windows) > 0 then
        do script (item 1 of argv) in front window
      else
        do script (item 1 of argv)
      end if
    end if
    activate
  end tell
end run`

/**
 * Runs one of the scripts above, waiting up to 2 minutes, as macOS asks you the first time. Throws
 * NotAllowed when you said no (error -1743), else what went wrong.
 */
const terminalScript = async (terminal: TerminalId, script: string, ...args: string[]): Promise<string> => {
  try {
    return (await run('osascript', ['-e', script, ...args], { timeout: 120_000 })).stdout.trim()
  } catch (error) {
    const said = (error as { stderr?: string }).stderr ?? ''
    // Anything else says what went wrong in a sentence, not osascript's whole command line.
    if (!/-1743|Not authori[sz]ed to send Apple events/i.test(said)) {
      const why = said
        .trim()
        .split('\n')
        .pop()
        ?.replace(/^\d+:\d+: execution error: /, '')
      throw new Error(`Couldn’t open ${TERMINAL_NAMES[terminal]}${why ? `: ${why}` : '.'}`, { cause: error })
    }
    throw new NotAllowed(
      `macOS didn’t let pockagent open ${TERMINAL_NAMES[terminal]}. ` +
        'Allow it in System Settings → Privacy & Security → Automation.',
      { cause: error },
    )
  }
}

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
  openAtLine: async (path, line, column, bundleId) => {
    const how = openAtLine(bundleId, path, line, column)
    if (!how) return false
    // The link goes to the build Settings picks, not whichever registered the scheme last.
    if ('url' in how) await run('open', ['-b', bundleId, how.url])
    else if ('file' in how) await run(how.file, how.args)
    else {
      const app = await mac.appPath(bundleId)
      if (!app) throw new Error(`No app for ${bundleId}`)
      await run(join(app, how.inApp), how.args)
    }
    return true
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
    try {
      return await withAudioFile(`in${/\.[^.]+$/.exec(name)?.[0] ?? ''}`, data, async (from, folder) => {
        const to = join(folder, 'out.m4a')
        // AAC at 24 kbps, one channel, 16 kHz: what speech needs, and what transcription models
        // listen at anyway.
        await run('afconvert', ['-f', 'm4af', '-d', 'aac@16000', '-c', '1', '-b', '24000', from, to])
        return new Uint8Array(await readFile(to))
      })
    } catch (error) {
      throw new Error(`${name} couldn’t be made small enough to transcribe.`, { cause: error })
    }
  },
  soundtrack: async (video, name, signal) => {
    try {
      return await withAudioFolder(async (folder) => {
        const source = 'path' in video ? video.path : join(folder, `video${/\.[^.]+$/.exec(name)?.[0] ?? ''}`)
        if ('data' in video) await writeFile(source, video.data, { mode: 0o600 })
        // AVFoundation takes the sound out as it is, then afconvert makes it speech quality, as
        // shrinkAudio does: an hour of a video's sound is a couple of hundred MB, and 11 MB after.
        const sound = join(folder, 'sound.m4a')
        await run('avconvert', ['--source', source, '--preset', 'PresetAppleM4A', '--output', sound, '--replace'], {
          timeout: 30 * 60_000,
          ...(signal ? { signal } : {}),
        })
        const small = join(folder, 'small.m4a')
        await run('afconvert', ['-f', 'm4af', '-d', 'aac@16000', '-c', '1', '-b', '24000', sound, small])
        return new Uint8Array(await readFile(small))
      })
    } catch (error) {
      if (signal?.aborted) throw new Error(`Stopped transcribing ${name}.`, { cause: error })
      throw new Error(`The sound couldn’t be taken out of ${name}. It may have none.`, { cause: error })
    }
  },
  splitAudio: (data, name, seconds) =>
    withAudioFile(`in${/\.[^.]+$/.exec(name)?.[0] ?? ''}`, data, async (from, folder) => {
      const total = afinfoSeconds((await run('afinfo', [from])).stdout)
      if (!total) throw new Error(`How long ${name} is couldn’t be read, so it can’t be cut into parts.`)
      const parts: Uint8Array[] = []
      for (let start = 0; start < total; start += seconds) {
        const to = join(folder, `part${parts.length}.m4a`)
        const length = String(Math.min(seconds, total - start))
        await run(
          'avconvert',
          ['--source', from, '--preset', 'PresetAppleM4A', '--output', to, '--replace'].concat([
            '--start',
            String(start),
            '--duration',
            length,
          ]),
        )
        parts.push(new Uint8Array(await readFile(to)))
      }
      return parts
    }),
  audioSeconds: (data, name) =>
    withAudioFile(`in${/\.[^.]+$/.exec(name)?.[0] ?? ''}`, data, async (file) =>
      afinfoSeconds((await run('afinfo', [file])).stdout),
    ).catch(() => null), // a format it doesn't read, like Ogg
  quarantine: async (path) => {
    // Flags, then when (seconds since 1970, in hex), then who. Gatekeeper checks it the first time
    // the file, or an app or script in it, is opened.
    const value = `0081;${Math.floor(Date.now() / 1000).toString(16)};pockagent;`
    await run('xattr', ['-w', 'com.apple.quarantine', value, path]).catch(() => {})
  },
  // Spotlight knows every installed app by its bundle ID.
  appPath: async (bundleId) => {
    const found = await run('mdfind', [`kMDItemCFBundleIdentifier == '${bundleId.replace(/'/g, '')}'`]).catch(
      () => null,
    )
    return found?.stdout.split('\n').find((path) => path.endsWith('.app')) ?? null
  },
  openInTerminal: async (terminal, folder, command) => {
    switch (terminal) {
      case 'ghostty': {
        // A running Ghostty ignores arguments given to it, so it's asked for a tab. When it isn't
        // running, or won't say (you said no, or turned off its macos-applescript setting), a new
        // one (-n) takes the folder and command.
        // Ghostty runs the command through a shell, so a path that needs quotes gets them. A plain
        // one goes as it is: its `shell:` prefix doesn't work here (tried).
        const shellCommand = command ? [shellWord(command)] : []
        const tab = await terminalScript(terminal, GHOSTTY_TAB, folder, ...shellCommand).catch(() => null)
        if (tab === 'opened') return
        const then = command ? ['-e', command] : []
        await run('open', ['-na', 'Ghostty', '--args', `--working-directory=${folder}`, ...then])
        return
      }
      case 'warp':
        // Its link opens a tab, but can't run anything (commandTerminal never gives it a command).
        await run('open', [warpUrl(folder)])
        return
      case 'iterm':
      case 'terminal': {
        const bundleId = terminal === 'iterm' ? 'com.googlecode.iterm2' : 'com.apple.Terminal'
        const running = await run('pgrep', ['-xq', terminal === 'iterm' ? 'iTerm2' : 'Terminal']).then(
          () => true,
          () => false,
        )
        // Given only a folder, `open -b` opens a window in it without needing to be scripted: for
        // Terminal, a closed iTerm, and an open one that can't be (you said no to a tab).
        const window = async (): Promise<void> => void (await run('open', ['-b', bundleId, folder]))
        if (!command && (terminal === 'terminal' || !running)) return window()
        const script = terminalScript(
          terminal,
          terminal === 'iterm' ? ITERM_TAB : TERMINAL_WINDOW,
          shellLine(folder, command),
        )
        await (command ? script : script.catch(window))
        return
      }
    }
  },
  // lsappinfo lists apps front to back, so this works whether or not pockagent's window has come
  // forward yet: the first that isn't pockagent.
  frontmostApp: async () => {
    const { stdout } = await run('lsappinfo', ['visibleProcessList'])
    for (const asn of [...stdout.matchAll(/ASN:0x[0-9a-f]+-0x[0-9a-f]+/gi)].slice(0, 3).map((m) => m[0])) {
      const info = (await run('lsappinfo', ['info', '-only', 'pid', '-only', 'bundleid', '-only', 'name', asn])).stdout
      const pid = Number(/pid = (\d+)/.exec(info)?.[1])
      const bundleId = /bundleID="([^"]+)"/.exec(info)?.[1]
      const name = /^"([^"]+)" ASN/m.exec(info)?.[1]
      if (pid === process.pid || !bundleId || !name) continue
      return { name, bundleId }
    }
    return null
  },
  browserTab: async (bundleId, waitForYou = false) => {
    const kind = BROWSERS[bundleId]?.kind
    if (!kind) return null
    const said = await appleEvents(waitForYou, TAB_OF[kind], bundleId)
    return said ? (JSON.parse(said) as { url: string; title: string; private: boolean }) : null
  },
  installedApps: async () => {
    const folders = ['/Applications', '/System/Applications', join(app.getPath('home'), 'Applications')]
    const { stdout } = await run('mdfind', [
      ...folders.flatMap((folder) => ['-onlyin', folder]),
      '-attr',
      'kMDItemCFBundleIdentifier',
      '-attr',
      'kMDItemDisplayName',
      "kMDItemContentType == 'com.apple.application-bundle'",
    ])
    return parseInstalledApps(stdout)
  },
  finderSelection: async (waitForYou = false) =>
    JSON.parse((await appleEvents(waitForYou, FINDER_SELECTION)) || '[]') as string[],
}
