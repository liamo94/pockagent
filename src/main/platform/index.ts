import { mac } from './mac'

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
}

const fallback: Platform = {
  unhide: () => {},
  returnFocus: () => {},
  canPaste: () => false,
  requestPastePermission: () => {},
  paste: async () => {},
}

export const platform: Platform = process.platform === 'darwin' ? mac : fallback
