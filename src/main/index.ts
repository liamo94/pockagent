import { join } from 'node:path'
import { app, nativeTheme, shell } from 'electron'
import { ModelCatalogue } from '@core/ai/models/catalogue'
import { RequestRecorder } from '@core/ai/recorder'
import { DEV_PROVIDERS, PROVIDERS } from '@core/ai/models/providers'
import { ProviderRegistry } from '@core/ai/models/registry'
import { ChatService } from '@core/chats/chat-service'
import { CommandRegistry } from '@core/commands/registry'
import { formatDiagnostics } from '@core/diagnostics'
import { AppState, splitLegacySettings } from '@core/settings/app-state'
import { SettingsStore } from '@core/settings/settings-store'
import { SqliteChatStore } from '@core/storage/sqlite-chat-store'
import { resolveSettings } from '@shared/settings'
import type { Settings } from '@shared/types'
import { createApi } from './api'
import type { AppContext } from './app-context'
import { registerAttachmentScheme, serveAttachments } from './attachments'
import { ClipboardOffers } from './clipboard'
import { registerHotkeys } from './hotkeys'
import { serveApi } from './ipc'
import { KeyVault } from './keys'
import { setAppMenu } from './menu'
import { notifyReply } from './notifications'
import { TrayIcon } from './tray'
import { platform } from './platform'
import { ChatWindow } from './window'

/**
 * Starts the app: builds each piece, connects them, and hands the result to the UI. The logic
 * lives in core/ (Electron-free) and main/api/ (what the UI can ask for); this file only wires.
 */

registerAttachmentScheme()

/** How old model lists can get before opening the window fetches them again. */
const MODEL_REFRESH_INTERVAL = 6 * 60 * 60 * 1000

/** How often deleted chats past their 30 days are removed. The app can stay open for weeks. */
const PURGE_INTERVAL = 24 * 60 * 60 * 1000

// For development: run against a separate data folder, e.g. a copy of your chats.
if (process.env.POCKAGENT_DATA_DIR) app.setPath('userData', process.env.POCKAGENT_DATA_DIR)

// One copy at a time; opening it again just shows the window.
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

async function start(): Promise<void> {
  app.dock?.hide() // menu bar only, like Mangle
  setAppMenu()

  const dataDir = app.getPath('userData')
  splitLegacySettings(join(dataDir, 'settings.json'), join(dataDir, 'state.json'))
  const settings = new SettingsStore(join(dataDir, 'settings.json'))
  const state = new AppState(join(dataDir, 'state.json'))
  const store = new SqliteChatStore(join(dataDir, 'chats.sqlite'))
  await store.recoverInterrupted()
  await store.purgeDeleted()
  const purgeTimer = setInterval(() => void store.purgeDeleted(), PURGE_INTERVAL)
  const clipboard = new ClipboardOffers()

  const chatWindow = new ChatWindow(state)
  const emit = chatWindow.send.bind(chatWindow)
  // `pnpm dev` loads the UI from the dev server. Until you choose, it records requests and the installed app doesn't.
  const dev = !!process.env.ELECTRON_RENDERER_URL
  const recordsRequests = (s: Settings): boolean => !!resolveSettings(s, dev).recordRequests
  // A streaming reply changes its request with every word, so the inspector hears at most four times a second.
  let requestsTimer: NodeJS.Timeout | null = null
  const recorder = new RequestRecorder(recordsRequests(settings.settings), () => {
    requestsTimer ??= setTimeout(() => {
      requestsTimer = null
      emit({ type: 'requests-changed' })
    }, 250)
  })
  const commands = new CommandRegistry(
    {
      'toggle-window': () => chatWindow.toggle(),
      'toggle-expanded': () => chatWindow.toggleExpanded(),
      'toggle-pinned': () => chatWindow.togglePinned(),
      'hide-window': () => chatWindow.hide(true),
      'act-on-selection': async () => {
        // Reading another app's selection, and pressing ⌘C there, both need Accessibility access.
        if (!platform.canPaste()) {
          platform.requestPastePermission()
          chatWindow.show()
          emit({
            type: 'toast',
            kind: 'info',
            message:
              'To act on selected text, allow pockagent in System Settings › Privacy & Security › Accessibility, then try again.',
          })
          return
        }
        // Read before the window shows: the app you're in has to be in front.
        const text = await platform.selectedText()
        chatWindow.show()
        if (text?.trim()) emit({ type: 'selection', text })
        else
          emit({
            type: 'toast',
            kind: 'info',
            message: 'Select some text in another app first, then press the shortcut.',
          })
      },
      'ask-about-screenshot': async () => {
        if (!platform.canCaptureScreen()) {
          platform.requestScreenPermission()
          chatWindow.show()
          emit({
            type: 'toast',
            kind: 'info',
            message:
              'To ask about a screenshot, allow pockagent in System Settings › Privacy & Security › Screen Recording, then try again.',
          })
          return
        }
        // Out of the way, so you can pick what's under it.
        const wasVisible = chatWindow.isVisible()
        chatWindow.hide(true)
        const data = await platform.captureScreen()
        if (!data) {
          if (wasVisible) chatWindow.show()
          return
        }
        chatWindow.show()
        emit({ type: 'screenshot', image: { kind: 'image', name: 'Screenshot.png', mediaType: 'image/png', data } })
      },
      'open-data-folder': () => void shell.openPath(dataDir),
      'copy-diagnostics': async () => {
        const text = formatDiagnostics({
          appVersion: app.getVersion(),
          packaged: app.isPackaged,
          versions: process.versions,
          os: `${process.platform === 'darwin' ? 'macOS' : process.platform} ${process.getSystemVersion()}`,
          arch: process.arch,
          dataDir,
          homeDir: app.getPath('home'),
          providers: await providers.list(),
          settings: settings.settings,
          chatCount: (await store.listChats()).length,
        })
        await clipboard.writeText(text)
        emit({ type: 'toast', kind: 'info', message: 'Diagnostics copied. Nothing private is included.' })
      },
      'copy-last-request': async () => {
        // The reply's request, not the title or summary written around it.
        const last = recorder.list().findLast((r) => r.label.kind === 'reply' || r.label.kind === 'continue')
        if (!last) {
          throw new Error(
            recorder.on ? 'Nothing recorded yet. Send a message first.' : 'Turn on Record requests in Settings first.',
          )
        }
        await clipboard.writeText(JSON.stringify(last, null, 2))
        emit({ type: 'toast', kind: 'info', message: 'Copied the last reply’s request as JSON.' })
      },
    },
    (id) => {
      chatWindow.show()
      emit({ type: 'run-command', id })
    },
    (error) => emit({ type: 'toast', kind: 'error', message: error.message }),
  )

  const definitions = app.isPackaged ? PROVIDERS : [...PROVIDERS, ...DEV_PROVIDERS]
  const catalogueIds = Object.fromEntries(definitions.flatMap((p) => (p.catalogueId ? [[p.id, p.catalogueId]] : [])))
  const providers = new ProviderRegistry(
    definitions,
    new KeyVault(join(dataDir, 'keys.json')),
    settings,
    state,
    new ModelCatalogue(join(dataDir, 'models.json'), catalogueIds),
    recorder,
    () => emit({ type: 'providers-changed' }),
    // Every call's usage, kept for the usage dashboard. A failed write loses one entry, not the reply.
    (entry) =>
      void store.logUsage(entry).then(
        () => emit({ type: 'usage-changed' }),
        () => {},
      ),
  )

  const tray = new TrayIcon({
    toggleWindow: (bounds) => chatWindow.toggle({ type: 'tray', bounds }),
    openChat: (chatId) => openChat(chatId),
    runCommand: (id) => commands.runAndReport(id),
    recentChats: () => store.listChats(),
    newChatShortcut: () => settings.settings.shortcuts['new-chat'] ?? '',
    settingsShortcut: () => settings.settings.windowShortcuts['open-settings'] ?? '',
  })

  const chats = new ChatService({
    store,
    providers,
    settings,
    emit,
    isWindowVisible: () => chatWindow.isVisible(),
    onStatusesChanged: (statuses) => tray.setStatuses(statuses),
    onUnseenReply: (chat, message) => {
      if (settings.settings.notifications) notifyReply(chat, message, () => openChat(chat.id))
    },
  })

  chatWindow.onShown(() => {
    chats.markSeen()
    warnAboutShortcuts()
    void providers.refreshIfStale(MODEL_REFRESH_INTERVAL)
    // The UI focuses the composer on this event, so it goes out even if the clipboard can't be read.
    void clipboard
      .offer()
      .catch(() => null)
      .then((offer) => emit({ type: 'window-shown', clipboard: offer }))
  })

  function openChat(chatId: string): void {
    chatWindow.show()
    emit({ type: 'open-chat', chatId })
  }

  let registeredShortcuts = ''
  let shortcutWarning: string | null = null
  function applyShortcuts(shortcuts: Settings['shortcuts']): void {
    // Only when they change, or every settings change would repeat the warning below.
    const key = JSON.stringify(shortcuts)
    if (key === registeredShortcuts) return
    registeredShortcuts = key
    const failed = registerHotkeys(shortcuts, commands.globalHandlers())
    shortcutWarning =
      failed.length > 0 ? `Another app is using ${failed.join(' and ')}. Pick a different shortcut in Settings.` : null
    warnAboutShortcuts()
  }

  /** Waits until the window is on screen: at launch it's hidden, and a toast there would go unseen. */
  function warnAboutShortcuts(): void {
    if (!shortcutWarning || !chatWindow.isVisible()) return
    emit({ type: 'toast', kind: 'error', message: shortcutWarning })
    shortcutWarning = null
  }

  function applySettings(next: Settings): void {
    nativeTheme.themeSource = next.appearance
    if (app.isPackaged && app.getLoginItemSettings().openAtLogin !== next.launchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin })
    }
    applyShortcuts(next.shortcuts)
    recorder.setEnabled(recordsRequests(next))
  }

  const ctx: AppContext = {
    store,
    chats,
    providers,
    settings,
    state,
    commands,
    clipboard,
    chatWindow,
    recorder,
    dev,
    emit,
    applySettings,
  }
  serveAttachments(store)
  serveApi(createApi(ctx), chatWindow.win.webContents)

  applySettings(settings.settings)
  void providers.refreshModels()

  // Opening the app yourself shows the window; starting at login stays quietly in the menu bar.
  if (!app.getLoginItemSettings().wasOpenedAtLogin) {
    chatWindow.win.webContents.once('did-finish-load', () => chatWindow.show())
  }

  app.on('second-instance', () => chatWindow.show())
  app.on('activate', () => chatWindow.show()) // clicking the app icon while it's already running
  app.on('before-quit', () => chatWindow.prepareToQuit())
  app.on('will-quit', () => {
    clearInterval(purgeTimer)
    store.close()
  })
}
