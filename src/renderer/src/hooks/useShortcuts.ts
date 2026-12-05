import { useEffect } from 'react'
import { editsText, toAccelerator } from '@shared/shortcuts'
import { api } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useStore } from '@/lib/store'

const hasText = (target: EventTarget | null): boolean =>
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.value !== ''

/**
 * Shortcuts inside the window: each command's from Settings (shared/commands.ts), plus Esc. The
 * global ones (show/hide, new chat) are registered by the main process.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const state = useStore.getState()

      // Something on the page already handled this key, e.g. ⌘↩ in the edit box.
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        // Dialogs and menus handle their own Esc first.
        if (document.querySelector('[role="dialog"], [role="menu"]')) return
        if (state.view === 'settings') state.setView('chat')
        else api.window.hide()
        return
      }

      const keys = toAccelerator(e)
      if (!keys) return
      // A text box with text in it keeps its editing keys, so ⌘⌫ deletes a line, not the chat.
      if (editsText(keys) && hasText(e.target)) return
      const shortcuts = state.settings?.windowShortcuts ?? {}
      const id = Object.keys(shortcuts).find((commandId) => shortcuts[commandId] === keys)
      // A shortcut whose command doesn't apply right now (⌘. with nothing running) is left alone.
      if (id && runCommand(id)) e.preventDefault()
    }
    // ⌃Tab goes through chats while you hold Control, and ends when you let go (or the window
    // loses the keyboard). Any modifier counts, in case its shortcut was changed in Settings.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (!e.ctrlKey && !e.altKey && !e.metaKey) useStore.getState().endChatCycle()
    }
    const onBlur = (): void => useStore.getState().endChatCycle()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}
