import type { ProviderId } from '@shared/types'

/**
 * Where API keys live. The core only sees this interface; main/keys.ts implements it with
 * Electron's safeStorage (the macOS Keychain), and tests use a Map.
 */
export interface SecretStore {
  get(providerId: ProviderId): string | null
  set(providerId: ProviderId, key: string): void
  remove(providerId: ProviderId): void
  /** The last four characters, for "Key ending 4f2a". */
  hint(providerId: ProviderId): string | null
}
