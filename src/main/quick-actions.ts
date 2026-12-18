import type { AppEvent } from '@shared/types'
import { exclusive } from './exclusive'
import { platform } from './platform'
import { pickScreenshot } from './screenshot'
import type { ChatWindow } from './window'

type Handler = () => Promise<void>

/**
 * The commands for quick questions, from a global shortcut or the menu bar menu: a quick answer
 * (⌃⌥Q), and the two that reach into other apps, act on selected text and ask about a screenshot
 * (no keys unless you set them). Those two share the clipboard and the screen, so a press while one is still running is skipped (exclusive.ts). The window comes
 * forward with a toast when either can't go on, since the toast would go unseen behind another app.
 */
export function quickActions(
  chatWindow: ChatWindow,
  emit: (event: AppEvent) => void,
): { 'quick-answer': Handler; 'act-on-selection': Handler; 'ask-about-screenshot': Handler } {
  const say = (message: string): void => {
    chatWindow.show()
    emit({ type: 'toast', kind: 'info', message })
  }
  /** Runs `task`, and shows any error it throws in the window. */
  const shown =
    (task: Handler): Handler =>
    () =>
      exclusive(task)().catch((error: Error) => {
        chatWindow.show()
        emit({ type: 'toast', kind: 'error', message: error.message })
      })

  return {
    // The compact answer view, empty, for a question. Pressed again while it's open, it goes away.
    'quick-answer': async () => {
      if (chatWindow.isQuick() && chatWindow.win.isFocused()) return chatWindow.hide(true)
      emit({ type: 'quick-ask' })
      chatWindow.showQuick()
    },
    'act-on-selection': shown(async () => {
      // Reading another app's selection, and pressing ⌘C there, both need Accessibility access.
      if (!platform.canPaste()) {
        platform.requestPastePermission()
        return say(
          'To act on selected text, allow pockagent in System Settings › Privacy & Security › Accessibility, then try again.',
        )
      }
      // Read before the window shows: the app you're in has to be in front.
      const text = await platform.selectedText()
      if (!text?.trim()) return say('Select some text in another app first, then try again.')
      // First, so the answer view opens on what to do with it.
      emit({ type: 'selection', text })
      chatWindow.showQuick()
    }),
    // The answer view, with the shot and a box to ask about it.
    'ask-about-screenshot': shown(async () => {
      const image = await pickScreenshot(chatWindow, { quick: true })
      if (!image) return
      emit({ type: 'screenshot', image })
      chatWindow.showQuick()
    }),
  }
}
