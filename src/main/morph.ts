import { BrowserWindow, type Rectangle } from 'electron'
import { morphFrame } from '@core/window/placement'
import { MORPH_EASING, MORPH_MS } from '@shared/window-motion'

/** Room around the panel for its shadow. */
const SHADOW_MARGIN = 60
/** A frame on a 60 Hz screen: the stand-in and the chat window overlap for one, so neither blinks. */
const FRAME_MS = 16
/** Longer than any of it should take: past this the chat window just changes size, as without the morph. */
const PATIENCE_MS = 250

/** `promise`, or false if it takes longer than `ms`. */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | false> =>
  Promise.race([promise, new Promise<false>((resolve) => setTimeout(() => resolve(false), ms))])
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** How the chat window's panel looks, read from its page so the stand-in matches it. */
export interface PanelLook {
  background: string
  radius: string
  dark: boolean
}

// The stand-in: one card, placed and animated by main. Opaque, because no blur shows through here.
const PAGE = `<!doctype html><html><head><style>
html, body { margin: 0; background: transparent; overflow: hidden; }
#panel { position: absolute; box-sizing: border-box; }
</style></head><body><div id="panel"></div><script>
const panel = document.getElementById('panel')
const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
const at = (r) => ({ left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' })
window.place = (rect, look) => {
  panel.getAnimations().forEach((a) => a.cancel())
  Object.assign(panel.style, at(rect), {
    background: 'rgb(from ' + look.background + ' r g b / 1)',
    borderRadius: look.radius,
    boxShadow: look.dark
      ? 'inset 0 0 0 0.5px rgb(255 255 255 / 0.14), 0 0 0 0.5px rgb(0 0 0 / 0.6), 0 16px 48px rgb(0 0 0 / 0.5)'
      : '0 0 0 0.5px rgb(0 0 0 / 0.14), 0 16px 48px rgb(0 0 0 / 0.22), 0 2px 8px rgb(0 0 0 / 0.08)',
  })
  return frame()
}
window.morph = (from, to, ms, easing) =>
  panel.animate([at(from), at(to)], { duration: ms, easing, fill: 'forwards' }).finished.then(() => true)
</script></body></html>`

/**
 * ⌘⇧E's morph (Liam's list). The chat window can't grow smoothly itself: macOS animating its frame
 * makes the page lay itself out on every frame, and changing its size while you can see it may show
 * a frame from before. So a see-through window over it draws a stand-in panel that grows or shrinks
 * from one size to the other, while the chat window, hidden under it, changes size in one step.
 */
export class Morph {
  private ghost: BrowserWindow | undefined
  /** Counts runs, so a stopped one knows it was. */
  private run = 0

  /**
   * Makes the see-through window, hidden. Main does this once the chat window's page has loaded, so
   * the chat window is always the first (scripts and tests look for it there).
   */
  create(): void {
    if (this.ghost) return
    this.ghost = new BrowserWindow({
      show: false,
      type: 'panel',
      frame: false,
      transparent: true,
      hasShadow: false,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      fullscreenable: false,
      webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, devTools: false },
    })
    // Over the chat window, which floats, and never in the way of the mouse.
    this.ghost.setAlwaysOnTop(true, 'pop-up-menu')
    this.ghost.setIgnoreMouseEvents(true)
    this.ghost.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    void this.ghost.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
  }

  /**
   * Draws the stand-in over `from` unseen, and once `ready` says to go on (the content has faded
   * out), shows it, calls `covered` (the chat window hides and changes size under it) and grows it to
   * `to`. Resolves true once it's there, still showing, for the chat window to come back before
   * `done`; false if it didn't go on, `stop` came first or it couldn't draw, maybe after `covered`.
   */
  async play(
    from: Rectangle,
    to: Rectangle,
    look: PanelLook,
    ready: Promise<boolean>,
    covered: () => void,
  ): Promise<boolean> {
    const run = ++this.run
    const ghost = this.ghost
    if (!ghost || ghost.isDestroyed() || ghost.webContents.isLoading()) return false
    const frame = morphFrame(from, to, SHADOW_MARGIN)
    try {
      ghost.setOpacity(0)
      ghost.setBounds(frame.frame)
      ghost.showInactive()
      // Drawn before it can be seen, so it never shows a frame from last time, while the content fades.
      const placed = await within(
        ghost.webContents.executeJavaScript(`place(${JSON.stringify(frame.from)}, ${JSON.stringify(look)})`),
        PATIENCE_MS,
      )
      if (!(await ready) || placed === false || run !== this.run) {
        if (run === this.run) this.done()
        return false
      }
      ghost.setOpacity(1)
      await wait(FRAME_MS)
      if (run !== this.run) return false
      covered()
      const args = [frame.from, frame.to, MORPH_MS, MORPH_EASING].map((arg) => JSON.stringify(arg)).join(', ')
      const landed = await within(ghost.webContents.executeJavaScript(`morph(${args})`), MORPH_MS + PATIENCE_MS)
      return landed === true && run === this.run
    } catch {
      return false
    }
  }

  /** Puts the stand-in away once the chat window is back under it. */
  done(): void {
    if (this.ghost && !this.ghost.isDestroyed()) this.ghost.hide()
  }

  /** Stops a morph where it is (the window is hiding, or turning into the answer view). */
  stop(): void {
    this.run++
    this.done()
  }
}
