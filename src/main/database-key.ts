import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { isPlain, newDatabaseKey } from '@core/storage/encryption'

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
  if (existsSync(path)) {
    const stored = Buffer.from(readFileSync(path, 'utf8'), 'base64')
    let decrypted: Electron.DecryptStringAsyncReturnValue
    try {
      decrypted = await safeStorage.decryptStringAsync(stored)
    } catch {
      throw new Error(
        `pockagent can’t read the key to your chats from the Keychain. They’re still there, encrypted, in ${chats}.`,
      )
    }
    // Electron asks for this when the key it encrypts with has changed.
    if (decrypted.shouldReEncrypt) await save(path, decrypted.result)
    return decrypted.result
  }
  if (existsSync(chats) && !isPlain(chats)) {
    throw new Error(
      `The key to your chats (${path}) is missing, so they can’t be read. They’re still there, encrypted, in ${chats}.`,
    )
  }
  const key = newDatabaseKey()
  await save(path, key)
  return key
}

async function save(path: string, key: string): Promise<void> {
  writeFileSync(path, (await safeStorage.encryptStringAsync(key)).toString('base64'), { mode: 0o600 })
}
