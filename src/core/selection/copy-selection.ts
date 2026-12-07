/**
 * Copying another app's selection by pressing ⌘C there, for apps the Accessibility API can't read,
 * and putting back what was on the clipboard afterwards. main/platform/mac.ts supplies the real
 * clipboard and keystroke; tests supply fakes.
 */

/** The clipboard, as copySelection needs it. `Saved` is everything on it, read out to put back. */
export interface SelectionClipboard<Saved> {
  save(): Promise<Saved>
  restore(saved: Saved): Promise<void>
  readText(): Promise<string>
  /** Whether it holds something a password manager marked concealed or transient (nspasteboard.org). */
  isPrivate(): Promise<boolean>
}

/** What pressing ⌘C did, from the clipboard's change count (macOS: `NSPasteboard.changeCount`). */
export interface Copied {
  /** The count went up within the wait, so the app copied something. */
  changed: boolean
  /** The count when the wait ended, to notice a copy that comes later. */
  count: number
  /**
   * The custom data a Chromium app put with its copy (`org.chromium.web-custom-data`), empty when
   * there's none. VS Code and its forks say there whether the copy is a whole line they copied
   * because nothing was selected.
   */
  webCustomData: Uint8Array
}

export interface CopySelectionDeps<Saved> {
  clipboard: SelectionClipboard<Saved>
  /** Presses ⌘C in the frontmost app and waits, up to half a second, for the clipboard to change. */
  pressCopy(): Promise<Copied>
  /** Whether the clipboard changes from `count` within a second or so: an app that copies late. */
  changesAfter(count: number): Promise<boolean>
  sleep(ms: number): Promise<void>
}

/**
 * How long the copied text gets to land once the count has gone up: 25 looks, 20ms apart. An app
 * clears the clipboard before it writes, and the count goes up at the clear.
 */
const LOOKS = 25
const LOOK_EVERY = 20

/**
 * The selected text, or null if nothing was copied. Throws when the clipboard holds a password:
 * putting it back would count as a new copy, so the password manager wouldn't clear it later.
 *
 * The clipboard is only touched when the app copied, so nothing selected leaves it as it was. An
 * app that copies after the wait would leave the selection on your clipboard, so it's put back
 * then too, in the background.
 */
export async function copySelection<Saved>({
  clipboard,
  pressCopy,
  changesAfter,
  sleep,
}: CopySelectionDeps<Saved>): Promise<string | null> {
  if (await clipboard.isPrivate()) {
    throw new Error(
      'Your clipboard holds a password, so pockagent won’t copy the selection over it. Copy something else, then try again.',
    )
  }
  const saved = await clipboard.save()
  let copied: Copied
  try {
    copied = await pressCopy()
  } catch (error) {
    // It may have failed after the app copied.
    await clipboard.restore(saved)
    throw error
  }
  if (!copied.changed) {
    void changesAfter(copied.count)
      .then((late) => (late ? clipboard.restore(saved) : undefined))
      .catch(() => {})
    return null
  }
  try {
    if (copiedEmptySelection(copied.webCustomData)) return null
    for (let i = 0; i < LOOKS; i++) {
      const text = await clipboard.readText()
      if (text) return text
      await sleep(LOOK_EVERY)
    }
    return null
  } finally {
    await clipboard.restore(saved)
  }
}

/**
 * Whether a Chromium app's custom clipboard data says the copy was made with nothing selected.
 * VS Code puts `vscode-editor-data`, JSON with `isFromEmptySelection`, there when it copies the
 * line you're on. Chromium writes the data as UTF-16, so it's read that way.
 */
export function copiedEmptySelection(webCustomData: Uint8Array): boolean {
  if (webCustomData.byteLength === 0) return false
  const text = new TextDecoder('utf-16le').decode(webCustomData)
  return /"isFromEmptySelection"\s*:\s*true/.test(text)
}
