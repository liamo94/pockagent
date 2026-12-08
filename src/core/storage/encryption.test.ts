import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3-multiple-ciphers'
import { beforeEach, describe, expect, it } from 'vitest'
import { messageText, textParts } from '@shared/message-parts'
import { encryptInPlace, isPlain, newDatabaseKey } from './encryption'
import { SqliteChatStore } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

/** The file and its write-ahead log, as anyone reading the folder would see them. */
const onDisk = (path: string): string =>
  [path, `${path}-wal`].map((p) => (existsSync(p) ? readFileSync(p, 'latin1') : '')).join('')

describe('encryption', () => {
  let path: string
  let key: string

  beforeEach(() => {
    path = join(mkdtempSync(join(tmpdir(), 'pockagent-enc-')), 'chats.sqlite')
    key = newDatabaseKey()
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

  it('leaves a plain database as it was when the key is no good', () => {
    new Database(path).exec(
      'CREATE TABLE chats (id TEXT); CREATE TABLE messages (id TEXT); CREATE TABLE attachments (id TEXT)',
    )
    expect(() => encryptInPlace(path, 'not a key')).toThrow('64 hex characters')
    expect(isPlain(path)).toBe(true)
    expect(existsSync(`${path}.encrypting`)).toBe(false)
  })
})
