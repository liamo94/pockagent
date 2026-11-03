import { globalShortcut } from 'electron'

/**
 * Registers global shortcuts: an Electron accelerator per command ID. Returns the accelerators
 * another app already owns.
 */
export function registerHotkeys(shortcuts: Record<string, string>, handlers: Record<string, () => void>): string[] {
  globalShortcut.unregisterAll()
  const failed: string[] = []
  for (const [id, accelerator] of Object.entries(shortcuts)) {
    const handler = handlers[id]
    if (!accelerator || !handler) continue
    try {
      if (!globalShortcut.register(accelerator, handler)) failed.push(accelerator)
    } catch {
      failed.push(accelerator)
    }
  }
  return failed
}
