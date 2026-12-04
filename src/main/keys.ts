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
  /**
   * Each key's last four characters, once decrypted. Provider lists ask for them on every reply,
   * and they shouldn't go to the Keychain each time.
   */
  private hints = new Map<ProviderId, string | null>()

  constructor(private path: string) {
    this.encrypted = readJson(path, {})
  }

  async get(providerId: ProviderId): Promise<string | null> {
    const stored = this.encrypted[providerId]
    if (!stored) return null
    let decrypted: Electron.DecryptStringAsyncReturnValue
    try {
      decrypted = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'))
    } catch {
      // Encrypted under a different Keychain entry (e.g. a renamed app); ask for it again.
      return null
    }
    // Electron asks for this when the key it encrypts with has changed.
    if (decrypted.shouldReEncrypt) await this.set(providerId, decrypted.result)
    return decrypted.result
  }

  async set(providerId: ProviderId, key: string): Promise<void> {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error('Secure storage isn’t available, so the key can’t be saved safely.')
    }
    this.encrypted[providerId] = (await safeStorage.encryptStringAsync(key)).toString('base64')
    writeJson(this.path, this.encrypted)
    this.hints.set(providerId, key.slice(-4))
  }

  async remove(providerId: ProviderId): Promise<void> {
    delete this.encrypted[providerId]
    writeJson(this.path, this.encrypted)
    this.hints.set(providerId, null)
  }

  async hint(providerId: ProviderId): Promise<string | null> {
    if (!this.hints.has(providerId)) {
      const stored = this.encrypted[providerId]
      const key = await this.get(providerId)
      // Unless the key was replaced or removed while it was being decrypted.
      if (this.encrypted[providerId] === stored) this.hints.set(providerId, key ? key.slice(-4) : null)
      else return this.hint(providerId)
    }
    return this.hints.get(providerId) ?? null
  }
}
