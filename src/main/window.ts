import { join } from 'node:path'
import { BrowserWindow, dialog, screen, shell, type Rectangle, type SaveDialogOptions } from 'electron'
import { IPC } from '@shared/api'
import type { AppEvent } from '@shared/types'
import type { AppState } from '@core/settings/app-state'
import { platform } from './platform'

type Mode = 'compact' | 'expanded'

/** Where to open: next to the mouse (hotkey) or under the menu bar icon (click). */
export type Anchor = { type: 'cursor' } | { type: 'tray'; bounds: Rectangle }

/**
 * The one chat window. It's created hidden at launch and kept alive, so the hotkey shows it
 * instantly. Like Mangle, it hides on Esc or when you click into another app.
 */
export class ChatWindow {
  readonly win: BrowserWindow
  private expanded = false
  private pinned = false
  private quitting = false
  /** A save dialog is open, so the window stays when it loses focus to it. */
  private inDialog = false
  private saveSizeTimer: NodeJS.Timeout | undefined
  private listening = false
  private waiting: AppEvent[] = []
  private shownListeners: (() => void)[] = []

  constructor(private state: AppState) {
    const [width, height] = state.windowSize('compact')
    this.win = new BrowserWindow({
      width,
      height,
      minWidth: 360,
      minHeight: 320,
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
      if (!this.pinned && !this.inDialog && !this.win.webContents.isDevToolsFocused()) this.hide(false)
    })
    this.win.on('close', (event) => {
      if (!this.quitting) {
        event.preventDefault()
        this.hide(true)
      }
    })
    this.win.on('resize', () => {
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
    if (!this.win.isVisible()) this.place(anchor)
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
    this.send({ type: 'window-mode', expanded: this.expanded, pinned: this.pinned })
  }

  private place(anchor: Anchor): void {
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
