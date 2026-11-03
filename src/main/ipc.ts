import { ipcMain, type WebContents } from 'electron'
import { IPC, type ApiGroups } from '@shared/api'

/**
 * Answers calls from the UI. Each call arrives as "group.method" plus its arguments, and only
 * the chat window may make them.
 */
export function serveApi(handlers: ApiGroups, allowed: WebContents): void {
  ipcMain.handle(IPC.invoke, (event, path: string, args: unknown[]) => {
    if (event.sender !== allowed) throw new Error('Unknown sender')
    const [group, method] = path.split('.') as [keyof ApiGroups, string]
    const fn = (handlers[group] as Record<string, ((...a: unknown[]) => unknown) | undefined>)?.[method]
    if (!fn) throw new Error(`Unknown method ${path}`)
    return fn(...args)
  })
}
