import type { AttachmentInput } from '@shared/types'
import { platform } from './platform'
import type { ChatWindow } from './window'

/**
 * A screenshot of a region or window you pick with macOS's own picker, for Ask about a screenshot and ⌘K → Attach
 * screenshot. The window hides meanwhile, so you can pick what's under it, then comes back: where
 * it was, or with the shot if it was hidden. `quick` (⌃⌥S): with a shot, the caller brings it back
 * as the answer view instead. Null if you cancel. Throws a sentence to show you without Screen
 * Recording access. Run it inside `exclusive` (exclusive.ts).
 */
export async function pickScreenshot(chatWindow: ChatWindow, { quick = false } = {}): Promise<AttachmentInput | null> {
  if (!platform.canCaptureScreen()) {
    platform.requestScreenPermission()
    throw new Error(
      'To take a screenshot, allow pockagent in System Settings › Privacy & Security › Screen Recording, then try again. If it still doesn’t work, quit and reopen pockagent.',
    )
  }
  const wasVisible = chatWindow.isVisible()
  // The answer view becomes the usual window as it hides, so it can't come back as it was.
  const wasQuick = chatWindow.isQuick()
  // At once, not fading out, so it isn't in the picture.
  chatWindow.hide(true, { now: true })
  const data = await platform.captureScreen()
  // Back where it was, or next to where you picked.
  if (data && quick) return shot(data)
  if (wasVisible && !wasQuick) chatWindow.show({ type: 'same' }, { back: true })
  else if (data || wasVisible) chatWindow.show({ type: 'cursor' }, { back: wasVisible })
  return data && shot(data)
}

const shot = (data: Uint8Array): AttachmentInput => ({
  kind: 'image',
  name: 'Screenshot.png',
  mediaType: 'image/png',
  data,
})
