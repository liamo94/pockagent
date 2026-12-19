import { fileURLToPath } from 'node:url'
import { app, shell } from 'electron'
import type { ApiGroups } from '@shared/api'
import { linkKind } from '@shared/links'
import { isWindowPlace } from '@shared/window-move'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const windowApi = ({ chatWindow, clipboard, emit }: AppContext): ApiGroups['window'] => ({
  ready: () => chatWindow.uiReady(),
  pasteBack: async (text, html) => {
    await clipboard.writeText(text, typeof html === 'string' ? html : undefined)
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
    // At once, not fading out: the ⌘V below is for the app behind it.
    chatWindow.hide(true, { now: true })
    // Give the previous app a moment to come forward before pressing ⌘V.
    setTimeout(() => void platform.paste().catch(() => {}), 150)
  },
  setQuickHeight: (height) => {
    if (Number.isFinite(height)) chatWindow.setQuickHeight(height)
  },
  leaveQuick: () => chatWindow.leaveQuick(),
  startDrag: () => chatWindow.startDrag(),
  drag: () => chatWindow.drag(),
  openLink: async (url) => {
    if (typeof url !== 'string') return
    const kind = linkKind(url)
    // Opening a file could run it, so it's only shown. The window stays for that, so you can drag
    // the file in; for anything else it goes, so the page isn't under it.
    if (kind === 'file') shell.showItemInFolder(fileURLToPath(url))
    else if (kind !== 'blocked') {
      chatWindow.hideForLink()
      await shell.openExternal(url)
    }
  },
  linkApp: async (url) => (typeof url === 'string' ? app.getApplicationNameForProtocol(url) : ''),
  resize: (size) => chatWindow.resizeTo(size),
  move: (place) => {
    if (isWindowPlace(place)) chatWindow.moveTo(place)
  },
  canPaste: async () => platform.canPaste(),
  allowPaste: async () => platform.requestPastePermission(),
})
