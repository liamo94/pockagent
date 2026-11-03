import { join } from 'node:path'
import { app, nativeTheme, Notification, protocol } from 'electron'
import { ModelCatalogue } from '@core/ai/models/catalogue'
import { PROVIDERS } from '@core/ai/models/providers'
import { ProviderRegistry } from '@core/ai/models/registry'
import { ChatService } from '@core/chats/chat-service'
import { AppState, splitLegacySettings } from '@core/settings/app-state'
import { SettingsStore } from '@core/settings/settings-store'
import { SqliteChatStore } from '@core/storage/sqlite-chat-store'
import type { ApiGroups } from '@shared/api'
import { messageText } from '@shared/message-parts'
import type { AttachmentInput, Settings } from '@shared/types'
import { ClipboardOffers } from './clipboard'
import { registerHotkeys } from './hotkeys'
import { serveApi } from './ipc'
import { KeyVault } from './keys'
import { platform } from './platform'
import { TrayIcon } from './tray'
import { ChatWindow } from './window'

/** Attachment images are served to the UI as pockagent-attachment://<id>. */
const ATTACHMENT_SCHEME = 'pockagent-attachment'
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_TEXT_BYTES = 2 * 1024 * 1024

protocol.registerSchemesAsPrivileged([
  { scheme: ATTACHMENT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// One copy at a time; opening it again just shows the window.
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

function checkAttachments(attachments: AttachmentInput[]): void {
  for (const a of attachments) {
    const limit = a.kind === 'image' ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES
    if (a.kind !== 'image' && a.kind !== 'text') throw new Error('Only images and text files can be attached.')
    if (a.data.byteLength > limit) throw new Error(`${a.name} is too large to attach.`)
  }
}

async function start(): Promise<void> {
  app.dock?.hide() // menu bar only, like Mangle

  const dataDir = app.getPath('userData')
  splitLegacySettings(join(dataDir, 'settings.json'), join(dataDir, 'state.json'))
  const settings = new SettingsStore(join(dataDir, 'settings.json'))
  const state = new AppState(join(dataDir, 'state.json'))
  const store = new SqliteChatStore(join(dataDir, 'chats.sqlite'))
  await store.recoverInterrupted()
  const clipboardOffers = new ClipboardOffers()
  const notifications = new Set<Notification>() // held so they aren't garbage-collected

  const window: ChatWindow = new ChatWindow(state, {
    onShown: () => {
      chats.markSeen()
      void clipboardOffers.offer().then((clipboard) => window.send({ type: 'window-shown', clipboard }))
    },
    onHidden: () => {},
  })
  const emit = window.send.bind(window)

  const providers = new ProviderRegistry(
    PROVIDERS,
    new KeyVault(join(dataDir, 'keys.json')),
    settings,
    state,
    new ModelCatalogue(
      join(dataDir, 'models.json'),
      Object.fromEntries(
        PROVIDERS.flatMap((p) => (p.auth === 'api-key' && p.catalogueId ? [[p.id, p.catalogueId]] : [])),
      ),
    ),
    () => emit({ type: 'providers-changed' }),
  )

  const tray = new TrayIcon({
    toggleWindow: (bounds) => window.toggle({ type: 'tray', bounds }),
    openChat: (chatId) => openChat(chatId),
    openSettings: () => {
      window.show()
      emit({ type: 'navigate', view: 'settings' })
    },
    recentChats: () => store.listChats(),
    newChatShortcut: () => settings.settings.shortcuts['new-chat'] ?? '',
  })

  const chats = new ChatService({
    store,
    providers,
    settings,
    emit,
    isWindowVisible: () => window.isVisible(),
    onStatusesChanged: (statuses) => tray.setStatuses(statuses),
    onUnseenReply: (chat, message) => {
      if (!settings.settings.notifications || !Notification.isSupported()) return
      const notification = new Notification({
        title: chat.title,
        body: message.status === 'error' ? (message.error ?? 'The reply failed.') : messageText(message).slice(0, 200),
      })
      notification.on('click', () => openChat(chat.id))
      notification.on('close', () => notifications.delete(notification))
      notifications.add(notification)
      notification.show()
    },
  })

  function openChat(chatId: string | null): void {
    window.show()
    emit({ type: 'open-chat', chatId })
  }

  function applySettings(next: Settings): void {
    nativeTheme.themeSource = next.appearance
    if (app.isPackaged && app.getLoginItemSettings().openAtLogin !== next.launchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin })
    }
    const failed = registerHotkeys(next.shortcuts, {
      'toggle-window': () => window.toggle(),
      'new-chat': () => openChat(null),
    })
    if (failed.length > 0) {
      emit({
        type: 'toast',
        kind: 'error',
        message: `Another app is using ${failed.join(' and ')}. Pick a different shortcut in Settings.`,
      })
    }
  }

  protocol.handle(ATTACHMENT_SCHEME, async (request) => {
    const found = await store.getAttachmentData(new URL(request.url).hostname)
    if (!found) return new Response('Not found', { status: 404 })
    return new Response(Buffer.from(found.data), { headers: { 'content-type': found.mediaType } })
  })

  const api: ApiGroups = {
    chats: {
      list: () => store.listChats(),
      create: async (model) => {
        const chosen = model ?? providers.defaultModel()
        if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
        const chat = await store.createChat(chosen)
        emit({ type: 'chats-changed' })
        return chat
      },
      rename: async (chatId, title) => {
        await store.updateChat(chatId, { title: title.trim() || 'Untitled', titleSource: 'user' })
        emit({ type: 'chats-changed' })
      },
      setModel: async (chatId, model) => {
        await store.updateChat(chatId, { model })
        emit({ type: 'chats-changed' })
      },
      delete: (chatId) => chats.deleteChat(chatId),
      search: (query) => store.search(query),
      viewing: (chatId) => chats.setViewing(chatId),
    },
    messages: {
      list: (chatId) => store.listMessages(chatId),
      send: async (chatId, text, attachments) => {
        checkAttachments(attachments)
        await chats.send(chatId, text, attachments)
      },
      stop: async (chatId) => chats.stop(chatId),
      regenerate: (chatId) => chats.regenerate(chatId),
      editLast: (chatId, text) => chats.editLast(chatId, text),
    },
    providers: {
      list: async () => providers.list(),
      addKey: (providerId, key) => providers.addKey(providerId, key),
      connect: (providerId) => providers.connect(providerId),
      disconnect: async (providerId) => providers.disconnect(providerId),
      refreshModels: () => providers.refreshModels(),
      defaultModel: async () => providers.defaultModel(),
    },
    settings: {
      get: async () => settings.settings,
      update: async (patch) => {
        const next = settings.update(patch)
        applySettings(next)
        emit({ type: 'settings-changed', settings: next })
        return next
      },
    },
    clipboard: {
      take: () => clipboardOffers.take(),
      dismiss: () => void clipboardOffers.dismiss(),
    },
    window: {
      hide: () => window.hide(true),
      toggleExpanded: () => window.toggleExpanded(),
      togglePinned: () => window.togglePinned(),
      pasteBack: async (text) => {
        await clipboardOffers.writeText(text)
        if (!platform.canPaste()) {
          // Asked for the first time you use it, never at launch.
          platform.requestPastePermission()
          emit({
            type: 'toast',
            kind: 'info',
            message:
              'Reply copied. To paste it automatically, allow pockagent in System Settings › Privacy & Security › Accessibility.',
          })
          return
        }
        window.hide(true)
        // Give the previous app a moment to come forward before pressing ⌘V.
        setTimeout(() => void platform.paste().catch(() => {}), 150)
      },
    },
  }
  serveApi(api, window.win.webContents)

  applySettings(settings.settings)
  void providers.refreshModels()

  // Opening the app yourself shows the window; starting at login stays quietly in the menu bar.
  if (!app.getLoginItemSettings().wasOpenedAtLogin) {
    window.win.webContents.once('did-finish-load', () => window.show())
  }

  app.on('second-instance', () => window.show())
  app.on('activate', () => window.show()) // clicking the app icon while it's already running
  app.on('before-quit', () => window.prepareToQuit())
  app.on('will-quit', () => store.close())
}
