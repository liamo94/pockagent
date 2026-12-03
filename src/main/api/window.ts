import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const windowApi = ({ window, clipboard, emit }: AppContext): ApiGroups['window'] => ({
  ready: () => window.uiReady(),
  hide: () => window.hide(true),
  toggleExpanded: () => window.toggleExpanded(),
  togglePinned: () => window.togglePinned(),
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
    window.hide(true)
    // Give the previous app a moment to come forward before pressing ⌘V.
    setTimeout(() => void platform.paste().catch(() => {}), 150)
  },
})
