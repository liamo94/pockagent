import { safeStorage } from 'electron'
import type { Keychain } from '@core/storage/database-key'

/**
 * Encrypts `database.key` with safeStorage (the macOS Keychain), as API keys are. What it guards
 * and when it gives up is core/storage/database-key.ts.
 */
export async function keychain(): Promise<Keychain> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('The Keychain isn’t available, so pockagent can’t unlock your chats.')
  }
  return {
    encrypt: (text) => safeStorage.encryptStringAsync(text),
    decrypt: (data) => safeStorage.decryptStringAsync(data),
  }
}
