import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ChatsLocked, recoverKey, replaceKey, setAside, unlockChats, type Keychain } from './database-key'
import Database from 'better-sqlite3-multiple-ciphers'
import { applyKey, isPlain, lockWait, opensWith } from './encryption'
import { recoveryCode } from './recovery-code'
import { SqliteChatStore } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

// Opening a locked file waits 5 s for the lock before it gives up, so each test of one waited 5 s.
// A tenth of a second fails the same way: every connection here is in this thread, so the lock
// never lets go while it waits.
beforeAll(() => {
  lockWait.ms = 100
})
afterAll(() => {
  lockWait.ms = 5000
})

/**
 * A stand-in for the Keychain: "encrypts" with a secret only this Mac has. Another Mac (or a
 * Keychain that lost the entry) has a different one, so it can't read the file.
 */
function keychain(mac = 'this mac'): Keychain & { saves: number } {
  const v = {
    saves: 0,
    encrypt: async (text: string) => {
      v.saves++
      return Buffer.from(`${mac}:${text}`)
    },
    decrypt: async (data: Buffer) => {
      const [owner, text] = data.toString().split(':')
      if (owner !== mac) throw new Error('Keychain can’t decrypt this')
      return { result: text!, shouldReEncrypt: false }
    },
  }
  return v
}

describe('database key', () => {
  let dir: string
  let chats: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pockagent-key-'))
    chats = join(dir, 'chats.sqlite')
  })

  /** A data folder with one chat, opened and closed as a launch would. */
  async function withChat(v = keychain()): Promise<string> {
    const key = await unlockChats(dir, v)
    const store = new SqliteChatStore(chats, Date.now, { key })
    await store.updateChat((await store.createChat(model)).id, { title: 'Kept' })
    store.close()
    return key
  }

  /** Another program holding the chats locked, as DB Browser writing to them would. Returns how to let go. */
  function lock(key: string): () => void {
    const other = new Database(chats)
    applyKey(other, key)
    other.pragma('journal_mode = DELETE')
    other.prepare('BEGIN EXCLUSIVE').run()
    return () => {
      other.prepare('ROLLBACK').run()
      other.close()
    }
  }

  const titles = async (key: string): Promise<string[]> => {
    const store = new SqliteChatStore(chats, Date.now, { key })
    const list = (await store.listChats()).map((c) => c.title)
    store.close()
    return list
  }

  it('makes a key on first launch and reads the same one after', async () => {
    const v = keychain()
    const key = await withChat(v)
    expect(isPlain(chats)).toBe(false)
    expect(await unlockChats(dir, v)).toBe(key)
    expect(v.saves).toBe(1)
  })

  it('encrypts a plain database from before 7.4 with a new key', async () => {
    const plain = new SqliteChatStore(chats)
    await plain.updateChat((await plain.createChat(model)).id, { title: 'Old' })
    plain.close()
    const key = await unlockChats(dir, keychain())
    expect(await titles(key)).toEqual(['Old'])
  })

  it('says why when another Mac’s Keychain can’t read the key, and keeps the chats', async () => {
    await withChat()
    const before = readFileSync(chats)
    const error = await unlockChats(dir, keychain('new mac')).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ChatsLocked)
    expect((error as ChatsLocked).reason).toBe('unreadable')
    expect(readFileSync(chats).equals(before)).toBe(true)
  })

  it('says when the key is missing', async () => {
    await withChat()
    rmSync(join(dir, 'database.key'))
    await expect(unlockChats(dir, keychain())).rejects.toMatchObject({ reason: 'missing' })
  })

  it('says when the key doesn’t open the chats', async () => {
    await withChat()
    // database.key from a fresh start beside these chats: it reads fine but opens nothing.
    const other = mkdtempSync(join(tmpdir(), 'pockagent-key-'))
    await unlockChats(other, keychain())
    writeFileSync(join(dir, 'database.key'), readFileSync(join(other, 'database.key')))
    await expect(unlockChats(dir, keychain())).rejects.toMatchObject({ reason: 'wrong' })
  })

  it('reads a damaged file as one the key doesn’t open, for the code or a fresh start', async () => {
    const key = await withChat()
    truncateSync(chats, 3000)
    await expect(unlockChats(dir, keychain())).rejects.toMatchObject({ reason: 'wrong' })
    expect(opensWith(chats, key)).toBe(false)
  })

  // SQLite waits 5 seconds for the lock first.
  it('doesn’t ask for the code when another program has the chats locked', { timeout: 15_000 }, async () => {
    const key = await withChat()
    const release = lock(key)
    try {
      const error = await unlockChats(dir, keychain()).catch((e: unknown) => e)
      expect(error).not.toBeInstanceOf(ChatsLocked)
      expect((error as Error).message).toMatch(/can’t be opened right now \(database is locked\)/)
    } finally {
      release()
    }
    // Once it's let go, they open as before.
    expect(await unlockChats(dir, keychain())).toBe(key)
  })

  it('reads a key the Keychain decrypts to something else as unreadable, for the code', async () => {
    await withChat()
    writeFileSync(join(dir, 'database.key'), Buffer.from('this mac:not a key').toString('base64'))
    await expect(unlockChats(dir, keychain())).rejects.toMatchObject({ reason: 'unreadable' })
  })

  it('says the chats are locked, not that the code is wrong, when recovering', { timeout: 15_000 }, async () => {
    const key = await withChat()
    const release = lock(key)
    try {
      await expect(recoverKey(dir, recoveryCode(key), keychain('new mac'))).rejects.toThrow(/can’t be opened right now/)
    } finally {
      release()
    }
  })

  it('replaces an unreadable key when nothing is encrypted with it', async () => {
    writeFileSync(join(dir, 'database.key'), Buffer.from('other mac:x').toString('base64'))
    const key = await unlockChats(dir, keychain())
    expect(key).toMatch(/^[0-9a-f]{64}$/)
  })

  describe('recovering with the code', () => {
    it('opens the chats on a new Mac and saves the key for its Keychain', async () => {
      const key = await withChat()
      const newMac = keychain('new mac')
      await expect(unlockChats(dir, newMac)).rejects.toBeInstanceOf(ChatsLocked)
      await recoverKey(dir, recoveryCode(key), newMac)
      expect(await unlockChats(dir, newMac)).toBe(key)
      expect(await titles(key)).toEqual(['Kept'])
    })

    it('works with the key missing', async () => {
      const key = await withChat()
      rmSync(join(dir, 'database.key'))
      await recoverKey(dir, recoveryCode(key), keychain())
      expect(await unlockChats(dir, keychain())).toBe(key)
    })

    it('saves nothing for a code that doesn’t open them', async () => {
      await withChat()
      const before = readFileSync(join(dir, 'database.key'))
      const other = recoveryCode('ab'.repeat(32))
      await expect(recoverKey(dir, other, keychain('new mac'))).rejects.toThrow('doesn’t open these chats')
      expect(readFileSync(join(dir, 'database.key')).equals(before)).toBe(true)
    })

    it('passes on a typo before trying anything', async () => {
      const key = await withChat()
      const code = recoveryCode(key)
      const typo = code.slice(0, -1) + (code.at(-1) === 'A' ? 'B' : 'A')
      await expect(recoverKey(dir, typo, keychain('new mac'))).rejects.toThrow('typo')
    })
  })

  describe('a new key', () => {
    /** Rekeys the open database, as the app does from the Recovery code dialog (7.20). */
    async function replace(v = keychain()): Promise<string> {
      const key = await unlockChats(dir, v)
      const store = new SqliteChatStore(chats, Date.now, { key })
      try {
        return await replaceKey(dir, v, (k) => store.rekey(k))
      } finally {
        store.close()
      }
    }

    it('rekeys the chats, so the old code stops opening them', async () => {
      const old = await withChat()
      const key = await replace()
      expect(key).not.toBe(old)
      expect(opensWith(chats, old)).toBe(false)
      expect(await unlockChats(dir, keychain())).toBe(key)
      expect(await titles(key)).toEqual(['Kept'])
      expect(existsSync(join(dir, 'database.key.new'))).toBe(false)
      await expect(recoverKey(dir, recoveryCode(old), keychain('new mac'))).rejects.toThrow('doesn’t open')
    })

    it('leaves a backup from before on the old key', async () => {
      const old = await withChat()
      const backup = join(dir, 'backup.sqlite')
      writeFileSync(backup, readFileSync(chats))
      await replace()
      expect(opensWith(backup, old)).toBe(true)
    })

    it('keeps the old key when the rekey fails', async () => {
      const old = await withChat()
      const before = readFileSync(join(dir, 'database.key'))
      await expect(
        replaceKey(dir, keychain(), () => {
          throw new Error('disk full')
        }),
      ).rejects.toThrow('disk full')
      expect(readFileSync(join(dir, 'database.key')).equals(before)).toBe(true)
      expect(existsSync(join(dir, 'database.key.new'))).toBe(false)
      expect(await unlockChats(dir, keychain())).toBe(old)
    })

    it('keeps the new key when the rekey committed and then threw', async () => {
      const old = await withChat()
      const store = new SqliteChatStore(chats, Date.now, { key: old })
      const key = await replaceKey(dir, keychain(), (k) => {
        store.rekey(k)
        throw new Error('checkpoint failed')
      })
      store.close()
      expect(await unlockChats(dir, keychain())).toBe(key)
    })

    it('finishes at launch after a crash between rekeying and saving the key', async () => {
      const old = await withChat()
      const oldFile = readFileSync(join(dir, 'database.key'))
      const key = await replace()
      // The chats are on the new key, which never got past database.key.new.
      renameSync(join(dir, 'database.key'), join(dir, 'database.key.new'))
      writeFileSync(join(dir, 'database.key'), oldFile)
      expect(await unlockChats(dir, keychain())).toBe(key)
      expect(existsSync(join(dir, 'database.key.new'))).toBe(false)
      expect(opensWith(chats, old)).toBe(false)
    })

    // SQLite waits 5 seconds for the lock first.
    it('keeps both keys when another program has the chats locked at that launch', { timeout: 20_000 }, async () => {
      await withChat()
      const oldFile = readFileSync(join(dir, 'database.key'))
      const key = await replace()
      renameSync(join(dir, 'database.key'), join(dir, 'database.key.new'))
      writeFileSync(join(dir, 'database.key'), oldFile)
      const release = lock(key)
      try {
        const error = await unlockChats(dir, keychain()).catch((e: unknown) => e)
        expect(error).not.toBeInstanceOf(ChatsLocked)
        expect((error as Error).message).toMatch(/can’t be opened right now/)
        // The only key to these chats, with a code nobody saw: it must not go.
        expect(existsSync(join(dir, 'database.key.new'))).toBe(true)
      } finally {
        release()
      }
      expect(await unlockChats(dir, keychain())).toBe(key)
    })

    it('drops a new key the chats never got, after a crash before the rekey committed', async () => {
      const old = await withChat()
      const other = mkdtempSync(join(tmpdir(), 'pockagent-key-'))
      await unlockChats(other, keychain())
      writeFileSync(join(dir, 'database.key.new'), readFileSync(join(other, 'database.key')))
      expect(await unlockChats(dir, keychain())).toBe(old)
      expect(existsSync(join(dir, 'database.key.new'))).toBe(false)
    })

    it('leaves a new key the Keychain can’t read, and moves it aside with the chats', async () => {
      await withChat()
      writeFileSync(join(dir, 'database.key.new'), Buffer.from('other mac:x').toString('base64'))
      await unlockChats(dir, keychain())
      expect(existsSync(join(dir, 'database.key.new'))).toBe(true)
      setAside(dir, new Date('2026-12-09T10:00:00Z'))
      expect(
        readdirSync(dir)
          .filter((f) => f.startsWith('database'))
          .sort(),
      ).toEqual(['database-locked-2026-12-09.key', 'database-locked-2026-12-09.key.new'])
    })
  })

  describe('starting fresh', () => {
    it('moves the chats and their key aside, and the next launch starts empty', async () => {
      const key = await withChat()
      const name = setAside(dir, new Date('2026-12-09T10:00:00Z'))
      expect(name).toBe('chats-locked-2026-12-09.sqlite')
      expect(readdirSync(dir).sort()).toEqual(['chats-locked-2026-12-09.sqlite', 'database-locked-2026-12-09.key'])
      const fresh = await unlockChats(dir, keychain('new mac'))
      expect(fresh).not.toBe(key)
      expect(await titles(fresh)).toEqual([])
    })

    it('numbers a second one the same day', async () => {
      await withChat()
      setAside(dir, new Date('2026-12-09T10:00:00Z'))
      await withChat()
      expect(setAside(dir, new Date('2026-12-09T11:00:00Z'))).toBe('chats-locked-2026-12-09-2.sqlite')
    })

    it('keeps the write-ahead log with its file, so nothing in it is lost', async () => {
      const key = await unlockChats(dir, keychain())
      // Left open, as after a crash: the chat is only in the log.
      const store = new SqliteChatStore(chats, Date.now, { key })
      await store.updateChat((await store.createChat(model)).id, { title: 'In the log' })
      expect(existsSync(`${chats}-wal`)).toBe(true)
      const name = setAside(dir, new Date('2026-12-09T10:00:00Z'))
      expect(existsSync(join(dir, `${name}-wal`))).toBe(true)
      store.close()
    })

    it('can be put back and opened with the code', async () => {
      const key = await withChat()
      const name = setAside(dir)
      await withChat(keychain('new mac'))
      // You put the old file back as chats.sqlite: the new key doesn't open it, the code does.
      rmSync(chats)
      writeFileSync(chats, readFileSync(join(dir, name)))
      await expect(unlockChats(dir, keychain('new mac'))).rejects.toMatchObject({ reason: 'wrong' })
      await recoverKey(dir, recoveryCode(key), keychain('new mac'))
      expect(await titles(await unlockChats(dir, keychain('new mac')))).toEqual(['Kept'])
    })
  })
})
