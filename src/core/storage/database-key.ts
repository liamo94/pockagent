import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encryptInPlace, mayBeEncrypted, newDatabaseKey, opensWith } from './encryption'
import { keyFromRecoveryCode } from './recovery-code'

/**
 * The key chats.sqlite is encrypted with (7.4): made once, and kept in `database.key`, itself
 * encrypted by the Keychain as API keys are. Without it the chats can't be read, so this never
 * makes a new key over an encrypted database. It says why it can't unlock them instead
 * (ChatsLocked), and the app asks for the recovery code (7.17).
 */

/** What encrypts `database.key`: the Keychain, through Electron's safeStorage (main/database-key.ts). */
export interface Keychain {
  encrypt(text: string): Promise<Buffer>
  /** `shouldReEncrypt`: the key it encrypts with has changed, so save again. */
  decrypt(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

export type LockedReason = 'unreadable' | 'missing' | 'wrong'

/** The chats are encrypted and the key to them can't be had. The recovery code still opens them. */
export class ChatsLocked extends Error {
  constructor(
    readonly reason: LockedReason,
    readonly chatsPath: string,
    options?: ErrorOptions,
  ) {
    super(
      {
        unreadable: 'This Mac’s Keychain can’t read the key to your chats.',
        missing: 'The key to your chats (database.key) is missing.',
        wrong: 'The key in database.key doesn’t open your chats.',
      }[reason],
      options,
    )
  }
}

const keyPath = (dataDir: string): string => join(dataDir, 'database.key')
const chatsPath = (dataDir: string): string => join(dataDir, 'chats.sqlite')

/**
 * The key to the chats in `dataDir`, with a plain database from before 7.4 encrypted by it. Makes
 * one when nothing is encrypted yet. Throws ChatsLocked when the chats are encrypted and the key
 * can't be read, is gone, or doesn't open them.
 */
export async function unlockChats(dataDir: string, keychain: Keychain): Promise<string> {
  const chats = chatsPath(dataDir)
  const key = await readKey(dataDir, keychain)
  encryptInPlace(chats, key)
  if (existsSync(chats) && !opensWith(chats, key)) throw new ChatsLocked('wrong', chats)
  return key
}

async function readKey(dataDir: string, keychain: Keychain): Promise<string> {
  const path = keyPath(dataDir)
  const chats = chatsPath(dataDir)
  // Nothing is encrypted with the key yet (or ever was): a first launch, or one that stopped
  // before encrypting, maybe partway through saving the key. A new one is as good.
  const encrypted = mayBeEncrypted(chats)
  if (existsSync(path)) {
    let decrypted: { result: string; shouldReEncrypt: boolean } | null = null
    try {
      decrypted = await keychain.decrypt(Buffer.from(readFileSync(path, 'utf8'), 'base64'))
    } catch (error) {
      if (encrypted) throw new ChatsLocked('unreadable', chats, { cause: error })
    }
    if (decrypted) {
      if (decrypted.shouldReEncrypt) await saveKey(dataDir, decrypted.result, keychain)
      return decrypted.result
    }
  } else if (encrypted) {
    throw new ChatsLocked('missing', chats)
  }
  const key = newDatabaseKey()
  await saveKey(dataDir, key, keychain)
  return key
}

/** Through a temporary file, so a crash can't leave half a key behind. */
async function saveKey(dataDir: string, key: string, keychain: Keychain): Promise<void> {
  const path = keyPath(dataDir)
  const temp = `${path}.tmp`
  writeFileSync(temp, (await keychain.encrypt(key)).toString('base64'), { mode: 0o600 })
  renameSync(temp, path)
}

/**
 * Unlocks the chats with your recovery code, and saves its key for this Mac's Keychain, so the next
 * launch opens them as usual. Nothing is saved unless the code opens them. Throws a sentence to
 * show you.
 */
export async function recoverKey(dataDir: string, code: string, keychain: Keychain): Promise<void> {
  const key = keyFromRecoveryCode(code)
  const chats = chatsPath(dataDir)
  // Finishes an encryption that was cut off, as a launch would: from the plain copy, whole.
  encryptInPlace(chats, key)
  if (existsSync(chats) && !opensWith(chats, key)) {
    throw new Error('That recovery code doesn’t open these chats. Is it from another copy of pockagent?')
  }
  await saveKey(dataDir, key, keychain)
}

/** What a locked database and its key are moved to by setAside. */
const ASIDE = [
  'chats.sqlite',
  'chats.sqlite-wal',
  'chats.sqlite-shm',
  'chats.sqlite-journal',
  'chats.sqlite.encrypting',
]

/**
 * Starts over without the chats you can't unlock: moves them aside, with their key, as
 * `chats-locked-<date>.sqlite` (and `database-locked-<date>.key`), so the next launch starts with
 * an empty database and a new key. Your recovery code still opens the old file: put it back as
 * chats.sqlite and enter the code. Returns the name it was given.
 */
export function setAside(dataDir: string, now = new Date()): string {
  const date = now.toISOString().slice(0, 10)
  let name = `chats-locked-${date}`
  for (let n = 2; ASIDE.some((f) => existsSync(join(dataDir, f.replace('chats', name)))); n++) {
    name = `chats-locked-${date}-${n}`
  }
  for (const file of ASIDE) {
    const from = join(dataDir, file)
    if (existsSync(from)) renameSync(from, join(dataDir, file.replace('chats', name)))
  }
  const key = keyPath(dataDir)
  if (existsSync(key)) renameSync(key, join(dataDir, `${name.replace('chats', 'database')}.key`))
  return `${name}.sqlite`
}
