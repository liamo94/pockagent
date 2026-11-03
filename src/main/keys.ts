import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { KeyProviderId } from '@shared/types'
import { readJson, writeJson } from './json-file'

/**
 * API keys, encrypted with Electron's safeStorage (the macOS Keychain). Only the main
 * process reads them; the UI only ever sees the last four characters.
 */
export class KeyVault {
  private path = join(app.getPath('userData'), 'keys.json')
  private encrypted: Partial<Record<KeyProviderId, string>> = readJson(this.path, {})

  get(providerId: KeyProviderId): string | null {
    const stored = this.encrypted[providerId]
    if (!stored) return null
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      // Encrypted under a different Keychain entry (e.g. a renamed app); ask for it again.
      return null
    }
  }

  set(providerId: KeyProviderId, key: string): void {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure storage isn’t available, so the key can’t be saved safely.')
    }
    this.encrypted[providerId] = safeStorage.encryptString(key).toString('base64')
    writeJson(this.path, this.encrypted)
  }

  remove(providerId: KeyProviderId): void {
    delete this.encrypted[providerId]
    writeJson(this.path, this.encrypted)
  }

  hint(providerId: KeyProviderId): string | null {
    const key = this.get(providerId)
    return key ? key.slice(-4) : null
  }
}
