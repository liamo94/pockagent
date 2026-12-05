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

  // Not built yet: placeholders for roadmap features, so callers can be written against them.
  /** The text selected in the app you came from (ROADMAP.md, Phase 4: act on selected text). */
  selectedText(): Promise<string | null>
  /** A screenshot of a region you pick, as PNG bytes (Phase 4: screenshot to ask). */
  captureScreen(): Promise<Uint8Array | null>
  /** The app you came from, and its page if it's a browser (Phase 10: context from your Mac). */
  frontmostApp(): Promise<FrontmostApp | null>
}

export interface FrontmostApp {
  name: string
  bundleId?: string
  /** The open page's address and title, for browsers. */
  page?: { url: string; title: string }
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
  selectedText: notYet,
  captureScreen: notYet,
  frontmostApp: notYet,
}

export const platform: Platform = process.platform === 'darwin' ? mac : fallback
