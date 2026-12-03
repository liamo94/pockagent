import type { ProviderId } from '@shared/types'

/**
 * Where API keys live. The core only sees this interface; main/keys.ts implements it with
 * Electron's safeStorage (the macOS Keychain), and tests use a Map. Async because the Keychain
 * can take a while to answer, and the main process shouldn't freeze while it does.
 */
export interface SecretStore {
  get(providerId: ProviderId): Promise<string | null>
  set(providerId: ProviderId, key: string): Promise<void>
  remove(providerId: ProviderId): Promise<void>
  /** The last four characters, for "Key ending 4f2a". */
  hint(providerId: ProviderId): Promise<string | null>
}
