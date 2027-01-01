import type { TerminalId } from '@shared/terminals'
import type { AppRef } from '@shared/types'
import { mac } from './mac'
import { notYet } from './not-yet'

/** The OS-specific bits. Only macOS exists for now; other platforms get the fallback. */
export interface Platform {
  /** Undoes returnFocus so the window can show again. */
  unhide(): void
  /** Hands focus back to the app that was in front before pockagent opened. */
  returnFocus(): void
  /** Whether pockagent may send keystrokes to other apps (macOS: Accessibility access). */
  canPaste(): boolean
  /** Shows the OS prompt for that access. */
  requestPastePermission(): void
  /** Presses paste in the frontmost app. */
  paste(): Promise<void>
  /** Opens a file in the app with this ID (macOS: bundle ID), wherever it's installed. Rejects if it can't. */
  openWith(path: string, appId: string): Promise<void>
  /**
   * Opens a file at a line (and column) in the editor with this ID, for a link to code in a reply.
   * False when that editor has no way to go to a line (core/folders/open-at-line.ts); rejects if it
   * can't open it.
   */
  openAtLine(path: string, line: number, column: number | null, appId: string): Promise<boolean>
  /**
   * Starts an app: runs `command` if it's given and works, else opens the app by its name (Ollama),
   * wherever it's installed. Rejects if there's none.
   */
  openApp(name: string, command?: string[]): Promise<void>
  /**
   * The text selected in the frontmost app, or null. Needs the same access as paste. Throws a
   * readable error when it can't try, like a password on the clipboard.
   */
  selectedText(): Promise<string | null>
  /** Whether pockagent may capture the screen (macOS: Screen Recording access). */
  canCaptureScreen(): boolean
  /** Asks for that access: the OS prompt the first time, and it lists pockagent in System Settings. */
  requestScreenPermission(): void
  /** A screenshot of a region or window you pick, as PNG bytes, or null if you cancel. */
  captureScreen(): Promise<Uint8Array | null>
  /**
   * Audio made small enough to transcribe: mono M4A at speech quality, about 11 MB an hour.
   * `name` says its format. Throws when it can't read it.
   */
  shrinkAudio(data: Uint8Array, name: string): Promise<Uint8Array>
  /** How long a recording is, in seconds, or null when it can't tell. `name` says its format. */
  audioSeconds(data: Uint8Array, name: string): Promise<number | null>
  /**
   * A video's soundtrack (8.13), as audio made small enough to transcribe, like shrinkAudio's:
   * read from its path, or from its bytes when it has none. Throws a sentence to show you when it
   * has no sound or can't be read.
   */
  soundtrack(video: { path: string } | { data: Uint8Array }, name: string, signal?: AbortSignal): Promise<Uint8Array>
  /** Audio cut into M4As of `seconds` each (8.14), for telling speakers apart in a long recording. */
  splitAudio(data: Uint8Array, name: string, seconds: number): Promise<Uint8Array[]>
  /**
   * Marks a file we wrote for another app as from outside, as a browser marks a download (macOS:
   * the quarantine flag), so the OS asks before anything in it runs. Never throws.
   */
  quarantine(path: string): Promise<void>
  /** Where the app with this ID (macOS: bundle ID) is installed, or null. */
  appPath(appId: string): Promise<string | null>
  /**
   * Opens `terminal` in `folder`, running `command` (Continue on…, 8.8) or your shell (Open folder
   * in…): a new tab when it's already open and can make one (shared/terminals.ts), else a window.
   * The first tab in each app asks you whether pockagent may control it. Rejects if it can't open.
   */
  openInTerminal(terminal: TerminalId, folder: string, command?: string): Promise<void>

  /** The app in front before pockagent (10.1), or null. Never pockagent itself. */
  frontmostApp(): Promise<{ name: string; bundleId: string } | null>
  /**
   * A browser's front tab (10.1), and whether its window is private; null without one. macOS asks
   * the first time pockagent reads that browser.
   */
  browserTab(bundleId: string, waitForYou?: boolean): Promise<{ url: string; title: string; private: boolean } | null>
  /** Finder's selected files and folders, as paths (10.1). macOS asks the first time. */
  finderSelection(waitForYou?: boolean): Promise<string[]>
  /** The apps on this Mac, by name, to give a persona (10.2). */
  installedApps(): Promise<AppRef[]>
}

const fallback: Platform = {
  unhide: () => {},
  returnFocus: () => {},
  canPaste: () => false,
  requestPastePermission: () => {},
  paste: async () => {},
  openWith: async () => {
    throw new Error('Opening a file in a chosen app only works on macOS so far.')
  },
  openApp: async () => {
    throw new Error('Opening an app only works on macOS so far.')
  },
  openAtLine: async () => false,
  selectedText: notYet,
  canCaptureScreen: () => false,
  requestScreenPermission: () => {},
  captureScreen: notYet,
  shrinkAudio: async () => {
    throw new Error('Shrinking audio only works on macOS so far. Attach a file under 25 MB.')
  },
  audioSeconds: async () => null,
  soundtrack: async () => {
    throw new Error('Transcribing a video only works on macOS so far.')
  },
  splitAudio: async () => {
    throw new Error('Cutting audio into parts only works on macOS so far.')
  },
  quarantine: async () => {},
  appPath: async () => null,
  openInTerminal: async () => {
    throw new Error('Opening a terminal only works on macOS so far.')
  },
  frontmostApp: notYet,
  browserTab: notYet,
  finderSelection: async () => [],
  installedApps: async () => [],
}

export const platform: Platform = process.platform === 'darwin' ? mac : fallback
