import { join } from 'node:path'
import {
  BrowserWindow,
  dialog,
  screen,
  shell,
  type OpenDialogOptions,
  type Rectangle,
  type SaveDialogOptions,
} from 'electron'
import { IPC } from '@shared/api'
import type { AppEvent } from '@shared/types'
import type { AppState } from '@core/settings/app-state'
import { platform } from './platform'

type Mode = 'compact' | 'expanded'

/** The usual smallest size. The compact answer view goes smaller, down to one line. */
const MIN_SIZE = [360, 320] as const
/** The compact answer view: as wide as Spotlight, and as tall as what it shows. */
const QUICK_WIDTH = 600
const QUICK_MIN_HEIGHT = 56
/** How much of the screen's height a long answer can take before it scrolls. */
const QUICK_MAX_SHARE = 0.6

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
  private pinned = false
  /** Shrunk to the compact answer view (quick answers, acting on selected text). */
  private quick = false
  private quitting = false
  /** A save dialog is open, so the window stays when it loses focus to it. */
  private inDialog = false
  /** Quick Look is showing a file, so the window stays when the panel takes focus, until it gets it back. */
  private previewing = false
  private saveSizeTimer: NodeJS.Timeout | undefined
  private listening = false
  private waiting: AppEvent[] = []
  private shownListeners: (() => void)[] = []

  constructor(private state: AppState) {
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
      },
    })
    this.win.setAlwaysOnTop(true, 'floating')
    // Follow you to whichever Space or full-screen app you're in.
    this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

    if (process.env.ELECTRON_RENDERER_URL) void this.win.loadURL(process.env.ELECTRON_RENDERER_URL)
    else void this.win.loadFile(join(import.meta.dirname, '../renderer/index.html'))

    // Links in replies open in your browser, never inside the app.
    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    this.win.webContents.on('will-navigate', (event) => event.preventDefault())
    // A reload (e.g. in development) starts a new UI that isn't listening yet.
    this.win.webContents.on('did-start-loading', () => {
      this.listening = false
    })

    this.win.on('blur', () => {
      if (!this.pinned && !this.inDialog && !this.previewing && !this.win.webContents.isDevToolsFocused()) {
        this.hide(false)
      }
    })
    this.win.on('focus', () => {
      this.previewing = false
    })
    this.win.on('close', (event) => {
      if (!this.quitting) {
        event.preventDefault()
        this.hide(true)
      }
    })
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

  private get mode(): Mode {
    return this.expanded ? 'expanded' : 'compact'
  }

  /** Shows a save dialog on the window, which stays open behind it. Resolves to the path, or null if cancelled. */
  async saveDialog(options: SaveDialogOptions): Promise<string | null> {
    this.inDialog = true
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(this.win, options)
      return canceled || !filePath ? null : filePath
    } finally {
      this.inDialog = false
    }
  }

  /** Shows an open dialog on the window, which stays open behind it. Resolves to the paths picked, or [] if cancelled. */
  async openDialog(options: OpenDialogOptions): Promise<string[]> {
    this.inDialog = true
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(this.win, options)
      return canceled ? [] : filePaths
    } finally {
      this.inDialog = false
    }
  }

  /**
   * Shows a file in Quick Look, over the window. macOS gives no word when the panel closes, so the
   * window stays put until it has focus again.
   */
  previewFile(path: string, name: string): void {
    this.previewing = true
    this.win.previewFile(path, name)
  }

  isVisible(): boolean {
    return this.win.isVisible()
  }

  /** Calls `listener` each time the window appears. */
  onShown(listener: () => void): void {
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

  show(anchor: Anchor = { type: 'cursor' }): void {
    if (this.quick) this.leaveQuick()
    else if (!this.win.isVisible()) this.place(anchor)
    this.reveal()
  }

  private reveal(): void {
    platform.unhide()
    this.win.show()
    this.win.focus()
    for (const listener of this.shownListeners) listener()
  }

  /** `returnFocus` hands focus back to the previous app (Esc, ⌘W). A blur already moved it. */
  hide(returnFocus: boolean): void {
    if (!this.win.isVisible()) return
    this.win.hide()
    if (returnFocus) platform.returnFocus()
    // It opens as the usual window next time, unless a quick action asks for the answer view.
    if (this.quick) {
      this.quick = false
      this.win.setMinimumSize(...MIN_SIZE)
      this.sendMode()
    }
  }

  /** In the compact answer view right now. */
  isQuick(): boolean {
    return this.quick && this.win.isVisible()
  }

  /**
   * Opens as the compact answer view: one line wide as Spotlight, a fifth of the way down the
   * screen you're on, growing as the answer comes in (setQuickHeight).
   */
  showQuick(): void {
    if (!this.isQuick()) {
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
    this.reveal()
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

  /** Back to the usual window from the answer view, from where it is, to carry on as a chat. */
  leaveQuick(): void {
    if (!this.quick) return
    this.quick = false
    this.win.setMinimumSize(...MIN_SIZE)
    const [width, height] = this.state.windowSize(this.mode)
    const current = this.win.getBounds()
    const area = screen.getDisplayMatching(current).workArea
    const x = Math.round(current.x + current.width / 2 - width / 2)
    this.win.setBounds(clamp({ x, y: current.y, width, height }, area))
    this.sendMode()
  }

  toggle(anchor?: Anchor): void {
    if (this.win.isVisible() && this.win.isFocused()) this.hide(true)
    else this.show(anchor)
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded
    const [width, height] = this.state.windowSize(this.mode)
    const current = this.win.getBounds()
    const area = screen.getDisplayMatching(current).workArea
    // Grow around the window's centre, then keep it on screen.
    const x = Math.round(current.x + current.width / 2 - width / 2)
    const y = Math.round(current.y + current.height / 2 - height / 2)
    this.win.setBounds(clamp({ x, y, width, height }, area), true)
    this.sendMode()
  }

  togglePinned(): void {
    // The window always floats on top; pinning only stops it hiding when you click elsewhere.
    this.pinned = !this.pinned
    this.sendMode()
  }

  prepareToQuit(): void {
    this.quitting = true
  }

  private sendMode(): void {
    this.send({ type: 'window-mode', expanded: this.expanded, pinned: this.pinned, quick: this.quick })
  }

  private place(anchor: Anchor): void {
    if (anchor.type === 'same') {
      // Still on a screen, in case one was unplugged meanwhile.
      const current = this.win.getBounds()
      this.win.setBounds(clamp(current, screen.getDisplayMatching(current).workArea))
      return
    }
    const [width, height] = this.state.windowSize(this.mode)
    if (anchor.type === 'tray') {
      const { bounds } = anchor
      const area = screen.getDisplayMatching(bounds).workArea
      const x = Math.round(bounds.x + bounds.width / 2 - width / 2)
      this.win.setBounds(clamp({ x, y: area.y + 6, width, height }, area))
      return
    }
    const cursor = screen.getCursorScreenPoint()
    const area = screen.getDisplayNearestPoint(cursor).workArea
    const x = this.expanded ? area.x + (area.width - width) / 2 : cursor.x - width / 2
    const y = this.expanded ? area.y + (area.height - height) / 2 : cursor.y - height / 2
    this.win.setBounds(clamp({ x: Math.round(x), y: Math.round(y), width, height }, area))
  }
}

/** Keeps a rectangle inside the screen's usable area, shrinking it if it's too big. */
function clamp(rect: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(rect.width, area.width)
  const height = Math.min(rect.height, area.height)
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(rect.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(rect.y, area.y + area.height - height)),
  }
}
