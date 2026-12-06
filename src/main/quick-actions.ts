import { oneAtATime } from '@core/lib/one-at-a-time'
import type { AppEvent } from '@shared/types'
import { platform } from './platform'
import type { ChatWindow } from './window'

type Handler = () => Promise<void>

/**
 * The global shortcuts for quick questions: a quick answer (⌃⌥Q), and the two that reach into
 * other apps, act on selected text (⌃⌥A) and ask about a screenshot (⌃⌥S). Those two share the
 * clipboard and the screen, so a press while one is still running is skipped. The window comes
 * forward with a toast when either can't go on, since the toast would go unseen behind another app.
 */
export function quickActions(
  chatWindow: ChatWindow,
  emit: (event: AppEvent) => void,
): { 'quick-answer': Handler; 'act-on-selection': Handler; 'ask-about-screenshot': Handler } {
  const exclusive = oneAtATime()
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
      if (!text?.trim()) return say('Select some text in another app first, then press the shortcut.')
      // First, so the answer view opens on what to do with it.
      emit({ type: 'selection', text })
      chatWindow.showQuick()
    }),
    'ask-about-screenshot': shown(async () => {
      if (!platform.canCaptureScreen()) {
        platform.requestScreenPermission()
        return say(
          'To ask about a screenshot, allow pockagent in System Settings › Privacy & Security › Screen Recording, then try again. If it still doesn’t work, quit and reopen pockagent.',
        )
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
    }),
  }
}
