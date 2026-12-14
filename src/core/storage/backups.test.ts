import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { backupDue, backUp, finishRestore, KEEP_BACKUPS, listBackups, restoreKeyPath, stageRestore } from './backups'
import { isPlain, newDatabaseKey, opensWith } from './encryption'
import { SqliteChatStore } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

describe('backups (11.7)', () => {
  let dataDir: string
  let folder: string
  let key: string

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'pockagent-data-'))
    folder = mkdtempSync(join(tmpdir(), 'pockagent-backups-'))
    key = newDatabaseKey()
    writeFileSync(join(dataDir, 'settings.json'), '{"theme":"dark"}')
  })

  /** The app's chats, open, with `titles` in them. */
  async function chats(...titles: string[]): Promise<SqliteChatStore> {
    const store = new SqliteChatStore(join(dataDir, 'chats.sqlite'), Date.now, { key })
    for (const title of titles) {
      const chat = await store.createChat(model)
      await store.updateChat(chat.id, { title })
    }
    return store
  }

  it('copies the chats, still encrypted, while they’re open, with the settings', async () => {
    const store = await chats('Tax', 'Trip')
    const made = await backUp({ dataDir, key, folder, now: new Date(2026, 11, 14, 9, 30) })
    store.close()
    expect(made).toMatchObject({ name: 'pockagent 2026-12-14 09.30', chats: 2 })
    const copy = join(made.path, 'chats.sqlite')
    expect(isPlain(copy)).toBe(false)
    expect(opensWith(copy, key)).toBe(true)
    expect(opensWith(copy, newDatabaseKey())).toBe(false)
    expect(readFileSync(join(made.path, 'settings.json'), 'utf8')).toBe('{"theme":"dark"}')
    const restored = new SqliteChatStore(copy, Date.now, { key })
    expect((await restored.listChats()).map((c) => c.title).sort()).toEqual(['Tax', 'Trip'])
    restored.close()
  })

  it(`keeps the newest ${KEEP_BACKUPS}, and leaves other folders alone`, async () => {
    const store = await chats('Tax')
    mkdirSync(join(folder, 'My notes'))
    for (let day = 1; day <= KEEP_BACKUPS + 2; day++) {
      await backUp({ dataDir, key, folder, now: new Date(2026, 11, day, 9) })
    }
    store.close()
    const kept = listBackups(folder)
    expect(kept).toHaveLength(KEEP_BACKUPS)
    expect(kept[0]!.name).toBe(`pockagent 2026-12-${String(KEEP_BACKUPS + 2).padStart(2, '0')} 09.00`)
    expect(readdirSync(folder)).toContain('My notes')
    // A folder that's one backup lists as itself.
    expect(listBackups(kept[0]!.path)).toEqual([kept[0]])
  })

  it('says when the folder is gone, and leaves nothing half made when the copy fails', async () => {
    await expect(backUp({ dataDir, key, folder: join(folder, 'gone') })).rejects.toThrow('isn’t there any more')
    await expect(
      backUp({ dataDir, key, folder, copy: async () => Promise.reject(new Error('disk full')) }),
    ).rejects.toThrow('disk full')
    expect(readdirSync(folder)).toEqual([])
  })

  it('backs up once a day', () => {
    expect(backupDue(null, 1000)).toBe(true)
    expect(backupDue(0, 23 * 60 * 60 * 1000)).toBe(false)
    expect(backupDue(0, 24 * 60 * 60 * 1000)).toBe(true)
  })

  it('restores at the next launch, setting aside today’s chats with their key and settings', async () => {
    const store = await chats('Old')
    const made = await backUp({ dataDir, key, folder })
    await store.createChat(model)
    store.close()
    writeFileSync(join(dataDir, 'database.key'), 'the key, as the Keychain keeps it')
    writeFileSync(join(dataDir, 'settings.json'), '{"theme":"light"}')

    stageRestore(dataDir, made.path)
    const aside = finishRestore(dataDir, new Date('2026-12-15T10:00:00Z'))
    expect(aside).toBe('chats-before-restore-2026-12-15.sqlite')
    expect(existsSync(join(dataDir, aside!))).toBe(true)
    expect(readFileSync(join(dataDir, 'database-before-restore-2026-12-15.key'), 'utf8')).toBe(
      'the key, as the Keychain keeps it',
    )
    expect(readFileSync(join(dataDir, 'settings-before-restore-2026-12-15.json'), 'utf8')).toBe('{"theme":"light"}')
    expect(readFileSync(join(dataDir, 'settings.json'), 'utf8')).toBe('{"theme":"dark"}')
    const restored = new SqliteChatStore(join(dataDir, 'chats.sqlite'), Date.now, { key })
    expect((await restored.listChats()).map((c) => c.title)).toEqual(['Old'])
    restored.close()
    // Done: the next launch has nothing to do.
    expect(finishRestore(dataDir)).toBeNull()
  })

  it('takes the key a backup from another Mac came with, and does nothing for a backup that’s gone', async () => {
    const store = await chats('Elsewhere')
    const made = await backUp({ dataDir, key, folder })
    store.close()
    writeFileSync(join(dataDir, 'database.key'), 'this Mac’s key')
    writeFileSync(restoreKeyPath(dataDir), 'the backup’s key')
    stageRestore(dataDir, made.path)
    finishRestore(dataDir)
    expect(readFileSync(join(dataDir, 'database.key'), 'utf8')).toBe('the backup’s key')

    stageRestore(dataDir, made.path)
    writeFileSync(restoreKeyPath(dataDir), 'another key')
    rmSync(made.path, { recursive: true })
    expect(finishRestore(dataDir)).toBeNull()
    expect(existsSync(restoreKeyPath(dataDir))).toBe(false)
    expect(readFileSync(join(dataDir, 'database.key'), 'utf8')).toBe('the backup’s key')
  })
})
