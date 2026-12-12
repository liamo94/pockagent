import type { SpendingLimit } from './spending'
import type { ModelRef, ProviderId, ProviderInfo } from './types'

/**
 * Several API keys for one provider (8.16a): a work and a personal Anthropic key, two OpenRouter
 * keys with their own budgets. And a second Claude Code login (8.16b), which works the same way.
 * Each extra key is a provider of its own, with an ID like `anthropic~work` or `claude-code~work`,
 * made from its kind's definition (core/ai/models/registry.ts). So everything
 * kept by provider (model lists, refused models, chosen models, usage, the prompt cache) is kept
 * per key without knowing about keys. The first key keeps the kind's own ID, `anthropic`, so
 * chats from before stay on it. Code that means "any Anthropic key" asks `providerKind`, never
 * the ID. See docs/concepts/models-and-providers.md.
 */

/** What you set for one key, saved in settings.json by its provider ID, the first key's too. */
export interface KeyAccount {
  /** "Work". An extra key always has one; the first key only once you name it. */
  name?: string
  /**
   * An extra key you removed. Its name is kept, so its chats and old usage still say whose it
   * was, and adding a key with the same name gets its ID back, and with it those chats.
   */
  removed?: boolean
  /** A limit for this key's spending alone, beside the overall one (shared/spending.ts). */
  limit?: SpendingLimit
  /**
   * A second login's config folder (8.16b), like `~/.claude-work`: kept after you remove it, so
   * adding it again finds the folder, still signed in.
   */
  folder?: string
}

export type KeyAccounts = Record<ProviderId, KeyAccount>

const SEPARATOR = '~'

/** The provider a key belongs to: `anthropic` for `anthropic~work`, and for `anthropic` itself. */
export const providerKind = (id: ProviderId): ProviderId => id.split(SEPARATOR)[0] ?? id

/** Whether this is an extra key, not a provider's first. */
export const isExtraKey = (id: ProviderId): boolean => id.includes(SEPARATOR)

/** The extra keys of a kind you have now, in the order you added them. */
export const extraKeys = (accounts: KeyAccounts, kind: ProviderId): ProviderId[] =>
  Object.keys(accounts).filter((id) => isExtraKey(id) && providerKind(id) === kind && !accounts[id]?.removed)

/** "Anthropic · Work", or just "Anthropic" for a first key you haven't named. */
export const keyLabel = (kindName: string, name?: string): string => (name ? `${kindName} · ${name}` : kindName)

export const MAX_KEY_NAME = 30

/**
 * What's wrong with `name` for a key of `kind`, or null. `except` is the key being renamed, which
 * may keep its own name. An extra key has to have a name; the first key may go without. `what` is
 * "key", or "login" for Claude Code (8.16b).
 */
export function keyNameProblem(
  name: string,
  kind: ProviderId,
  accounts: KeyAccounts,
  except?: ProviderId,
  what = 'key',
): string | null {
  const trimmed = name.trim()
  if (!trimmed) return `Give the ${what} a name, like Work.`
  if (trimmed.length > MAX_KEY_NAME) return `Keep the name to ${MAX_KEY_NAME} characters.`
  const clash = [kind, ...extraKeys(accounts, kind)].find(
    (id) => id !== except && accounts[id]?.name?.toLowerCase() === trimmed.toLowerCase(),
  )
  return clash ? `You have a ${what} called ${trimmed} already.` : null
}

/** A name as it goes in an ID or a folder: "Work stuff" is `work-stuff`. */
export const keySlug = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'key'

/**
 * The ID for a new key of `kind` named `name`: `anthropic~work`. A removed key with that name gives
 * its ID back, so its chats work again. Otherwise an ID used before, by a key since renamed or
 * removed, gets a number, so it never takes over another key's chats.
 */
export function newKeyId(kind: ProviderId, name: string, accounts: KeyAccounts): ProviderId {
  const trimmed = name.trim().toLowerCase()
  const back = Object.keys(accounts).find(
    (id) =>
      isExtraKey(id) &&
      providerKind(id) === kind &&
      accounts[id]?.removed &&
      accounts[id]?.name?.toLowerCase() === trimmed,
  )
  if (back) return back
  const slug = keySlug(name)
  let id = `${kind}${SEPARATOR}${slug}`
  for (let n = 2; accounts[id]; n++) id = `${kind}${SEPARATOR}${slug}-${n}`
  return id
}

/**
 * A provider's name for showing, from the list main sends: "Anthropic · Work". A key you've
 * removed isn't in that list, so it's made from its kind's name and the name it had, with
 * "(removed)" after it.
 */
export function providerLabel(id: ProviderId, providers: ProviderInfo[], accounts: KeyAccounts): string {
  const found = providers.find((p) => p.id === id)
  if (found) return found.name
  const kind = providers.find((p) => p.id === providerKind(id))
  const kindName = kind && kind.auth !== 'local' ? kind.kindName : (kind?.name ?? providerKind(id))
  if (!isExtraKey(id)) return kindName
  return `${keyLabel(kindName, accounts[id]?.name ?? id.split(SEPARATOR)[1])} (removed)`
}

/** Whether two models are on different keys of the same provider: Anthropic and Anthropic · Work. */
export const otherKey = (a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean =>
  !!a && !!b && a.providerId !== b.providerId && providerKind(a.providerId) === providerKind(b.providerId)

/** A key's settings without one of them: its name, limit or removed mark. */
export function withoutField(account: KeyAccount | undefined, field: keyof KeyAccount): KeyAccount {
  const kept = { ...account }
  delete kept[field]
  return kept
}
