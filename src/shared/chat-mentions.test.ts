import { describe, expect, it } from 'vitest'
import { chatMentionRanges, linkChatMentions } from './chat-mentions'
import { normalizeMath } from './maths'

describe('linkChatMentions', () => {
  it('writes a sent message’s linked chats as links to them, their titles as plain text', () => {
    const chats = [{ chatId: 'c1', title: 'Fix [the] *bug* for $5' }]
    const linked = linkChatMentions('like @Fix [the] *bug* for $5 did', chats)
    expect(linked).toBe('like [Fix &#91;the&#93; &#42;bug&#42; for &#36;5](pockagent://chat/c1) did')
    // Nothing in it reads as maths once the message is shown.
    expect(normalizeMath(linked)).toBe(linked)
    expect(linkChatMentions('no mention of it', chats)).toBe('no mention of it')
    expect(linkChatMentions('@Fix [the] *bug* for $5', [])).toBe('@Fix [the] *bug* for $5')
  })

  it('leaves code as you typed it', () => {
    const chats = [{ chatId: 'c1', title: 'Holiday plans' }]
    expect(linkChatMentions('`@Holiday plans` and @Holiday plans', chats)).toBe(
      '`@Holiday plans` and [Holiday plans](pockagent://chat/c1)',
    )
    expect(linkChatMentions('```\n@Holiday plans\n```', chats)).toBe('```\n@Holiday plans\n```')
  })
})

describe('chatMentionRanges', () => {
  it('finds where each linked chat is in a draft', () => {
    expect(chatMentionRanges('see @src/app is broken, ok', ['src/app is broken'])).toEqual([[4, 22]])
    expect(chatMentionRanges('see @src/app', ['src/app is broken'])).toEqual([])
    expect(chatMentionRanges('anything', [])).toEqual([])
  })
})
