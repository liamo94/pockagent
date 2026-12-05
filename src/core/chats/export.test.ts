import { describe, expect, it } from 'vitest'
import { textParts } from '@shared/message-parts'
import type { ModelInfo } from '@shared/types'
import { SqliteChatStore } from '../storage/sqlite-chat-store'
import { chatAsMarkdown } from './export'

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

  it('says so when the chat is gone', async () => {
    await expect(chatAsMarkdown(new SqliteChatStore(':memory:'), [], 'nope')).rejects.toThrow('deleted')
  })
})
