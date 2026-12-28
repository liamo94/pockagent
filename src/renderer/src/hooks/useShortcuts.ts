import { NO_SELECTION } from '@shared/chat-selection'
import { useEffect } from 'react'
import { isCommandId } from '@shared/commands'
import { commandForKeys, editsText, toAccelerator } from '@shared/shortcuts'
import { runCommand } from '@/lib/commands'
import { showsQuickAnswer, typingInComposer, useStore } from '@/lib/store'

const hasText = (target: EventTarget | null): boolean =>
  ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.value !== '') ||
  typingInComposer(target)

/** ⌘K, or a dropdown menu, is open over the window. */
const overlayOpen = (): boolean => !!document.querySelector('[role="dialog"], [role="menu"]')

/**
 * Shortcuts inside the window: each command's from Settings (shared/commands.ts), plus Esc and a
 * mouse's side buttons. The global ones (show/hide, new chat) are registered by the main process.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const state = useStore.getState()

      // Something on the page already handled this key, e.g. ⌘↩ in the edit box.
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        // Dialogs and menus handle their own Esc first.
        if (overlayOpen()) return
        // Chats picked in the sidebar (11.8) are let go first.
        if (state.chatSelection.ids.length > 0) state.setChatSelection(NO_SELECTION)
        else if (state.view !== 'chat') state.setView('chat')
        else runCommand('hide-window')
        return
      }

      const keys = toAccelerator(e)
      if (!keys) return
      // A text box with text in it keeps its editing keys, so ⌘⌫ deletes a line even if you gave it a command.
      if (editsText(keys) && hasText(e.target)) return
      const id = commandForKeys(keys, state.settings?.windowShortcuts ?? {}, {
        overlayOpen: overlayOpen(),
        repeat: e.repeat,
        quickView: state.quick ? (showsQuickAnswer(state) ? 'answer' : 'asking') : undefined,
      })
      // A shortcut whose command doesn't apply right now (⌘. with nothing running) is left alone.
      if (id && isCommandId(id) && runCommand(id)) e.preventDefault()
    }
    // ⌃Tab goes through chats while you hold Control, and ends when you let go (or the window
    // loses the keyboard). Any modifier counts, in case its shortcut was changed in Settings.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (!e.ctrlKey && !e.altKey && !e.metaKey) useStore.getState().endChatCycle()
    }
    const onBlur = (): void => useStore.getState().endChatCycle()
    // A mouse's side buttons go back and forward (11.9), as in a browser.
    const onMouseUp = (e: MouseEvent): void => {
      if (e.button !== 3 && e.button !== 4) return
      e.preventDefault()
      if (!overlayOpen()) runCommand(e.button === 3 ? 'back-to-chat' : 'go-forward')
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])
}
