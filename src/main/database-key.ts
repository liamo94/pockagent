import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { mayBeEncrypted, newDatabaseKey } from '@core/storage/encryption'

/**
 * The key chats.sqlite is encrypted with (7.4): made once, and kept in `database.key`, itself
 * encrypted by safeStorage (the macOS Keychain) as API keys are. Without it the chats can't be
 * read, so this never makes a new key over an encrypted database: it throws a sentence to show
 * instead, and the chats stay as they are.
 */
export async function databaseKey(dataDir: string): Promise<string> {
  const path = join(dataDir, 'database.key')
  const chats = join(dataDir, 'chats.sqlite')
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('The Keychain isn’t available, so pockagent can’t unlock your chats.')
  }
  // Nothing is encrypted with the key yet (or ever was): a first launch, or one that stopped
  // before encrypting, maybe partway through saving the key. A new one is as good.
  const encrypted = mayBeEncrypted(chats)
  if (existsSync(path)) {
    const stored = Buffer.from(readFileSync(path, 'utf8'), 'base64')
    let decrypted: Electron.DecryptStringAsyncReturnValue | null = null
    try {
      decrypted = await safeStorage.decryptStringAsync(stored)
    } catch (error) {
      if (encrypted) {
        throw new Error(
          `pockagent can’t read the key to your chats from the Keychain. They’re still there, encrypted, in ${chats}.`,
          { cause: error },
        )
      }
    }
    if (decrypted) {
      // Electron asks for this when the key it encrypts with has changed.
      if (decrypted.shouldReEncrypt) await save(path, decrypted.result)
      return decrypted.result
    }
  } else if (encrypted) {
    throw new Error(
      `The key to your chats (${path}) is missing, so they can’t be read. They’re still there, encrypted, in ${chats}.`,
    )
  }
  const key = newDatabaseKey()
  await save(path, key)
  return key
}

/** Through a temporary file, so a crash can't leave half a key behind. */
async function save(path: string, key: string): Promise<void> {
  const temp = `${path}.tmp`
  writeFileSync(temp, (await safeStorage.encryptStringAsync(key)).toString('base64'), { mode: 0o600 })
  renameSync(temp, path)
}
