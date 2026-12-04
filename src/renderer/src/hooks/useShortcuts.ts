import { useEffect } from 'react'
import { toAccelerator } from '@shared/shortcuts'
import { api } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { useStore } from '@/lib/store'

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
      const shortcuts = state.settings?.windowShortcuts ?? {}
      const id = Object.keys(shortcuts).find((commandId) => shortcuts[commandId] === keys)
      // A shortcut whose command doesn't apply right now (⌘. with nothing running) is left alone.
      if (id && runCommand(id)) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
