import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const windowApi = ({ chatWindow, clipboard, emit }: AppContext): ApiGroups['window'] => ({
  ready: () => chatWindow.uiReady(),
  pasteBack: async (text) => {
    await clipboard.writeText(text)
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
    chatWindow.hide(true)
    // Give the previous app a moment to come forward before pressing ⌘V.
    setTimeout(() => void platform.paste().catch(() => {}), 150)
  },
  setQuickHeight: (height) => {
    if (Number.isFinite(height)) chatWindow.setQuickHeight(height)
  },
  leaveQuick: () => chatWindow.leaveQuick(),
  startDrag: () => chatWindow.startDrag(),
  drag: () => chatWindow.drag(),
})
