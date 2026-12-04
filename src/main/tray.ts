import { join } from 'node:path'
import { app, Menu, nativeImage, nativeTheme, Tray, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { isBusy, STATUS_LABELS, type ChatStatus } from '@shared/chat-status'
import { timeAgo } from '@shared/format'
import type { Chat } from '@shared/types'

interface Actions {
  /** Left click. */
  toggleWindow: (bounds: Electron.Rectangle) => void
  openChat: (chatId: string | null) => void
  openSettings: () => void
  recentChats: () => Promise<Chat[]>
  newChatShortcut: () => string
}

/** Packaged apps keep icons in Resources/; in development they're in the repo. */
function resource(...parts: string[]): string {
  return app.isPackaged ? join(process.resourcesPath, ...parts) : join(app.getAppPath(), 'resources', ...parts)
}

const icon = (name: string): NativeImage => nativeImage.createFromPath(resource('tray', `${name}.png`))

/**
 * The menu bar icon. It shows idle, busy (animated), unread (teal dot) or error (red dot).
 * Left click opens the chat; right click shows active and recent chats.
 */
export class TrayIcon {
  private tray: Tray
  private statuses: Record<string, ChatStatus> = {}
  private frame = 0
  private animation: NodeJS.Timeout | undefined

  constructor(private actions: Actions) {
    this.tray = new Tray(icon('idleTemplate'))
    this.tray.setToolTip('pockagent')
    this.tray.on('click', () => this.actions.toggleWindow(this.tray.getBounds()))
    this.tray.on('right-click', () => void this.showMenu())
    // Coloured-dot icons come in light-bar and dark-bar versions.
    nativeTheme.on('updated', () => this.render())
  }

  setStatuses(statuses: Record<string, ChatStatus>): void {
    this.statuses = statuses
    this.render()
  }

  private render(): void {
    const states = Object.values(this.statuses)
    const bar = nativeTheme.shouldUseDarkColors ? 'Dark' : 'Light'
    if (states.some(isBusy)) {
      if (!this.animation) {
        this.animation = setInterval(() => {
          this.frame = (this.frame + 1) % 3
          this.tray.setImage(icon(`streaming${this.frame}Template`))
        }, 350)
      }
      return
    }
    clearInterval(this.animation)
    this.animation = undefined
    if (states.some((s) => s.type === 'error')) this.tray.setImage(icon(`error${bar}`))
    else if (states.some((s) => s.type === 'unread')) this.tray.setImage(icon(`unread${bar}`))
    else this.tray.setImage(icon('idleTemplate'))
  }

  private async showMenu(): Promise<void> {
    const chats = await this.actions.recentChats()
    const items: MenuItemConstructorOptions[] = []

    const active = chats.filter((c) => this.statuses[c.id])
    if (active.length > 0) {
      items.push({ label: 'Active', enabled: false })
      for (const chat of active) {
        const status = this.statuses[chat.id]!
        items.push({
          label: chat.title,
          sublabel: STATUS_LABELS[status.type],
          icon: icon(isBusy(status) ? 'dotGreyTemplate' : status.type === 'unread' ? 'dotTeal' : 'dotRed'),
          click: () => this.actions.openChat(chat.id),
        })
      }
      items.push({ type: 'separator' })
    }

    const recent = chats.filter((c) => !c.archivedAt).slice(0, 9)
    items.push({
      label: 'Recent Chats',
      submenu:
        recent.length === 0
          ? [{ label: 'No Chats Yet', enabled: false }]
          : recent.map((chat, i) => ({
              label: chat.title,
              sublabel: timeAgo(chat.lastActiveAt),
              accelerator: String(i + 1),
              click: () => this.actions.openChat(chat.id),
            })),
    })
    items.push(
      { label: 'New Chat', accelerator: this.actions.newChatShortcut(), click: () => this.actions.openChat(null) },
      { type: 'separator' },
      { label: 'Settings…', accelerator: 'Command+,', click: () => this.actions.openSettings() },
      { type: 'separator' },
      { label: 'Quit pockagent', accelerator: 'Command+Q', click: () => app.quit() },
    )
    this.tray.popUpContextMenu(Menu.buildFromTemplate(items))
  }
}
