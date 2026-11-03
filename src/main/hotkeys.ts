import { globalShortcut } from 'electron'
import type { Settings } from '@shared/types'

interface Handlers {
  toggle: () => void
  newChat: () => void
}

/** Registers the global shortcuts. Returns the ones another app already owns. */
export function registerHotkeys(shortcuts: Settings['shortcuts'], handlers: Handlers): string[] {
  globalShortcut.unregisterAll()
  const failed: string[] = []
  for (const [name, accelerator] of Object.entries(shortcuts) as [keyof Handlers, string][]) {
    if (!accelerator) continue
    try {
      if (!globalShortcut.register(accelerator, handlers[name])) failed.push(accelerator)
    } catch {
      failed.push(accelerator)
    }
  }
  return failed
}
