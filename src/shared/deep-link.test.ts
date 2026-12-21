import { describe, expect, it } from 'vitest'
import { chatLink, parseDeepLink, pastedChatId } from './deep-link'

describe('pockagent:// links (10.5)', () => {
  it('reads ask, with its model, persona and folder', () => {
    expect(parseDeepLink('pockagent://ask?q=Summarise%20this')).toEqual({ kind: 'ask', text: 'Summarise this' })
    expect(
      parseDeepLink(
        'pockagent://ask?q=hi&model=openrouter/anthropic/claude-sonnet&persona=Reviewer&folder=/Users/me/app',
      ),
    ).toEqual({
      kind: 'ask',
      text: 'hi',
      model: { providerId: 'openrouter', modelId: 'anthropic/claude-sonnet' },
      persona: 'Reviewer',
      folder: '/Users/me/app',
    })
    // A model without its provider isn't one.
    expect(parseDeepLink('pockagent://ask?q=hi&model=opus')).toEqual({ kind: 'ask', text: 'hi' })
  })

  it('reads quick and chat, written either way', () => {
    expect(parseDeepLink('pockagent://quick?q=2%2B2')).toEqual({ kind: 'quick', text: '2+2' })
    expect(parseDeepLink('pockagent:quick?q=x')).toEqual({ kind: 'quick', text: 'x' })
    expect(parseDeepLink(chatLink('3f1c-a9'))).toEqual({ kind: 'chat', id: '3f1c-a9' })
  })

  it('refuses what it doesn’t know, and caps the text', () => {
    expect(parseDeepLink('https://example.com/ask?q=x')).toBeNull()
    expect(parseDeepLink('pockagent://send?q=x')).toBeNull()
    expect(parseDeepLink('pockagent://chat/')).toBeNull()
    expect(parseDeepLink('pockagent://chat/..%2F..')).toBeNull()
    expect(parseDeepLink('not a link')).toBeNull()
    expect((parseDeepLink(`pockagent://ask?q=${'a'.repeat(30_000)}`) as { text: string }).text).toHaveLength(20_000)
  })
})

describe('pasting a chat link', () => {
  it('gives the chat when the paste is its link alone', () => {
    expect(pastedChatId(chatLink('abc-123'))).toBe('abc-123')
    expect(pastedChatId(`  ${chatLink('abc-123')}\n`)).toBe('abc-123')
  })
  it('leaves anything else as text', () => {
    expect(pastedChatId(`see ${chatLink('abc-123')}`)).toBeNull()
    expect(pastedChatId('abc-123')).toBeNull()
    expect(pastedChatId('pockagent://ask?q=hi')).toBeNull()
    expect(pastedChatId('https://example.com/chat/abc')).toBeNull()
  })
})
