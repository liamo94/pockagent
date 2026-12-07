import type { AttachmentInput } from '@shared/types'
import { platform } from './platform'
import type { ChatWindow } from './window'

/** A screenshot is being picked, so another can't start over it. */
let picking = false

/**
 * A screenshot of a region or window you pick with macOS's own picker, for ⌃⌥S and ⌘K → Attach
 * screenshot. The window hides meanwhile, so you can pick what's under it, then comes back: where
 * it was, or with the shot if it was hidden. Null if you cancel, or one is already being picked. Throws
 * a sentence to show you without Screen Recording access.
 */
export async function pickScreenshot(chatWindow: ChatWindow): Promise<AttachmentInput | null> {
  if (!platform.canCaptureScreen()) {
    platform.requestScreenPermission()
    throw new Error(
      'To take a screenshot, allow pockagent in System Settings › Privacy & Security › Screen Recording, then try again. If it still doesn’t work, quit and reopen pockagent.',
    )
  }
  if (picking) return null
  picking = true
  try {
    const wasVisible = chatWindow.isVisible()
    chatWindow.hide(true)
    const data = await platform.captureScreen()
    // Back where it was, or next to where you picked if it was hidden.
    if (wasVisible) chatWindow.show({ type: 'same' })
    else if (data) chatWindow.show()
    return data && { kind: 'image', name: 'Screenshot.png', mediaType: 'image/png', data }
  } finally {
    picking = false
  }
}
