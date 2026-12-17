let byPointer = false

/**
 * Notes whether the last press was the mouse's (or the trackpad's) or a key's, so a menu can tell
 * how it was opened (Liam's list): one opened with the mouse leaves no focus ring as it closes.
 */
export function trackLastPress(): void {
  window.addEventListener('pointerdown', () => (byPointer = true), { capture: true, passive: true })
  window.addEventListener('keydown', () => (byPointer = false), { capture: true, passive: true })
}

export const lastPressWasPointer = (): boolean => byPointer
