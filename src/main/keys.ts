import { safeStorage } from 'electron'
import type { SecretStore } from '@core/ai/models/secret-store'
import { readJson, writeJson } from '@core/lib/json-file'
import type { ProviderId } from '@shared/types'

/**
 * API keys, encrypted with Electron's safeStorage (the macOS Keychain). Only the main
 * process reads them; the UI only ever sees the last four characters.
 */
export class KeyVault implements SecretStore {
  private encrypted: Partial<Record<ProviderId, string>>

  constructor(private path: string) {
    this.encrypted = readJson(path, {})
  }

  get(providerId: ProviderId): string | null {
    const stored = this.encrypted[providerId]
    if (!stored) return null
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      // Encrypted under a different Keychain entry (e.g. a renamed app); ask for it again.
      return null
    }
  }

  set(providerId: ProviderId, key: string): void {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure storage isn’t available, so the key can’t be saved safely.')
    }
    this.encrypted[providerId] = safeStorage.encryptString(key).toString('base64')
    writeJson(this.path, this.encrypted)
  }

  remove(providerId: ProviderId): void {
    delete this.encrypted[providerId]
    writeJson(this.path, this.encrypted)
  }

  hint(providerId: ProviderId): string | null {
    const key = this.get(providerId)
    return key ? key.slice(-4) : null
  }
}
