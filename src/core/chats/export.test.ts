import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { textParts } from '@shared/message-parts'
import type { ModelInfo } from '@shared/types'
import { SqliteChatStore } from '../storage/sqlite-chat-store'
import { chatAsMarkdown, writeMarkdownFiles } from './export'

describe('chatAsMarkdown', () => {
  it('names the file after the chat and replies after their model', async () => {
    const store = new SqliteChatStore(':memory:')
    const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
    const chat = await store.createChat(model)
    await store.updateChat(chat.id, { title: 'Dates: a/b or b/a?' })
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Which order?') })
    await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('Year first.'), model })

    const { fileName, markdown } = await chatAsMarkdown(
      store,
      [{ ...model, name: 'Claude Test' } as ModelInfo],
      chat.id,
    )
    expect(fileName).toBe('Dates a b or b a.md')
    expect(markdown).toBe('# Dates: a/b or b/a?\n\n## You\n\nWhich order?\n\n## Claude Test\n\nYear first.\n')
  })

  it('exports part of a chat: a reply with its question (11.10)', async () => {
    const store = new SqliteChatStore(':memory:')
    const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
    const chat = await store.createChat(model)
    await store.updateChat(chat.id, { title: 'Dates' })
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Which order?') })
    await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('Year first.'), model })
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Why?') })
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('It sorts.'), model })

    const part = { kind: 'message', messageId: reply.id, question: true } as const
    const { markdown } = await chatAsMarkdown(store, [], chat.id, part)
    expect(markdown).toBe('# Dates\n\n## You\n\nWhy?\n\n## claude-test\n\nIt sorts.\n')
    await expect(chatAsMarkdown(store, [], chat.id, { kind: 'from', messageId: 'gone' })).rejects.toThrow(
      'message has been deleted',
    )
  })

  it('exports a reply side by side with another, as on screen (Review 3 of Phase 11)', async () => {
    const store = new SqliteChatStore(':memory:')
    const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
    const chat = await store.createChat(model)
    await store.updateChat(chat.id, { title: 'Pair' })
    const asked = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Which?') })
    const first = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('One.'), model })
    const other = { providerId: 'openai', modelId: 'gpt-test' } as const
    const second = await store.addMessage({
      chatId: chat.id,
      role: 'assistant',
      parts: textParts('Two.'),
      model: other,
      parentId: asked.id,
    })
    await store.compare(first.id, second.id)
    await store.setLeaf(chat.id, first.id)

    const part = { kind: 'message', messageId: second.id, question: true } as const
    expect((await chatAsMarkdown(store, [], chat.id, part)).markdown).toBe(
      '# Pair\n\n## You\n\nWhich?\n\n## gpt-test\n\nTwo.\n',
    )
    // Linking or handing on the chat sends the branch the model sees.
    expect((await chatAsMarkdown(store, [], chat.id)).markdown).not.toContain('Two.')
  })

  it('writes several chats as files of their own, two of a name side by side (11.8)', async () => {
    const store = new SqliteChatStore(':memory:')
    const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
    const ids: string[] = []
    for (const text of ['One', 'Two']) {
      const chat = await store.createChat(model)
      await store.updateChat(chat.id, { title: 'Tax' })
      await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts(text) })
      ids.push(chat.id)
    }
    const folder = mkdtempSync(join(tmpdir(), 'md-files-'))
    expect(await writeMarkdownFiles(store, [], [...ids, 'gone'], folder)).toBe(2)
    expect(readdirSync(folder).sort()).toEqual(['Tax 2.md', 'Tax.md'])
    expect(readFileSync(join(folder, 'Tax.md'), 'utf8')).toBe('# Tax\n\n## You\n\nOne\n')
  })

  it('says so when the chat is gone', async () => {
    await expect(chatAsMarkdown(new SqliteChatStore(':memory:'), [], 'nope')).rejects.toThrow('deleted')
  })
})
