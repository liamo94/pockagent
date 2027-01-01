import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  app,
  BrowserWindow,
  dialog,
  screen,
  shell,
  systemPreferences,
  type OpenDialogOptions,
  type Point,
  type Rectangle,
  type MessageBoxOptions,
  type SaveDialogOptions,
} from 'electron'
import { IPC } from '@shared/api'
import { localeSwitch } from '@shared/locale'
import type { AppEvent } from '@shared/types'
import type { AppState } from '@core/settings/app-state'
import { clamp, glidedTo, nudged, placedAt, resized, screensKey, snapped, stepped } from '@core/window/placement'
import { ClickAway } from '@core/window/click-away'
import type { RunHelper } from '@core/ai/harness/helper/helper'
import { PREVIEW_SCHEME } from '@shared/html-preview'
import type { ClickAwayChoice, WindowOpens } from '@shared/settings'
import { nudgeStep, type NudgeDirection, type WindowPlace } from '@shared/window-move'
import { WINDOW_PRESETS, WINDOW_STEP, type WindowSize } from '@shared/window-size'
import { fadeOpacity, growOrigin, HIDE_MS, OPEN_MS } from '@shared/window-motion'
import { Morph, type PanelLook } from './morph'
import { platform } from './platform'
import { devServerUrl } from './dev-server'

type Mode = 'compact' | 'expanded'

/** The usual smallest size. The compact answer view goes smaller, down to one line. */
const MIN_SIZE = [360, 320] as const
/** The compact answer view: as wide as Spotlight, and as tall as what it shows. */
const QUICK_WIDTH = 600
const QUICK_MIN_HEIGHT = 56
/** How much of the screen's height a long answer can take before it scrolls. */
const QUICK_MAX_SHARE = 0.6
/** ⌘⇧E waits this long for the content to fade out (App.tsx) before changing size. */
const FADE_OUT_MS = 70
/** How often a fade sets the window's opacity: a frame on a 120 Hz screen. */
const FRAME_MS = 8
/**
 * How long a jump (⌃⇧⌘ and an arrow, ⌘K's "Move window…") slides the window, so you see where it
 * went.
 */
const GLIDE_MS = 120
/** How long the morph waits to read the page's panel before changing size without it. */
const LOOK_MS = 250

/**
 * Where to open: next to the mouse (hotkey), under the menu bar icon (click), or where it was when
 * it hid ('same'), for coming back after getting out of the way.
 */
export type Anchor = { type: 'cursor' } | { type: 'tray'; bounds: Rectangle } | { type: 'same' }

/**
 * The one chat window. It's created hidden at launch and kept alive, so the hotkey shows it
 * instantly. Like Mangle, it hides on Esc or when you click into another app.
 */
export class ChatWindow {
  readonly win: BrowserWindow
  private expanded = false
  /** Expanding or collapsing waits for the content to fade out; a second ⌘⇧E meanwhile undoes it. */
  private expandTo: boolean | undefined
  private expandTimer: NodeJS.Timeout | undefined
  /** ⌘⇧E's morph (Liam's list), and whether one's under way: pressed again meanwhile, it goes back after. */
  private morph = new Morph()
  private morphing = false
  private toggleAgain = false
  /** Counts morphs, so one stopped (stopMorph) leaves the window alone after. */
  private morphRun = 0
  private pinned: boolean
  /** Shrunk to the compact answer view (quick answers, acting on selected text). */
  private quick = false
  private quitting = false
  /** How many dialogs or macOS prompts are open, so the window stays when it loses focus to them. */
  private asking = 0
  /**
   * Quick Look is showing a file, so the window stays when the panel takes focus, until it gets it
   * back or another app takes over.
   */
  private previewing = false
  /** Where the next opening grows from, on screen: the cursor or the menu bar icon; null for the centre. */
  private growFrom: Point | null = null
  private fadeTimer: NodeJS.Timeout | undefined
  private glideTimer: NodeJS.Timeout | undefined
  /** Where a glide is going, so a second jump while it slides starts from there: ← then ↑ is a corner. */
  private gliding: Rectangle | undefined
  /** While it fades out to hide: finishes hiding at once. */
  private hiding: (() => void) | undefined
  /** Growing from the answer view into the usual window waits for the view to fade out. */
  private leaveTimer: NodeJS.Timeout | undefined
  /** And shrinking from the open window into the answer view waits for the chat to fade out. */
  private enterTimer: NodeJS.Timeout | undefined
  /**
   * Has the keyboard, from its focus and blur events. `isFocused()` can stay true for the panel
   * after another app comes forward.
   */
  private focused = false
  private saveSizeTimer: NodeJS.Timeout | undefined
  private listening = false
  private waiting: AppEvent[] = []
  private shownListeners: ((back: boolean) => void)[] = []
  /** Where a hotkey opens it (12.17), from Settings, and where the menu bar icon is, if it's there. */
  private opens: () => WindowOpens = () => 'cursor'
  private trayBounds: () => Rectangle | null = () => null
  /** Clicking away hides the window, unless the click starts a drag (Liam's list). */
  private clickAway = new ClickAway({
    hide: () => this.hide(false, { clickedAway: true }),
    dragEnded: () => this.dragEnded(),
  })
  /** It hid because you clicked away: only then does a drag bring it back, not after Esc or ⌘W. */
  private clickedAway = false
  /** Stops the helper watching the mouse and drags, which runs while pockagent does. */
  private dragWatch = new AbortController()
  /** What clicking away does to the small and the expanded window (Settings → Appearance). */
  private onClickAway: (expanded: boolean) => ClickAwayChoice = () => 'keep'
  /** Clicked away from and set to go behind: it stopped floating, and sits behind other windows. */
  private behind = false

  constructor(private state: AppState) {
    this.pinned = state.pinned()
    const [width, height] = state.windowSize('compact')
    this.win = new BrowserWindow({
      width,
      height,
      minWidth: MIN_SIZE[0],
      minHeight: MIN_SIZE[1],
      show: false,
      // A floating panel (like Spotlight): it opens above every normal window and takes the
      // keyboard without needing pockagent to be the active app, which macOS won't always allow.
      type: 'panel',
      frame: false,
      transparent: true,
      vibrancy: 'popover',
      visualEffectState: 'active',
      roundedCorners: true,
      fullscreenable: false,
      skipTaskbar: true,
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        // Your Mac's language, for dates and numbers (13.15).
        additionalArguments: localeSwitch(),
      },
    })
    this.win.setAlwaysOnTop(true, 'floating')
    // A window pinned when you quit starts pinned. The UI hears it once it's listening.
    if (this.pinned) this.sendMode()
    // Follow you to whichever Space or full-screen app you're in.
    this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

    this.loadPage()

    // Links in replies open in your browser, never inside the app.
    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    this.win.webContents.on('will-navigate', (event) => event.preventDefault())
    // A preview of a reply's HTML (main/previews.ts) runs its scripts, but can't take its frame
    // anywhere else: not to a web page, and not to the app.
    this.win.webContents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame && !event.url.startsWith(`${PREVIEW_SCHEME}://`)) event.preventDefault()
    })
    // A reload (e.g. in development) starts a new UI that isn't listening yet. Only the window's
    // own page: a preview loading in its frame (main/previews.ts) leaves the UI as it was.
    this.win.webContents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) this.listening = false
    })

    this.win.on('blur', () => {
      this.focused = false
      if (!this.pinned && !this.asking && !this.previewing && !this.win.webContents.isDevToolsFocused()) {
        const choice = this.clickAwayChoice()
        if (choice === 'hide') this.clickAway.blurred()
        else if (choice === 'behind') this.goBehind()
      }
    })
    this.win.on('focus', () => {
      this.focused = true
      this.previewing = false
      this.clickAway.reset()
      this.float()
    })
    // Clicking another app while Quick Look shows only drops the panel behind it, and the window
    // keeps ignoring blurs, so both go once pockagent stops being the active app.
    app.on('did-resign-active', () => {
      if (!this.previewing || this.pinned) return
      this.previewing = false
      this.win.closeFilePreview()
      this.hide(false)
    })
    this.win.on('close', (event) => {
      if (!this.quitting) {
        event.preventDefault()
        this.hide(true)
      }
    })
    // Dragging by the header (the native drag area) takes over from a glide, as a nudge does.
    this.win.on('will-move', () => this.stopGlide())
    this.win.on('resize', () => {
      // The answer view's size follows what it shows, so it isn't one to remember.
      if (this.quick) return
      clearTimeout(this.saveSizeTimer)
      this.saveSizeTimer = setTimeout(() => {
        const [w, h] = this.win.getSize()
        this.state.setWindowSize(this.mode, [w!, h!])
      }, 400)
    })
  }

  /** Loads the app's page: at launch, and again after the window crashes (13.9). */
  loadPage(): void {
    const dev = devServerUrl()
    if (dev) void this.win.loadURL(dev)
    else void this.win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }

  private get mode(): Mode {
    return this.expanded ? 'expanded' : 'compact'
  }

  /** Shows a save dialog on the window, which stays open behind it. Resolves to the path, or null if cancelled. */
  async saveDialog(options: SaveDialogOptions): Promise<string | null> {
    const { canceled, filePath } = await this.whileAsking(() => dialog.showSaveDialog(this.win, options))
    return canceled || !filePath ? null : filePath
  }

  /** Shows an open dialog on the window, which stays open behind it. Resolves to the paths picked, or [] if cancelled. */
  async openDialog(options: OpenDialogOptions): Promise<string[]> {
    const { canceled, filePaths } = await this.whileAsking(() => dialog.showOpenDialog(this.win, options))
    return canceled ? [] : filePaths
  }

  /** Shows a message box on the window, which stays open behind it. Resolves to the button picked. */
  async messageBox(options: MessageBoxOptions): Promise<number> {
    const { response } = await this.whileAsking(() => dialog.showMessageBox(this.win, options))
    return response
  }

  /**
   * Keeps the window open while `ask` runs: a dialog, or one of macOS's prompts (the microphone,
   * Calendar, another app), which take the keyboard and would otherwise hide it.
   */
  async whileAsking<T>(ask: () => Promise<T>): Promise<T> {
    this.asking++
    try {
      return await ask()
    } finally {
      this.asking--
    }
  }

  /**
   * Shows a file in Quick Look, over the window. macOS gives no word when the panel closes, so the
   * window stays put until it has focus again, or until another app takes over.
   */
  previewFile(path: string, name: string): void {
    this.previewing = true
    this.win.previewFile(path, name)
  }

  /** Showing, and not on its way out. */
  isVisible(): boolean {
    return this.win.isVisible() && !this.hiding
  }

  /** Showing, with the keyboard: you're in pockagent, not another app. */
  isInUse(): boolean {
    return this.isVisible() && this.focused
  }

  /** Calls `listener` each time the window appears, with whether it came `back` (show). */
  onShown(listener: (back: boolean) => void): void {
    this.shownListeners.push(listener)
  }

  /** Events go out once the UI is listening; until then (launch, a reload) they wait here. */
  send(event: AppEvent): void {
    if (this.win.isDestroyed()) return
    if (this.listening) this.win.webContents.send(IPC.event, event)
    else this.waiting.push(event)
  }

  /** The UI calls this once it's listening for events. */
  uiReady(): void {
    this.listening = true
    for (const event of this.waiting.splice(0)) this.send(event)
  }

  /** Where a hotkey opens the window (12.17): Settings' choice, and the menu bar icon for "Under the menu bar icon". */
  placeBy(opens: () => WindowOpens, trayBounds: () => Rectangle | null): void {
    this.opens = opens
    this.trayBounds = trayBounds
  }

  /** What clicking away does to each size, from Settings (Liam's list). */
  clickAwayBy(choice: (expanded: boolean) => ClickAwayChoice): void {
    this.onClickAway = choice
  }

  /**
   * What clicking away does now (Liam's list): stay on top (the default, so you can use Finder and
   * drag from it), go behind other windows, or hide, as Settings says for this size. The answer
   * view always hides.
   */
  private clickAwayChoice(): ClickAwayChoice {
    return this.quick ? 'hide' : this.onClickAway(this.expanded)
  }

  /**
   * A link opened in your browser or another app: the window goes, unless it's pinned, so the page
   * isn't under it (Liam's list). As after a click away, a drag brings it back.
   */
  hideForLink(): void {
    if (!this.pinned) this.hide(false, { clickedAway: true })
  }

  /** Stops floating, so the app you clicked comes in front, as with a normal window. */
  private goBehind(): void {
    this.behind = true
    this.win.setAlwaysOnTop(false)
  }

  /** Above other windows again: it has focus, it came back for a drag, or it hid. */
  private float(): void {
    if (!this.behind) return
    this.behind = false
    this.win.setAlwaysOnTop(true, 'floating')
  }

  /** The helper, to keep or bring back the window for something dragged in (Liam's list). */
  watchDragsWith(run: RunHelper): void {
    void this.watchDrags(run)
  }

  /** Runs while pockagent does; if the helper stops by itself, it starts again a moment later. */
  private async watchDrags(run: RunHelper): Promise<void> {
    const { signal } = this.dragWatch
    while (!signal.aborted) {
      try {
        for await (const line of run('drag-watch', {}, signal)) {
          if (line.type === 'mouse') {
            this.clickAway.watching = true
            this.clickAway.mouse(line.down === true)
          } else if (line.type === 'drag') this.dragStarted()
        }
      } catch {
        // The helper failed: clicking away hides at once until it's running again.
      }
      this.clickAway.stopped()
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  }

  /**
   * A drag started somewhere. From pockagent itself, nothing to do; the click away's own, the window
   * is still up; otherwise it comes back from behind or hidden, without the keyboard, to be dropped
   * on. What's dragged can't be seen from here, so any drag brings it.
   */
  private dragStarted(): void {
    if (this.focused || this.quitting) return
    if (this.clickAway.dragged()) return
    // Put away (Esc, ⌘W, the shortcut, ×) or never opened, it stays away.
    if (!this.win.isVisible() && !this.clickedAway) return
    if (this.win.isVisible()) {
      this.float()
      this.win.moveTop()
    } else {
      this.stopFade()
      this.win.setOpacity(0)
      if (this.listening) this.send({ type: 'window-appearing', origin: growOrigin(this.win.getBounds(), null) })
      this.win.showInactive()
      this.fade(1, OPEN_MS)
    }
    this.clickAway.cameBack()
  }

  /**
   * A drag that kept or brought back the window ended: dropped on it, it comes forward with the
   * keyboard; dropped anywhere else, it goes back as clicking away says.
   */
  private dragEnded(): void {
    const { x, y } = screen.getCursorScreenPoint()
    const { x: left, y: top, width, height } = this.win.getBounds()
    if (x >= left && x < left + width && y >= top && y < top + height) {
      platform.unhide()
      this.win.focus()
    } else {
      const choice = this.clickAwayChoice()
      if (choice === 'hide') this.hide(false, { clickedAway: true })
      else if (choice === 'behind') this.goBehind()
    }
  }

  /** A size from ⌘K (12.17): a preset for the window it is now, or a share of the screen. */
  resizeTo(size: WindowSize): void {
    if (this.quick) return
    const [width, height] = 'preset' in size ? WINDOW_PRESETS[this.mode][size.preset] : [0, 0]
    this.resizeWith((current, area) =>
      resized(
        current,
        'preset' in size ? { width, height } : { share: size.share, heightOnly: this.mode === 'compact' },
        area,
        [...MIN_SIZE],
      ),
    )
  }

  /** ⌃⌘= and ⌃⌘− (12.17): a step bigger or smaller about its centre. */
  step(direction: 1 | -1): void {
    if (this.quick) return
    this.resizeWith((current, area) => stepped(current, direction, WINDOW_STEP, area, [...MIN_SIZE]))
  }

  /**
   * ⌃⌘ and an arrow (Liam): along a little, stopping at a screen's edge or crossing onto the next.
   * Hiding it remembers the place, for "Where you left it", as after a drag.
   */
  nudge(direction: NudgeDirection): void {
    if (this.quick) return
    this.stopGlide()
    const [dx, dy] = nudgeStep(direction)
    const areas = screen.getAllDisplays().map((d) => d.workArea)
    this.win.setBounds(nudged(this.win.getBounds(), dx, dy, areas))
  }

  /**
   * ⌃⇧⌘ and an arrow (Liam): the next of its screen's nine places that way, or onto the screen
   * beyond. Hiding it remembers the place, as after a nudge.
   */
  snap(direction: NudgeDirection): void {
    if (this.quick || this.changingSize()) return
    const areas = screen.getAllDisplays().map((d) => d.workArea)
    this.glide(snapped(this.gliding ?? this.win.getBounds(), direction, areas))
  }

  /** ⌘K's "Move window…": an edge, a corner or the middle of the screen it's on. */
  moveTo(place: WindowPlace): void {
    if (this.quick || this.changingSize()) return
    const current = this.gliding ?? this.win.getBounds()
    this.glide(placedAt(current, place, screen.getDisplayMatching(current).workArea))
  }

  /**
   * ⌘⇧E is changing its size: a glide started now would put back the old size at the end, and
   * the resize listener would keep it for the new mode (review of #574).
   */
  private changingSize(): boolean {
    return this.morphing || this.expandTimer !== undefined
  }

  /** Slides it to `to`, easing out, or puts it there at once with Reduce Motion. */
  private glide(to: Rectangle): void {
    this.stopGlide()
    if (systemPreferences.getAnimationSettings().prefersReducedMotion) return this.win.setBounds(to)
    const from = this.win.getBounds()
    const start = performance.now()
    this.gliding = to
    this.glideTimer = setInterval(() => {
      if (this.win.isDestroyed()) return this.stopGlide()
      const t = (performance.now() - start) / GLIDE_MS
      this.win.setBounds(glidedTo(from, to, t))
      if (t >= 1) this.stopGlide()
    }, FRAME_MS)
  }

  /** A nudge, a resize, a drag or ⌘⇧E takes over from a glide where it's got to. */
  private stopGlide(): void {
    clearInterval(this.glideTimer)
    this.glideTimer = undefined
    this.gliding = undefined
  }

  /** At once, not animated, so a held key keeps up; the resize listener keeps the size for this mode. */
  private resizeWith(next: (current: Rectangle, area: Rectangle) => Rectangle): void {
    this.stopGlide()
    const current = this.win.getBounds()
    this.win.setBounds(next(current, screen.getDisplayMatching(current).workArea))
  }

  /** The screens as they're arranged now, for "Where you left it". */
  private screens(): string {
    return screensKey(screen.getAllDisplays().map((d) => d.bounds))
  }

  /** `back` when it's coming back after getting out of the way (pickScreenshot), rather than opening. */
  show(anchor: Anchor = { type: 'cursor' }, { back = false } = {}): void {
    const returning = this.stopHiding()
    if (this.quick) this.leaveQuick()
    else if (!this.win.isVisible()) this.place(anchor)
    this.reveal(back, returning)
  }

  /**
   * Opened again as it fades out: it stays, and fades back in from there. Hiding it first would
   * blur it, and the blur would hide it again. True if it was fading out.
   */
  private stopHiding(): boolean {
    if (!this.hiding) return false
    this.hiding = undefined
    this.stopFade()
    return true
  }

  /**
   * Opening from hidden, the window fades in while the UI grows its content from where it came,
   * like Spotlight (12.12). `returning`: it was fading out, and fades back in from where it got to.
   */
  private reveal(back = false, returning = false): void {
    const appearing = returning || !this.win.isVisible()
    if (appearing) {
      this.stopFade()
      if (!returning) this.win.setOpacity(0)
      // Not before the UI is listening (launch, a reload), or it would grow once it's already in.
      if (this.listening) {
        this.send({ type: 'window-appearing', origin: growOrigin(this.win.getBounds(), this.growFrom) })
      }
    }
    platform.unhide()
    this.win.show()
    this.win.focus()
    if (appearing) this.fade(1, OPEN_MS)
    for (const listener of this.shownListeners) listener(back)
  }

  /**
   * `returnFocus` hands focus back to the previous app (Esc, ⌘W), if the window had it. A blur
   * already moved it, and a pinned window hiding while you work elsewhere (an answer that fades)
   * would otherwise bring the app before pockagent in front of the one you're in.
   *
   * It fades out first, as the UI shrinks its content a little (12.12), unless something waits
   * for it to go (`now`): pasting back, or the screenshot picker. `clickedAway`: clicking another
   * app hid it, so a drag may bring it back.
   */
  hide(returnFocus: boolean, { now = false, clickedAway = false } = {}): void {
    if (!this.win.isVisible()) return
    this.stopMorph()
    if (this.hiding) {
      if (now) this.hiding()
      return
    }
    const focused = this.focused
    this.hiding = () => {
      this.hiding = undefined
      this.stopFade()
      // For "Where you left it" (12.17); the answer view's place isn't the window's.
      if (!this.quick) {
        // Where a glide is going, not where it's got to: hiding at once can catch it partway.
        const { x, y } = this.gliding ?? this.win.getBounds()
        this.state.setWindowPlace(this.mode, this.screens(), [x, y])
      }
      this.win.hide()
      // Anything still fading through (⌘⇧E, the answer view) shows its content next time.
      this.send({ type: 'window-resized' })
      this.clickedAway = clickedAway
      this.clickAway.reset()
      this.float()
      // Opaque again while hidden, in case anything shows it other than reveal.
      this.win.setOpacity(1)
      if (returnFocus && focused) platform.returnFocus()
      // It opens as the usual window next time, unless a quick action asks for the answer view.
      if (this.quick) {
        this.quick = false
        this.win.setMinimumSize(...MIN_SIZE)
        this.sendMode()
      }
    }
    if (now) return this.hiding()
    if (this.listening) this.send({ type: 'window-hiding' })
    this.fade(0, HIDE_MS, () => this.hiding?.())
  }

  /** Fades the window's opacity, from where it is now, to `to` in `ms`, then calls `done`. */
  private fade(to: number, ms: number, done?: () => void): void {
    this.stopFade()
    const from = this.win.getOpacity()
    const start = performance.now()
    this.fadeTimer = setInterval(() => {
      if (this.win.isDestroyed()) return this.stopFade()
      const t = (performance.now() - start) / ms
      this.win.setOpacity(fadeOpacity(from, to, t))
      if (t < 1) return
      this.stopFade()
      done?.()
    }, FRAME_MS)
  }

  private stopFade(): void {
    clearInterval(this.fadeTimer)
    this.fadeTimer = undefined
  }

  /** In the compact answer view right now. */
  isQuick(): boolean {
    return this.quick && this.isVisible()
  }

  /**
   * Opens as the compact answer view: one line wide as Spotlight, a fifth of the way down the
   * screen you're on, growing as the answer comes in (setQuickHeight).
   */
  showQuick(): void {
    this.stopMorph()
    const returning = this.stopHiding()
    if (this.leaveTimer) {
      // Asked for again as it grew into the usual window: it stays the answer view.
      clearTimeout(this.leaveTimer)
      this.leaveTimer = undefined
      this.sendMode()
    }
    if (this.enterTimer) return
    if (!this.isQuick() && this.isVisible() && !returning) {
      // From the open window, it fades through to the answer view (12.27), as ↩ does the other way:
      // the chat fades out, the window changes size, and the view fades in.
      this.send({ type: 'window-resizing' })
      this.enterTimer = setTimeout(() => {
        this.enterTimer = undefined
        if (this.hiding || !this.win.isVisible()) return
        this.enterQuick()
        this.reveal()
      }, FADE_OUT_MS)
      return
    }
    if (!this.isQuick()) this.enterQuick()
    this.reveal(false, returning)
  }

  /** The window as the answer view: as wide as Spotlight, a fifth of the way down the screen. */
  private enterQuick(): void {
    this.stopGlide()
    this.growFrom = null
    this.quick = true
    this.win.setMinimumSize(MIN_SIZE[0], QUICK_MIN_HEIGHT)
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const x = area.x + (area.width - QUICK_WIDTH) / 2
    const y = area.y + area.height / 5
    this.win.setBounds(
      clamp({ x: Math.round(x), y: Math.round(y), width: QUICK_WIDTH, height: QUICK_MIN_HEIGHT }, area),
    )
    this.sendMode()
  }

  /** The answer view's height, from what it shows. Its top stays put; a long answer scrolls. */
  setQuickHeight(height: number): void {
    if (!this.quick) return
    const bounds = this.win.getBounds()
    const area = screen.getDisplayMatching(bounds).workArea
    const max = Math.max(QUICK_MIN_HEIGHT, Math.round(area.height * QUICK_MAX_SHARE))
    const fitted = Math.min(max, Math.max(QUICK_MIN_HEIGHT, Math.round(height)))
    if (fitted !== bounds.height) this.win.setBounds(clamp({ ...bounds, height: fitted }, area))
  }

  /**
   * Back to the usual window from the answer view, from where it is, to carry on as a chat. It fades
   * through as ⌘⇧E does (12.3): the view fades out, the window changes size, and the chat fades in.
   */
  leaveQuick(): void {
    if (!this.quick || this.leaveTimer) return
    this.stopMorph()
    this.send({ type: 'window-resizing' })
    this.leaveTimer = setTimeout(() => {
      this.leaveTimer = undefined
      // Hidden meanwhile, which puts it back to the usual size for next time itself.
      if (this.quick && !this.hiding) this.applyLeaveQuick()
    }, FADE_OUT_MS)
  }

  private applyLeaveQuick(): void {
    this.quick = false
    this.win.setMinimumSize(...MIN_SIZE)
    const [width, height] = this.state.windowSize(this.mode)
    const current = this.win.getBounds()
    const area = screen.getDisplayMatching(current).workArea
    const x = Math.round(current.x + current.width / 2 - width / 2)
    this.win.setBounds(clamp({ x, y: current.y, width, height }, area))
    this.sendMode()
  }

  /** Where the window and the cursor were when you started dragging the window by its title. */
  private dragFrom: { window: Point; cursor: Point } | null = null

  /** Dragging by the title (api.window.startDrag): moves with the cursor from where it is now. */
  startDrag(): void {
    this.stopGlide()
    const [x, y] = this.win.getPosition()
    this.dragFrom = { window: { x: x!, y: y! }, cursor: screen.getCursorScreenPoint() }
  }

  drag(): void {
    if (!this.dragFrom) return
    const { window, cursor } = this.dragFrom
    const now = screen.getCursorScreenPoint()
    this.win.setPosition(window.x + now.x - cursor.x, window.y + now.y - cursor.y)
  }

  /**
   * The shortcut and the menu bar icon: in view, it hides, with the keyboard or not (Liam: staying
   * on top after a click away, it's in view, and pressing again should put it away). Hidden, or
   * behind other windows after a click away, it comes forward.
   */
  toggle(anchor?: Anchor): void {
    if (this.isVisible() && !this.behind) this.hide(true)
    else this.show(anchor)
  }

  /**
   * ⌃⌥F: back to the window with the keyboard, and never away (Liam: after clicking another app,
   * it stays on top, and ⌃⌥Space would hide it). In view, it stays where it is; the answer view
   * stays the answer view.
   */
  bringForward(): void {
    if (this.isQuick()) this.reveal()
    else this.show()
  }

  /**
   * Fades the content out, grows or shrinks the empty panel to its new size (Liam's list, `Morph`),
   * and lets the UI fade the new layout in. With Reduce Motion it changes size in one step between
   * the fades instead (12.3). Animating the window's frame made the page lay itself out on every
   * frame, so text rewrapped as it grew and the sidebar popped in partway.
   */
  toggleExpanded(): void {
    this.stopGlide()
    if (this.morphing) {
      this.toggleAgain = !this.toggleAgain
      return
    }
    this.expandTo = !(this.expandTo ?? this.expanded)
    if (this.expandTimer) return
    if (!this.win.isVisible()) return this.applyExpanded()
    if (!systemPreferences.getAnimationSettings().prefersReducedMotion) return void this.morphExpanded()
    this.send({ type: 'window-resizing' })
    this.expandTimer = setTimeout(() => this.applyExpanded(), FADE_OUT_MS)
  }

  private async morphExpanded(): Promise<void> {
    const expanded = this.expandTo ?? this.expanded
    this.expandTo = undefined
    this.morphing = true
    this.toggleAgain = false
    const run = ++this.morphRun
    try {
      await this.playMorph(expanded, run)
    } finally {
      // Something failed partway: back to a window that shows and can expand again.
      if (run === this.morphRun && this.morphing) {
        this.morphing = false
        this.morph.stop()
        if (this.isVisible()) this.win.setOpacity(1)
        this.send({ type: 'window-resized' })
      }
    }
  }

  private async playMorph(expanded: boolean, run: number): Promise<void> {
    const stopped = (): boolean => run !== this.morphRun
    // The content stays hidden through the new mode, laid out unseen, until the panel lands.
    this.send({ type: 'window-resizing', hold: true })
    // Pressed again as the content faded out, it stays as it was.
    const fadedOut = sleep(FADE_OUT_MS).then(() => !this.toggleAgain && this.isVisible())
    const look = await this.panelLook()
    if (stopped()) return
    // Worked out once, so the stand-in lands where the window goes.
    const to = this.boundsFor(expanded)
    let resized = false
    const resize = (): void => {
      resized = true
      this.win.setOpacity(0)
      this.applyExpanded(expanded, to)
    }
    if (look) await this.morph.play(this.win.getBounds(), to, look, fadedOut, resize)
    // Hiding or the answer view took over, and does what it does with the window.
    if (stopped()) return
    if (!resized) {
      // It couldn't draw: once the content has faded out, the size changes at once, as before.
      const goOn = await fadedOut
      if (stopped()) return
      if (goOn) this.applyExpanded(expanded)
      else this.toggleAgain = false
    }
    this.win.setOpacity(1)
    await this.morph.done()
    if (stopped()) return
    this.morphing = false
    // Pressed again during the morph: it goes back, the content staying hidden in between.
    if (this.toggleAgain) {
      this.toggleAgain = false
      return this.toggleExpanded()
    }
    this.send({ type: 'window-resized' })
  }

  /**
   * Stops a morph where it is, for hiding or the answer view, which take over the window from there:
   * it's opaque again, at whichever size it had got to.
   */
  private stopMorph(): void {
    if (!this.morphing) return
    this.morphRun++
    this.morphing = false
    this.toggleAgain = false
    this.morph.stop()
    this.win.setOpacity(1)
  }

  /** How the page's panel looks, for the morph's stand-in; null without one (the answer view). */
  private async panelLook(): Promise<PanelLook | null> {
    try {
      const look = this.win.webContents.executeJavaScript(`(() => {
        const panel = document.querySelector('[data-window-panel]')
        if (!panel) return null
        const style = getComputedStyle(panel)
        const dark = document.documentElement.classList.contains('dark')
        return { background: style.backgroundColor, radius: style.borderTopLeftRadius, dark }
      })()`) as Promise<PanelLook | null>
      return await Promise.race([look, sleep(LOOK_MS, null)])
    } catch {
      return null
    }
  }

  /** The window small or expanded: that size around its centre now, kept on screen. */
  private boundsFor(expanded: boolean): Rectangle {
    const [width, height] = this.state.windowSize(expanded ? 'expanded' : 'compact')
    const current = this.win.getBounds()
    const x = Math.round(current.x + current.width / 2 - width / 2)
    const y = Math.round(current.y + current.height / 2 - height / 2)
    return clamp({ x, y, width, height }, screen.getDisplayMatching(current).workArea)
  }

  private applyExpanded(expanded = this.expandTo ?? this.expanded, bounds?: Rectangle): void {
    this.stopGlide()
    this.expandTimer = undefined
    this.expandTo = undefined
    if (expanded !== this.expanded) {
      bounds ??= this.boundsFor(expanded)
      this.expanded = expanded
      this.win.setBounds(bounds)
    }
    this.sendMode()
  }

  togglePinned(): void {
    // Pinning keeps it open and on top when you click elsewhere, whatever Settings says, until unpinned.
    this.pinned = !this.pinned
    this.state.setPinned(this.pinned)
    this.sendMode()
  }

  prepareToQuit(): void {
    this.quitting = true
    this.dragWatch.abort()
  }

  private sendMode(): void {
    this.send({ type: 'window-mode', expanded: this.expanded, pinned: this.pinned, quick: this.quick })
  }

  private place(anchor: Anchor): void {
    this.stopGlide()
    this.growFrom = null
    // A hotkey opens it where Settings says (12.17); the menu bar icon always opens under itself.
    const opens = anchor.type === 'cursor' ? this.opens() : null
    const tray = opens === 'tray' ? this.trayBounds() : null
    if (tray) anchor = { type: 'tray', bounds: tray }
    const left = opens === 'last' ? this.state.windowPlace(this.mode, this.screens()) : null
    if (left) {
      const [width, height] = this.state.windowSize(this.mode)
      const at = { x: left[0], y: left[1], width, height }
      this.win.setBounds(clamp(at, screen.getDisplayMatching(at).workArea, 0))
      return
    }
    if (anchor.type === 'same') {
      // Still on a screen, in case one was unplugged meanwhile. No margin: it's where you left it.
      const current = this.win.getBounds()
      this.win.setBounds(clamp(current, screen.getDisplayMatching(current).workArea, 0))
      return
    }
    const [width, height] = this.state.windowSize(this.mode)
    if (anchor.type === 'tray') {
      const { bounds } = anchor
      const area = screen.getDisplayMatching(bounds).workArea
      const x = Math.round(bounds.x + bounds.width / 2 - width / 2)
      // Just under the menu bar, which is the top of the work area. It drops from under the icon.
      this.win.setBounds(clamp({ x, y: area.y + 6, width, height }, area, 6))
      this.growFrom = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height }
      return
    }
    const cursor = screen.getCursorScreenPoint()
    const area = screen.getDisplayNearestPoint(cursor).workArea
    // The expanded window always opens centred, on the screen you're on, and so does "Centred".
    const centred = this.expanded || opens === 'centre'
    const x = centred ? area.x + (area.width - width) / 2 : cursor.x - width / 2
    const y = centred ? area.y + (area.height - height) / 2 : cursor.y - height / 2
    this.win.setBounds(clamp({ x: Math.round(x), y: Math.round(y), width, height }, area))
    // One that opens centred grows from its centre.
    if (!centred) this.growFrom = cursor
  }
}
