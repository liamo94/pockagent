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
import { isBusy, needsYou, statusLabel, waitsInBackground, type ChatStatus } from '@shared/chat-status'
import type { ChatWait } from '@shared/waiting'
import { formatRunning, timeAgo } from '@shared/format'
import { bookmarksFirst } from '@shared/recent-chats'
import type { CommandId } from '@shared/commands'
import type { Chat } from '@shared/types'
import type { UpdateStatus } from '@shared/updates'

interface Actions {
  /** Left click. */
  toggleWindow: (bounds: Electron.Rectangle) => void
  /** Open pockagent: shows the window under the icon, and never hides it as a click would. */
  showWindow: (bounds: Electron.Rectangle) => void
  openChat: (chatId: string) => void
  /** Runs a command (shared/commands.ts), like New chat or Settings. */
  runCommand: (id: CommandId) => void
  recentChats: () => Promise<Chat[]>
  /** A command's keys, shown beside it in the menu: its global shortcut, else the window's. */
  shortcut: (id: CommandId) => string
  showAbout: () => void
  /** Restart to update (13.4): installs the downloaded version, once nothing is running. */
  restartToUpdate: () => void
  /** Local-only mode (7.6), which the menu shows and switches. */
  localOnly: () => boolean
  setLocalOnly: (on: boolean) => void
  /** Quit pockagent…, which asks first while background tasks run. */
  quit: () => void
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
 * The menu bar icon. It shows idle, busy (animated), unread (a green dot), waiting for you (amber)
 * or error (a red warning sign), as the sidebar does (12.11).
 * Left click opens the chat; right click shows the menu: active and recent chats, the global
 * shortcuts' commands, Local Only, Settings and Report a Problem.
 */
export class TrayIcon {
  private tray: Tray
  private statuses: Record<string, ChatStatus> = {}
  private waits: Record<string, ChatWait> = {}
  private animation: NodeJS.Timeout | undefined
  private update: UpdateStatus = { kind: 'idle', checkedAt: null }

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

  /** A reply you just watched finish (done) isn't the menu bar's business: its dot is only there a moment. */
  setStatuses(statuses: Record<string, ChatStatus>): void {
    this.statuses = Object.fromEntries(Object.entries(statuses).filter(([, status]) => status.type !== 'done'))
    this.render()
  }

  /**
   * Chats waiting on a merge: in the Active list, but not on the icon, which says what runs or
   * wants you now, and a wait costs nothing until it ends.
   */
  setWaits(waits: Record<string, ChatWait>): void {
    this.waits = waits
  }

  /** Auto-update's status (13.4): a downloaded version puts Restart to Update at the top of the menu. */
  setUpdate(status: UpdateStatus): void {
    this.update = status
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
    // One waiting on commands it left running in the background doesn't blink: it waits, as a
    // merge does, and its row has the hourglass.
    if (states.some((s) => isBusy(s) && !waitsInBackground(s))) {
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
    const update = this.update
    const items: MenuItemConstructorOptions[] = [
      // A downloaded version (13.4). Quitting installs it too; this is the way to have it now. While
      // a reply, task or recording runs it waits, and Settings → About can call that off.
      ...(update.kind === 'ready'
        ? ([
            {
              label: 'Restart to Update',
              sublabel: update.waitingFor
                ? `Waits for ${update.waitingFor} to finish`
                : `Version ${update.version} is ready`,
              enabled: !update.waitingFor,
              click: () => this.actions.restartToUpdate(),
            },
            { type: 'separator' },
          ] satisfies MenuItemConstructorOptions[])
        : []),
      {
        label: 'Open pockagent',
        accelerator: this.actions.shortcut('toggle-window'),
        click: () => this.actions.showWindow(this.tray.getBounds()),
      },
      { type: 'separator' },
    ]

    const active = chats.filter((c) => this.statuses[c.id] || this.waits[c.id])
    if (active.length > 0) {
      items.push({ label: 'Active', enabled: false })
      for (const chat of active) {
        const status = this.statuses[chat.id]
        const wait = this.waits[chat.id]
        if (!status) {
          // Waiting on a merge: an hourglass, amber when it waits on you. Its card has Cancel.
          items.push({
            label: chat.title,
            sublabel: `${wait!.label} · ${formatRunning(Date.now() - wait!.since)}`,
            icon: icon(wait!.needsYou ? 'dotAmber' : 'hourglassSky'),
            click: () => this.actions.openChat(chat.id),
          })
          continue
        }
        items.push({
          label: chat.title,
          sublabel: statusLabel(status),
          // As the sidebar shows them (12.11): green for unread, amber waiting for you, a warning failed.
          icon: icon(
            needsYou(status)
              ? 'dotAmber'
              : waitsInBackground(status)
                ? 'hourglassSky'
                : status.type === 'unread'
                  ? 'dotGreen'
                  : isBusy(status)
                    ? 'dotGreyTemplate'
                    : 'warningRed',
          ),
          click: () => this.actions.openChat(chat.id),
        })
      }
      items.push({ type: 'separator' })
    }

    // Bookmarked chats first, in their order, numbered 1–9 as the window's ⌘1–⌘9 open them; then
    // the newest of the rest, nine rows in all.
    const recent = bookmarksFirst(chats).slice(0, 9)
    const bookmarked = recent.filter((c) => c.pinned !== null).length
    const rows = recent.map((chat, i): MenuItemConstructorOptions => ({
      label: chat.title,
      sublabel: timeAgo(chat.lastActiveAt),
      accelerator: i < bookmarked ? String(i + 1) : undefined,
      click: () => this.actions.openChat(chat.id),
    }))
    const chatRows: MenuItemConstructorOptions[] =
      bookmarked === 0
        ? rows
        : [
            { label: 'Bookmarks', enabled: false },
            ...rows.slice(0, bookmarked),
            ...(bookmarked < rows.length ? [{ type: 'separator' as const }, ...rows.slice(bookmarked)] : []),
          ]
    const command = (label: string, id: CommandId): MenuItemConstructorOptions => ({
      label,
      accelerator: this.actions.shortcut(id),
      click: () => this.actions.runCommand(id),
    })

    items.push(
      command('New Chat', 'new-chat'),
      command('New Temporary Chat', 'new-temporary-chat'),
      {
        label: 'Recent Chats',
        submenu: [
          ...(recent.length === 0 ? [{ label: 'No Chats Yet', enabled: false }] : chatRows),
          { type: 'separator' },
          // ⌘K's chat list, which searches them all.
          command('Search Chats…', 'open-chat'),
        ],
      },
      { type: 'separator' },
      // The global shortcuts that work from other apps, here so you can find them.
      command('Quick Answer', 'quick-answer'),
      command('Ask About a Screenshot', 'ask-about-screenshot'),
      command('Act on Selected Text', 'act-on-selection'),
      { type: 'separator' },
      {
        label: 'Local Only',
        sublabel: this.actions.localOnly() ? 'Nothing goes over the internet' : '',
        type: 'checkbox',
        checked: this.actions.localOnly(),
        click: () => this.actions.setLocalOnly(!this.actions.localOnly()),
      },
      command('Settings…', 'open-settings'),
      { type: 'separator' },
      // Bugs and feedback go to GitHub issues (13.9): the bug form, filled in, in your browser.
      command('Report a Problem…', 'report-problem'),
      { label: 'About pockagent', click: () => this.actions.showAbout() },
      { label: 'Quit pockagent', accelerator: 'Command+Q', click: () => this.actions.quit() },
    )
    this.tray.popUpContextMenu(Menu.buildFromTemplate(items))
  }
}
