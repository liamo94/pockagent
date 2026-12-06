/**
 * Copying another app's selection by pressing ⌘C there, for apps the Accessibility API can't read,
 * and putting back what was on the clipboard afterwards. main/platform/mac.ts supplies the real
 * clipboard and keystroke; tests supply fakes.
 */

/** The clipboard, as copySelection needs it. `Saved` is everything on it, read out to put back. */
export interface SelectionClipboard<Saved> {
  save(): Promise<Saved>
  restore(saved: Saved): Promise<void>
  clear(): void
  readText(): Promise<string>
  /** Whether it holds something a password manager marked concealed or transient (nspasteboard.org). */
  isPrivate(): Promise<boolean>
}

export interface CopySelectionDeps<Saved> {
  clipboard: SelectionClipboard<Saved>
  /** Presses ⌘C in the frontmost app. */
  pressCopy(): Promise<void>
  sleep(ms: number): Promise<void>
}

/** How long the app gets to copy: 25 looks, 20ms apart. Nothing by then means nothing was selected. */
const LOOKS = 25
const LOOK_EVERY = 20

/**
 * The selected text, or null if nothing was copied. Throws when the clipboard holds a password:
 * putting it back would count as a new copy, so the password manager wouldn't clear it later.
 */
export async function copySelection<Saved>({
  clipboard,
  pressCopy,
  sleep,
}: CopySelectionDeps<Saved>): Promise<string | null> {
  if (await clipboard.isPrivate()) {
    throw new Error(
      'Your clipboard holds a password, so pockagent won’t copy the selection over it. Copy something else, then try again.',
    )
  }
  const saved = await clipboard.save()
  clipboard.clear()
  try {
    await pressCopy()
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
