import { useRef, useState, type RefObject } from 'react'
import { Masks, findSecrets, maskSecrets, type Secret, type SecretsIn } from '@shared/secrets'
import { useStore, type DraftAttachment } from './store'

/**
 * Checking what you send for secrets (shared/secrets.ts), and the masks each chat has used. The
 * masks are kept here, in memory, so pasting a reply back can put the real secrets back while the
 * app is open, and no secret is ever saved. '' is the new chat's, until it's created.
 */
const chatMasks = new Map<string, Masks>()

export function masksFor(chatId: string | null): Masks {
  const key = chatId ?? ''
  const masks = chatMasks.get(key) ?? new Masks()
  chatMasks.set(key, masks)
  return masks
}

/** A chat started with masks of its own: a quick answer, or ⌃⌥A on a selection. */
export const keepMasks = (chatId: string, masks: Masks): void => void chatMasks.set(chatId, masks)

/** Text for a chat that doesn't exist yet with its secrets masked, and the masks to keep with it. */
export function maskForNewChat(text: string): { text: string; masks: Masks } {
  const masks = new Masks()
  return { text: maskSecrets(text, findSecrets(text), masks), masks }
}

/** The new chat's masks go with it once it's created. */
export function moveMasks(from: string | null, to: string): void {
  const masks = chatMasks.get(from ?? '')
  if (!masks) return
  chatMasks.delete(from ?? '')
  chatMasks.set(to, masks)
}

/** A reply about to be pasted back, with the secrets its masks stood for put back. */
export const restoreSecrets = (chatId: string | null, text: string): string =>
  chatId ? (chatMasks.get(chatId)?.restore(text) ?? text) : text

/** Attachments that go as text: files, the clipboard, a folder's ticked files. */
const asText = (p: DraftAttachment): boolean => p.input.kind === 'text'

const decode = (p: DraftAttachment): string => new TextDecoder().decode(p.input.data)

/** The secrets in a message (or a selection: `where`) and its attachments that go as text. */
export function secretsIn(text: string, attachments: DraftAttachment[] = [], where = 'your message'): SecretsIn[] {
  const found: SecretsIn[] = [{ where, secrets: findSecrets(text) }]
  for (const p of attachments.filter(asText)) found.push({ where: p.input.name, secrets: findSecrets(decode(p)) })
  return found.filter((f) => f.secrets.length > 0)
}

/** A message and its attachments with every secret masked, using the chat's masks. */
export function maskDraft(
  chatId: string | null,
  text: string,
  attachments: DraftAttachment[],
): { text: string; attachments: DraftAttachment[] } {
  const masks = masksFor(chatId)
  const mask = (value: string): string => maskSecrets(value, findSecrets(value), masks)
  return {
    text: mask(text),
    attachments: attachments.map((p) => {
      if (!asText(p)) return p
      const before = decode(p)
      const after = mask(before)
      return after === before ? p : { ...p, input: { ...p.input, data: new TextEncoder().encode(after) } }
    }),
  }
}

/**
 * Stopping once before secrets are sent: the first ↩ shows what was found, and ↩ again
 * with nothing changed masks them. `signature` is what's about to be sent, so changing it shows
 * the bar again on the next ↩.
 */
export function useSecretsStop(): {
  /** Whether to stop: secrets are found and haven't been shown yet for this exact send. */
  stops(signature: string, found: SecretsIn[]): boolean
  /** Shows the bar only while what you'd send is what it's about. */
  shownFor(signature: string): SecretsIn[] | null
  dismiss(): void
} {
  const [shown, setShown] = useState<{ signature: string; found: SecretsIn[] } | null>(null)
  return {
    stops(signature, found) {
      if (found.length === 0 || shown?.signature === signature) return false
      setShown({ signature, found })
      return true
    },
    shownFor: (signature) => (shown?.signature === signature ? shown.found : null),
    dismiss: () => setShown(null),
  }
}

/** What's about to be sent, to tell whether it changed since the bar showed. */
export const sendSignature = (text: string, attachments: DraftAttachment[] = []): string =>
  `${text}\u0000${attachments.map((p) => p.key).join(',')}`

/** What useSecretsBeforeSave shows: what was found, and the choices. Null while there's nothing to say. */
export interface SaveStop {
  found: SecretsIn[]
  mask: () => void
  saveAnyway: () => void
  edit: () => void
}

/**
 * Checking text for secrets before it's saved somewhere that goes with every message of a chat
 * (7.16): a pin, a memory fact, a system prompt, a persona's. Like sending (7.1), it stops once:
 * `attempt` saves text with no secrets, and otherwise shows what it found, without saving. Saving
 * the same text again masks it, as Mask and save does; Save anyway saves it as it is, and Edit
 * selects the first secret in `field`. `where` names it in the bar ("the pin"). The masks are the
 * chat's when there is one (null for the new chat's), so pasting a reply back puts the secrets
 * back. With Check for secrets off, it saves without looking.
 */
export function useSecretsBeforeSave(
  where: string,
  options: { chatId?: string | null; field?: RefObject<HTMLTextAreaElement | HTMLInputElement | null> } = {},
): { attempt: (text: string, save: (text: string) => void) => void; stop: SaveStop | null } {
  const checks = useStore((s) => s.settings?.checkSecrets ?? true)
  const [shown, setShown] = useState<{ text: string; secrets: Secret[]; save: (text: string) => void } | null>(null)
  const ownMasks = useRef(new Masks())
  const masks = (): Masks => (options.chatId !== undefined ? masksFor(options.chatId) : ownMasks.current)
  const masked = (text: string, secrets: Secret[]): string => maskSecrets(text, secrets, masks())

  const attempt = (text: string, save: (text: string) => void): void => {
    const secrets = checks ? findSecrets(text) : []
    if (secrets.length === 0) {
      setShown(null)
      return save(text)
    }
    if (shown?.text !== text) return setShown({ text, secrets, save })
    setShown(null)
    save(masked(text, secrets))
  }
  const stop: SaveStop | null = shown && {
    found: [{ where, secrets: shown.secrets }],
    mask: () => {
      setShown(null)
      shown.save(masked(shown.text, shown.secrets))
    },
    saveAnyway: () => {
      setShown(null)
      shown.save(shown.text)
    },
    edit: () => {
      const field = options.field?.current
      const first = shown.secrets[0]
      setShown(null)
      if (!field || !first) return
      field.focus()
      field.setSelectionRange(first.start, first.end)
    },
  }
  return { attempt, stop }
}
