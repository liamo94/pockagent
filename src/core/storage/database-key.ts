import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { writeSynced } from '../lib/json-file'
import { join } from 'node:path'
import { encryptInPlace, isNotADatabase, mayBeEncrypted, newDatabaseKey, openError } from './encryption'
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
        wrong: 'The key in database.key doesn’t open your chats, or chats.sqlite is damaged.',
      }[reason],
      options,
    )
  }
}

const keyPath = (dataDir: string): string => join(dataDir, 'database.key')
/** A new key (7.20) waits here while the chats are rekeyed with it, then replaces database.key. */
const newKeyPath = (dataDir: string): string => join(dataDir, 'database.key.new')
const chatsPath = (dataDir: string): string => join(dataDir, 'chats.sqlite')

/**
 * The key to the chats in `dataDir`, with a plain database from before 7.4 encrypted by it. Makes
 * one when nothing is encrypted yet. Throws ChatsLocked when the chats are encrypted and the key
 * can't be read, is gone, or doesn't open them.
 */
export async function unlockChats(dataDir: string, keychain: Keychain): Promise<string> {
  const chats = chatsPath(dataDir)
  await finishNewKey(dataDir, keychain)
  const key = await readKey(dataDir, keychain)
  encryptInPlace(chats, key)
  const error = existsSync(chats) ? openError(chats, key) : null
  if (error && isNotADatabase(error)) throw new ChatsLocked('wrong', chats, { cause: error })
  // Locked by another program, or unreadable: the key may be fine, so it doesn't ask for the code
  // or offer to move the chats aside. Trying again once that's settled opens them.
  if (error) throw cantOpenNow(error)
  return key
}

/** The chats couldn't be reached, which says nothing about the key: another program has them, say. */
const cantOpenNow = (error: Error): Error =>
  new Error(
    `Your chats can’t be opened right now (${error.message}). Quit anything else using chats.sqlite, then try again.`,
    { cause: error },
  )

const isKey = (text: string): boolean => /^[0-9a-f]{64}$/.test(text)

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
    // What the Keychain gave back isn't a key: decrypted with the wrong secret, as unreadable.
    if (decrypted && !isKey(decrypted.result)) {
      if (encrypted) throw new ChatsLocked('unreadable', chats)
      decrypted = null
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

/**
 * Through a temporary file, so a crash can't leave half a key behind. `path` is another file for a
 * key that waits: a new one (7.20), or a backup's from its recovery code (11.7).
 */
export async function saveKey(
  dataDir: string,
  key: string,
  keychain: Keychain,
  path = keyPath(dataDir),
): Promise<void> {
  writeSynced(path, (await keychain.encrypt(key)).toString('base64'), 0o600)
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
  const error = existsSync(chats) ? openError(chats, key) : null
  if (error && !isNotADatabase(error)) throw cantOpenNow(error)
  if (error) throw new Error('That recovery code doesn’t open these chats. Is it from another copy of pockagent?')
  await saveKey(dataDir, key, keychain)
  rmSync(newKeyPath(dataDir), { force: true })
}

/**
 * Encrypts the chats with a new key (7.20), so the old recovery code stops opening them. `rekey`
 * rewrites the open database with it (SqliteChatStore.rekey). The key is saved before that, as
 * database.key.new, and only replaces database.key once the chats are on it: a crash in between
 * leaves both, and the next launch keeps the one that opens them (finishNewKey). Returns the key.
 */
export async function replaceKey(dataDir: string, keychain: Keychain, rekey: (key: string) => void): Promise<string> {
  const key = newDatabaseKey()
  const pending = newKeyPath(dataDir)
  await saveKey(dataDir, key, keychain, pending)
  let failed: unknown = null
  try {
    rekey(key)
  } catch (error) {
    failed = error
  }
  // Even if it threw, it may have got as far as committing: the file says which key it's on.
  const error = openError(chatsPath(dataDir), key)
  if (error && isNotADatabase(error)) {
    rmSync(pending, { force: true })
    throw failed ?? new Error('Your chats didn’t open with their new key, so they keep the old one.')
  }
  // Can't tell which key they're on: both keys stay, and the next launch keeps the one that opens
  // them (finishNewKey). Deleting the new one could lose the only key to them (pre-release review).
  if (error) throw failed ?? cantOpenNow(error)
  renameSync(pending, keyPath(dataDir))
  return key
}

/**
 * After a new key was cut off partway: database.key.new replaces database.key if the chats are on
 * it already (the rekey got as far as committing), and goes if they aren't. One the Keychain can't
 * read stays, since it may be the only key to them, for the recovery code to settle, and so do
 * both when the chats can't be reached to tell.
 */
async function finishNewKey(dataDir: string, keychain: Keychain): Promise<void> {
  const pending = newKeyPath(dataDir)
  if (!existsSync(pending)) return
  let key: string
  try {
    key = (await keychain.decrypt(Buffer.from(readFileSync(pending, 'utf8'), 'base64'))).result
  } catch {
    return
  }
  const chats = chatsPath(dataDir)
  if (!existsSync(chats)) return rmSync(pending, { force: true })
  const error = openError(chats, key)
  if (!error) renameSync(pending, keyPath(dataDir))
  // Only when the file says it isn't on this key. One locked by another program says nothing, and
  // the new key may be the only one to it, with a code you never saw (pre-release review).
  else if (isNotADatabase(error)) rmSync(pending, { force: true })
  else throw cantOpenNow(error)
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
  for (const file of ['database.key', 'database.key.new']) {
    const from = join(dataDir, file)
    if (existsSync(from)) renameSync(from, join(dataDir, file.replace('database', name.replace('chats', 'database'))))
  }
  return `${name}.sqlite`
}
