/**
 * Local-only mode (7.6): only models on this Mac or your own network, and nothing else sent over
 * the internet. Turned on in Settings → Privacy or ⌘K. The registry lists and runs only local
 * models (core/ai/models/registry.ts), each feature that goes online stops (models.dev prices,
 * fetching links, OpenAI transcription, web access in previews), and main refuses any request to
 * an address that isn't local underneath (main/local-only.ts). Opening a link in your browser
 * still works: that's the browser, not pockagent.
 */

/** What a blocked request or feature says. */
export const LOCAL_ONLY = 'Local only is on'

/**
 * Whether `url` is on this Mac or your local network: localhost, a private IP address (10.x,
 * 172.16–31.x, 192.168.x, link-local, IPv6 unique-local), a `.local` name, or a one-word name your
 * network resolves. Anything else is the internet. App schemes (file:, data:, the app's own) are local.
 */
export function isLocalAddress(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) return true
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (!host.includes('.') && !host.includes(':')) return true
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)?.slice(1).map(Number)
  if (v4) {
    const [a, b] = v4 as [number, number]
    return (
      a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
    )
  }
  if (host.includes(':')) return host === '::1' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host)
  return false
}
