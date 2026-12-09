import { createDecipheriv } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3-multiple-ciphers'
import { beforeEach, describe, expect, it } from 'vitest'
import { messageText, textParts } from '@shared/message-parts'
import { encryptInPlace, isPlain, mayBeEncrypted, newDatabaseKey } from './encryption'
import { SqliteChatStore } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

/** The file and its write-ahead log, as anyone reading the folder would see them. */
const onDisk = (path: string): string =>
  [path, `${path}-wal`].map((p) => (existsSync(p) ? readFileSync(p, 'latin1') : '')).join('')

/**
 * The file as someone with the key reads it, free pages and all: each SQLCipher 4 page decrypted
 * with AES-256-CBC, its IV in the 80 bytes reserved at its end (page 1 starts after a 16-byte salt).
 */
function decrypted(path: string, key: string): string {
  const file = readFileSync(path)
  const [size, reserved] = [4096, 80]
  const pages: Buffer[] = []
  for (let at = 0; at < file.length; at += size) {
    const page = file.subarray(at, at + size)
    const iv = page.subarray(size - reserved, size - reserved + 16)
    const decipher = createDecipheriv('aes-256-cbc', Buffer.from(key, 'hex'), iv).setAutoPadding(false)
    pages.push(decipher.update(page.subarray(at === 0 ? 16 : 0, size - reserved)), decipher.final())
  }
  return Buffer.concat(pages).toString('latin1')
}

describe('encryption', () => {
  let path: string
  let key: string

  beforeEach(() => {
    path = join(mkdtempSync(join(tmpdir(), 'pockagent-enc-')), 'chats.sqlite')
    key = newDatabaseKey()
  })

  it('rekeys every page, free ones too, so the old key reads nothing (7.20)', async () => {
    let now = Date.now()
    const store = new SqliteChatStore(path, () => now, { key })
    const chat = await store.createChat(model)
    for (let i = 0; i < 50; i++) {
      await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts(`zebracorn ${'plans '.repeat(200)}`) })
    }
    // A chat erased for good leaves free pages behind.
    const gone = await store.createChat(model)
    for (let i = 0; i < 20; i++) {
      await store.addMessage({ chatId: gone.id, role: 'user', parts: textParts('x'.repeat(2000)) })
    }
    await store.deleteChat(gone.id)
    now += 31 * 24 * 60 * 60 * 1000
    await store.purgeDeleted()
    expect(decrypted(path, key)).toContain('zebracorn')

    const next = newDatabaseKey()
    store.rekey(next)
    expect((await store.listChats()).map((c) => c.id)).toEqual([chat.id])
    // What the dialog says a new code rewrites: the whole file, with the log emptied into it.
    expect(store.size()).toBe(statSync(path).size)
    store.close()
    expect(existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : 0).toBe(0)
    expect(decrypted(path, next)).toContain('zebracorn')
    expect(decrypted(path, key)).not.toContain('zebracorn')
    expect(decrypted(path, key)).not.toContain('SQLite format 3')
  })

  it('keeps a new database encrypted, readable only with its key', async () => {
    const store = new SqliteChatStore(path, Date.now, { key })
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('zebracorn plans') })
    expect(await store.search('zebracorn')).toHaveLength(1)
    store.close()

    expect(isPlain(path)).toBe(false)
    expect(onDisk(path)).not.toContain('zebracorn')
    expect(() => new SqliteChatStore(path)).toThrow('file is not a database')
    expect(() => new SqliteChatStore(path, Date.now, { key: newDatabaseKey() })).toThrow('file is not a database')
    const again = new SqliteChatStore(path, Date.now, { key })
    expect((await again.listChats()).map((c) => c.id)).toEqual([chat.id])
    again.close()
  })

  it('erases a purged chat for good, as the key would read the file too', async () => {
    let now = 1000
    const store = new SqliteChatStore(path, () => now, { key })
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('zebracorn plans') })
    store.close()
    expect(decrypted(path, key)).toContain('zebracorn')

    const again = new SqliteChatStore(path, () => now, { key })
    now += 31 * 24 * 60 * 60 * 1000
    await again.purgeDeleted(30 * 24 * 60 * 60 * 1000)
    // secure_delete zeroed its pages, the search index was merged, and the log copied over the file.
    expect(decrypted(path, key)).toContain('CREATE TABLE')
    expect(decrypted(path, key)).not.toContain('zebracorn')
    expect(statSync(`${path}-wal`).size).toBe(0)
    again.close()
  })

  it('encrypts a plain database in place, once, keeping every chat', async () => {
    const plain = new SqliteChatStore(path)
    const chat = await plain.createChat(model)
    await plain.addMessage({
      chatId: chat.id,
      role: 'user',
      parts: textParts('zebracorn plans'),
      attachments: [
        { kind: 'text', name: 'a.txt', mediaType: 'text/plain', data: new TextEncoder().encode('hippogriff') },
      ],
    })
    plain.close()
    expect(isPlain(path)).toBe(true)
    expect(onDisk(path)).toContain('zebracorn')

    expect(encryptInPlace(path, key)).toBe(true)
    expect(onDisk(path)).not.toMatch(/zebracorn|hippogriff/)
    expect(existsSync(`${path}.encrypting`)).toBe(false)
    expect(encryptInPlace(path, key)).toBe(false)

    const store = new SqliteChatStore(path, Date.now, { key })
    const [message] = await store.listMessages(chat.id)
    expect(messageText(message!)).toBe('zebracorn plans')
    const data = await store.getAttachmentData(message!.attachments[0]!.id)
    expect(new TextDecoder().decode(data!.data)).toBe('hippogriff')
    expect(await store.search('zebracorn')).toHaveLength(1)
    store.close()
  })

  describe('after a run that was cut off', () => {
    /** A plain database with one chat, and what a run would have copied of it. */
    async function plainWithCopy(): Promise<{ chatId: string; copy: string }> {
      const plain = new SqliteChatStore(path)
      const chat = await plain.createChat(model)
      await plain.addMessage({ chatId: chat.id, role: 'user', parts: textParts('zebracorn plans') })
      plain.close()
      const db = new Database(path)
      db.pragma('journal_mode = DELETE')
      db.close()
      copyFileSync(path, `${path}.saved`)
      return { chatId: chat.id, copy: `${path}.encrypting` }
    }

    async function expectEncrypted(chatId: string): Promise<void> {
      expect(existsSync(`${path}.encrypting`)).toBe(false)
      expect(onDisk(path)).not.toContain('zebracorn')
      const store = new SqliteChatStore(path, Date.now, { key })
      expect(messageText((await store.listMessages(chatId))[0]!)).toBe('zebracorn plans')
      store.close()
    }

    it('erases a copy cut short, and encrypts as usual', async () => {
      const { chatId, copy } = await plainWithCopy()
      writeFileSync(copy, readFileSync(path).subarray(0, 100))
      expect(mayBeEncrypted(path)).toBe(true)
      expect(encryptInPlace(path, key)).toBe(true)
      await expectEncrypted(chatId)
    })

    it('keeps a file it finished encrypting, erasing the copy', async () => {
      const { chatId, copy } = await plainWithCopy()
      encryptInPlace(path, key)
      copyFileSync(`${path}.saved`, copy)
      expect(encryptInPlace(path, key)).toBe(false)
      await expectEncrypted(chatId)
    })

    it('puts the copy back over a file it left half encrypted, journal and all, and starts again', async () => {
      const { chatId, copy } = await plainWithCopy()
      copyFileSync(path, copy)
      writeFileSync(path, Buffer.concat([Buffer.alloc(4096, 7), readFileSync(path).subarray(4096)]))
      writeFileSync(`${path}-journal`, Buffer.alloc(512, 1))
      expect(encryptInPlace(path, key)).toBe(true)
      expect(existsSync(`${path}-journal`)).toBe(false)
      await expectEncrypted(chatId)
    })
  })

  it('says whether a file may hold encrypted chats', async () => {
    expect(mayBeEncrypted(path)).toBe(false)
    writeFileSync(path, '')
    expect(mayBeEncrypted(path)).toBe(false)
    new SqliteChatStore(path).close()
    expect(mayBeEncrypted(path)).toBe(false)
    encryptInPlace(path, key)
    expect(mayBeEncrypted(path)).toBe(true)
  })

  it('leaves a plain database as it was when the key is no good', () => {
    new Database(path).exec(
      'CREATE TABLE chats (id TEXT); CREATE TABLE messages (id TEXT); CREATE TABLE attachments (id TEXT)',
    )
    expect(() => encryptInPlace(path, 'not a key')).toThrow('64 hex characters')
    expect(isPlain(path)).toBe(true)
    expect(existsSync(`${path}.encrypting`)).toBe(false)
  })
})
