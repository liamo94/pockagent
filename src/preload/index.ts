import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { API_METHODS, IPC, type PockagentApi } from '@shared/api'
import { localeFrom } from '@shared/locale'
import type { AppEvent } from '@shared/types'

// Builds `window.pockagent` from the method list: every call becomes one IPC invoke.
const api: Record<string, unknown> = Object.fromEntries(
  Object.entries(API_METHODS).map(([group, methods]) => [
    group,
    Object.fromEntries(
      Object.keys(methods).map((method) => [
        method,
        (...args: unknown[]) =>
          ipcRenderer.invoke(IPC.invoke, `${group}.${method}`, args).catch((error: Error) => {
            // Electron adds "Error invoking remote method '…': Error: " to errors from main.
            throw new Error(error.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''))
          }),
      ]),
    ),
  ]),
)

api.onEvent = ((listener) => {
  const handler = (_: unknown, event: AppEvent): void => listener(event)
  ipcRenderer.on(IPC.event, handler)
  return () => ipcRenderer.off(IPC.event, handler)
}) satisfies PockagentApi['onEvent']

api.pathForFile = ((file) => webUtils.getPathForFile(file)) satisfies PockagentApi['pathForFile']

// Your Mac's language, which main passes as a switch (13.15).
api.locale = localeFrom(process.argv) satisfies PockagentApi['locale']

contextBridge.exposeInMainWorld('pockagent', api)
