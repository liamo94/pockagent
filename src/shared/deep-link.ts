/**
 * pockagent:// links (10.5): other apps, scripts, Shortcuts' Open URLs and web pages can open
 * pockagent at a new chat or the quick box with your words in it, or at a chat. A link only fills
 * in; you send. Anything can open a link, so it never sends, spends or runs a tool by itself.
 *
 *   pockagent://ask?q=…           a new chat, the text in the composer; also model=provider/model,
 *                                 persona=<name>, folder=<path>
 *   pockagent://quick?q=…         the quick answer box, filled in
 *   pockagent://chat/<id>         that chat (⌘K → Copy link to chat, or a chat's menu → Copy link)
 */

export const SCHEME = 'pockagent'

/** The longest text a link fills in; past it, the rest is left out. */
const MAX_TEXT = 20_000

export type DeepLink =
  | { kind: 'ask'; text: string; model?: { providerId: string; modelId: string }; persona?: string; folder?: string }
  | { kind: 'quick'; text: string }
  | { kind: 'chat'; id: string }

/** What a pockagent:// link asks for, or null for one it doesn't know. */
export function parseDeepLink(link: string): DeepLink | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== `${SCHEME}:`) return null
  // `pockagent://ask?q=` has `ask` as its host; `pockagent:ask?q=` has it as its path.
  const [head = '', ...rest] = [url.hostname, ...url.pathname.split('/')].filter(Boolean)
  const text = (url.searchParams.get('q') ?? '').slice(0, MAX_TEXT)
  switch (head.toLowerCase()) {
    case 'ask': {
      const [providerId, ...model] = (url.searchParams.get('model') ?? '').split('/')
      const persona = url.searchParams.get('persona')?.trim()
      const folder = url.searchParams.get('folder')?.trim()
      return {
        kind: 'ask',
        text,
        ...(providerId && model.length > 0 && { model: { providerId, modelId: model.join('/') } }),
        ...(persona && { persona }),
        ...(folder && { folder }),
      }
    }
    case 'quick':
      return { kind: 'quick', text }
    case 'chat':
      return rest[0] && /^[\w-]{1,100}$/.test(rest[0]) ? { kind: 'chat', id: rest[0] } : null
    default:
      return null
  }
}

/** The link that opens chat `id`, for ⌘K → Copy link to chat and a chat's menu → Copy link. */
export const chatLink = (id: string): string => `${SCHEME}://chat/${id}`

/**
 * The chat a pasted link is to, when the paste is that link alone: pasted into the composer, it
 * links that chat into the message (8.4), as @ does. Null for anything else, which pastes as text.
 */
export function pastedChatId(text: string): string | null {
  const link = parseDeepLink(text.trim())
  return link?.kind === 'chat' ? link.id : null
}
