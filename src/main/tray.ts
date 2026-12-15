import { join } from 'node:path'
import {
  app,
  Menu,
  nativeImage,
  nativeTheme,
  Tray,
  type MenuItemConstructorOptions,
  type NativeImage,
  type Rectangle,
} from 'electron'
import { isBusy, needsYou, statusLabel, type ChatStatus } from '@shared/chat-status'
import { timeAgo } from '@shared/format'
import type { CommandId } from '@shared/commands'
import type { Chat } from '@shared/types'

interface Actions {
  /** Left click. */
  toggleWindow: (bounds: Electron.Rectangle) => void
  openChat: (chatId: string) => void
  /** Runs a command (shared/commands.ts), like New chat or Settings. */
  runCommand: (id: CommandId) => void
  recentChats: () => Promise<Chat[]>
  newChatShortcut: () => string
  /** Settings' shortcut in the window, shown beside it in the menu. */
  settingsShortcut: () => string
  /** Local-only mode (7.6), which the menu shows and switches. */
  localOnly: () => boolean
  setLocalOnly: (on: boolean) => void
}

/** Packaged apps keep icons in Resources/; in development they're in the repo. */
function resource(...parts: string[]): string {
  return app.isPackaged ? join(process.resourcesPath, ...parts) : join(app.getAppPath(), 'resources', ...parts)
}

/**
 * The busy animation, a quick blink every second or so: each frame's icon and how long it shows.
 * It starts mid-blink so the change shows at once. scripts/make-icons.py draws the frames.
 */
const BLINK = [
  { icon: 'blinkHalfTemplate', ms: 60 },
  { icon: 'blinkShutTemplate', ms: 120 },
  { icon: 'blinkHalfTemplate', ms: 60 },
  { icon: 'idleTemplate', ms: 1200 },
]

const icon = (name: string): NativeImage => nativeImage.createFromPath(resource('tray', `${name}.png`))

/**
 * The menu bar icon. It shows idle, busy (animated), unread (a red dot), waiting for you (amber)
 * or error (a red warning sign), as the sidebar does (12.11).
 * Left click opens the chat; right click shows active and recent chats.
 */
export class TrayIcon {
  private tray: Tray
  private statuses: Record<string, ChatStatus> = {}
  private animation: NodeJS.Timeout | undefined

  constructor(private actions: Actions) {
    this.tray = new Tray(icon('idleTemplate'))
    this.tray.setToolTip('pockagent')
    this.tray.on('click', () => this.actions.toggleWindow(this.tray.getBounds()))
    this.tray.on('right-click', () => void this.showMenu())
    // Coloured-dot icons come in light-bar and dark-bar versions.
    nativeTheme.on('updated', () => this.render())
  }

  /** Where the icon is in the menu bar, for a window that opens under it (12.17). */
  bounds(): Rectangle {
    return this.tray.getBounds()
  }

  setStatuses(statuses: Record<string, ChatStatus>): void {
    this.statuses = statuses
    this.render()
  }

  /** How many background tasks are running (9.14): shown beside the icon, and none says nothing. */
  setRunningTasks(count: number): void {
    this.tray.setTitle(count > 0 ? String(count) : '')
    this.tray.setToolTip(
      count > 0 ? `pockagent: ${count} background ${count === 1 ? 'task' : 'tasks'} running` : 'pockagent',
    )
  }

  private render(): void {
    const states = Object.values(this.statuses)
    const bar = nativeTheme.shouldUseDarkColors ? 'Dark' : 'Light'
    // A tool waiting for your answer (9.1) shows the steady dot, not the busy blink: it needs you.
    if (states.some(needsYou)) {
      clearTimeout(this.animation)
      this.animation = undefined
      this.tray.setImage(icon(`waiting${bar}`))
      return
    }
    if (states.some(isBusy)) {
      if (!this.animation) this.animate(0)
      return
    }
    clearTimeout(this.animation)
    this.animation = undefined
    if (states.some((s) => s.type === 'error')) this.tray.setImage(icon(`error${bar}`))
    else if (states.some((s) => s.type === 'unread')) this.tray.setImage(icon(`unread${bar}`))
    else this.tray.setImage(icon('idleTemplate'))
  }

  private animate(frame: number): void {
    const { icon: name, ms } = BLINK[frame % BLINK.length]!
    this.tray.setImage(icon(name))
    this.animation = setTimeout(() => this.animate(frame + 1), ms)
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
          sublabel: statusLabel(status),
          // As the sidebar shows them (12.11): red for unread, amber waiting for you, a warning failed.
          icon: icon(
            needsYou(status)
              ? 'dotAmber'
              : status.type === 'unread'
                ? 'dotRed'
                : isBusy(status)
                  ? 'dotGreyTemplate'
                  : 'warningRed',
          ),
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
      {
        label: 'New Chat',
        accelerator: this.actions.newChatShortcut(),
        click: () => this.actions.runCommand('new-chat'),
      },
      { type: 'separator' },
      {
        label: 'Local Only',
        sublabel: this.actions.localOnly() ? 'Nothing goes over the internet' : '',
        type: 'checkbox',
        checked: this.actions.localOnly(),
        click: () => this.actions.setLocalOnly(!this.actions.localOnly()),
      },
      {
        label: 'Settings…',
        accelerator: this.actions.settingsShortcut(),
        click: () => this.actions.runCommand('open-settings'),
      },
      { type: 'separator' },
      { label: 'Quit pockagent', accelerator: 'Command+Q', click: () => app.quit() },
    )
    this.tray.popUpContextMenu(Menu.buildFromTemplate(items))
  }
}
