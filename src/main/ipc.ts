import { ipcMain, type WebContents } from 'electron'
import { IPC, type ApiGroups, type UnlockApi } from '@shared/api'

/**
 * Answers calls from the UI. Each call arrives as "group.method" plus its arguments, and only
 * `allowed` may make them: the chat window, or the unlock window before it (7.17). Returns how to
 * stop, for the unlock window to hand over.
 */
export function serveApi(handlers: ApiGroups | { unlock: UnlockApi }, allowed: WebContents): () => void {
  ipcMain.handle(IPC.invoke, (event, path: string, args: unknown[]) => {
    if (event.sender !== allowed) throw new Error('Unknown sender')
    const [group, method] = path.split('.') as [string, string]
    const groups = handlers as Record<string, Record<string, ((...a: unknown[]) => unknown) | undefined> | undefined>
    const fn = groups[group]?.[method]
    if (!fn) throw new Error(`Unknown method ${path}`)
    return fn(...args)
  })
  return () => ipcMain.removeHandler(IPC.invoke)
}
