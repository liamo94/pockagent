import { useEffect } from 'react'
import { messageText } from '@shared/message-parts'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'

/** Shortcuts inside the window. The global ones (show/hide, new chat) live in the main process. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const state = useStore.getState()
      const chatId = state.currentChatId
      const key = e.key.toLowerCase()

      // Something on the page already handled this key, e.g. ⌘↩ in the edit box.
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        // Dialogs and menus handle their own Esc first.
        if (document.querySelector('[role="dialog"], [role="menu"]')) return
        if (state.view === 'settings') state.setView('chat')
        else api.window.hide()
        return
      }
      if (!e.metaKey) return

      if (key === 'n' && !e.shiftKey) void state.openChat(null)
      else if (key === 'k') state.setPaletteOpen(!state.paletteOpen)
      else if (key === 'e' && e.shiftKey) api.window.toggleExpanded()
      else if (key === ',') state.setView('settings')
      else if (key === 'w') api.window.hide()
      else if (key === '.' && chatId) void api.messages.stop(chatId)
      else if (e.key === 'Enter' && chatId) {
        const reply = state.messages[chatId]?.findLast((m) => m.role === 'assistant' && messageText(m))
        if (reply) void api.window.pasteBack(messageText(reply))
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
