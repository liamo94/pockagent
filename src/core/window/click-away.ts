/**
 * Clicking into another app hides the window (where Settings says it should), unless that click
 * starts a drag (Liam's list, 16 December 2026): then it stays until the drag ends, so a picture
 * dragged from Finder can be dropped in. A drag that starts later, with the window hidden or behind
 * other windows, brings it back (main), and waits here the same way. The helper says when the mouse
 * button goes down and up and when a drag starts (`drag-watch`); without it, clicking away hides
 * at once, as before.
 *
 * The click that takes focus away is the button going down in the other app. Going up again with
 * no drag is a click: hide. A drag on the way: wait for it to end, then main looks at where it was
 * dropped. Losing focus with no button down (⌘Tab, a shortcut) hides after a moment, in case the
 * helper hasn't seen the button yet.
 */

/** How long a blur with no button down waits before hiding. */
export const NO_BUTTON_MS = 150
/** A drop lands a moment after the button comes up. */
export const DROP_MS = 250

export type ClickAwayActions = {
  hide: () => void
  /** A drag that started after clicking away has ended. */
  dragEnded: () => void
}

export class ClickAway {
  /** Whether the helper is reporting the mouse; off, clicking away hides at once. */
  watching = false
  private down = false
  private away: 'clicked' | 'dragging' | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private actions: ClickAwayActions) {}

  /** The window lost focus to another app. */
  blurred(): void {
    if (!this.watching) return this.actions.hide()
    this.away = 'clicked'
    this.clear()
    if (!this.down) this.timer = setTimeout(() => this.end('hide'), NO_BUTTON_MS)
  }

  /** The window has focus again, or hid: nothing to wait for. */
  reset(): void {
    this.away = null
    this.clear()
  }

  mouse(down: boolean): void {
    this.down = down
    if (!this.away) return
    this.clear()
    if (down) return
    if (this.away === 'clicked') return this.end('hide')
    this.timer = setTimeout(() => this.end('dragEnded'), DROP_MS)
  }

  /** A drag started somewhere on the Mac. True when it's the click away's own, the window still up. */
  dragged(): boolean {
    if (!this.away) return false
    this.away = 'dragging'
    this.clear()
    return true
  }

  /** The window came back for a drag: say when it ends, as for a click away's own. */
  cameBack(): void {
    this.away = 'dragging'
    this.clear()
  }

  /** The helper stopped: whatever it was waiting for won't come. */
  stopped(): void {
    this.watching = false
    this.down = false
    if (this.away) this.end('hide')
  }

  private end(action: keyof ClickAwayActions): void {
    this.reset()
    this.actions[action]()
  }

  private clear(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
