import { describe, expect, it } from 'vitest'
import { chatActionOf, describeChatTool } from './chat-tools'

describe('the tools for your chats, for the reply', () => {
  it('reads what a call did, from our tool’s object or Claude Code’s JSON text', () => {
    const started = { action: 'started', chatId: 'c1', title: 'Hotels' }
    expect(chatActionOf(started)).toEqual(started)
    expect(chatActionOf(JSON.stringify({ ...started, action: 'done' }))).toEqual({ ...started, action: 'done' })
    expect(chatActionOf('No chats found.')).toBeNull()
    expect(chatActionOf([{ id: 'c1', title: 'x' }])).toBeNull()
    expect(chatActionOf({ action: 'deleted', chatId: 'c1', title: 'x' })).toBeNull()
  })

  it('says each call in a few words', () => {
    expect(describeChatTool('start_chat', { title: ' Hotels ' })).toBe('Start a chat: “Hotels”')
    expect(describeChatTool('start_chat', {})).toBe('Start a chat from this one')
    expect(describeChatTool('mark_chat_done', { done: false })).toBe('Mark a chat not done')
    expect(describeChatTool('find_chats', { query: '' })).toBe('List recent chats')
    expect(describeChatTool('read_chat', { form: 'full' })).toBe('Read a chat in full')
    expect(describeChatTool('Bash', {})).toBeNull()
  })
})
