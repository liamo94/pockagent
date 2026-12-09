import { app, session, type Session } from 'electron'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'

/**
 * Local-only mode's catch-all (7.6): while it's on, main refuses any request to an address that
 * isn't on this Mac or your network, from main itself (fetch, which the AI SDK and our own code
 * use) or from the app's pages (every Electron session). Each feature that goes online stops by
 * itself first; this is for one that's missed. Opening a link in your browser isn't a request
 * from pockagent, so it still works.
 */
export function guardNetwork(isOn: () => boolean): void {
  const fetch = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (isOn() && !isLocalAddress(url)) {
      return Promise.reject(new TypeError(`${LOCAL_ONLY}: pockagent won’t reach ${URL.parse(url)?.host ?? url}.`))
    }
    return fetch(input, init)
  }
  const guard = (s: Session): void =>
    s.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) =>
      done({ cancel: isOn() && !isLocalAddress(details.url) }),
    )
  guard(session.defaultSession)
  app.on('session-created', guard)
}
