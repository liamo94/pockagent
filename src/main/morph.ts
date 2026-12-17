import { setTimeout as sleep } from 'node:timers/promises'
import { BrowserWindow, type Rectangle } from 'electron'
import { morphFrame } from '@core/window/placement'
import { MORPH_EASING, MORPH_MS } from '@shared/window-motion'

/** Room around the panel for its shadow. */
const SHADOW_MARGIN = 60
/** A frame on a 60 Hz screen: the stand-in and the chat window overlap for one at each end, so neither blinks. */
const FRAME_MS = 16
/** Longer than any step should take: past this the chat window just changes size, as without the morph. */
const PATIENCE_MS = 250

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
  private loaded: Promise<boolean> = Promise.resolve(false)
  /** The morph under way; `stop` aborts it. */
  private current: AbortController | undefined

  /**
   * The see-through window, made the first time it's needed: never with Reduce Motion, and after the
   * chat window, so that one stays the first (scripts and tests look for it there).
   */
  private made(): BrowserWindow {
    if (this.ghost && !this.ghost.isDestroyed()) return this.ghost
    const ghost = new BrowserWindow({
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
    // Over the chat window, which floats, and never in the way of the mouse. It never takes focus,
    // so it needn't change the app's kind to show over full-screen apps, which flickers its windows.
    ghost.setAlwaysOnTop(true, 'pop-up-menu')
    ghost.setIgnoreMouseEvents(true)
    ghost.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    this.loaded = new Promise((resolve) => ghost.webContents.once('did-finish-load', () => resolve(true)))
    void ghost.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
    this.ghost = ghost
    return ghost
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
    this.current?.abort()
    const run = new AbortController()
    this.current = run
    const { signal } = run
    // Each step gives up if the morph is stopped (it throws) or takes too long (false).
    const step = <T>(promise: Promise<T>, ms = PATIENCE_MS): Promise<T | false> =>
      Promise.race([promise, sleep(ms, false as const, { signal })])
    const frame = morphFrame(from, to, SHADOW_MARGIN)
    try {
      const ghost = this.made()
      if (!(await step(this.loaded))) return this.giveUp(run)
      ghost.setOpacity(0)
      ghost.setBounds(frame.frame)
      ghost.showInactive()
      // Drawn before it can be seen, so it never shows a frame from last time, while the content fades.
      const placed = await step(
        ghost.webContents.executeJavaScript(`place(${JSON.stringify(frame.from)}, ${JSON.stringify(look)})`),
      )
      if (placed === false || !(await step(ready))) return this.giveUp(run)
      ghost.setOpacity(1)
      await sleep(FRAME_MS, undefined, { signal })
      covered()
      const args = [frame.from, frame.to, MORPH_MS, MORPH_EASING].map((arg) => JSON.stringify(arg)).join(', ')
      return (await step(ghost.webContents.executeJavaScript(`morph(${args})`), MORPH_MS + PATIENCE_MS)) === true
    } catch {
      return this.giveUp(run)
    }
  }

  /** The stand-in goes, unless a newer morph has it. */
  private giveUp(run: AbortController): false {
    if (this.current === run) this.hide()
    return false
  }

  /** Once the chat window is back under it: a frame with both showing, so neither blinks, then it goes. */
  async done(): Promise<void> {
    await sleep(FRAME_MS)
    this.hide()
  }

  /** Stops a morph where it is (the window is hiding, or turning into the answer view). */
  stop(): void {
    this.current?.abort()
    this.hide()
  }

  private hide(): void {
    if (this.ghost && !this.ghost.isDestroyed()) this.ghost.hide()
  }
}
