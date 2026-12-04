import { describe, expect, it } from 'vitest'
import { COMMANDS, commandApplies, commandLabel, type CommandContext } from './commands'
import type { Chat, Message } from './types'

const chat = { id: 'c1', title: 'Chat', archivedAt: null } as Chat
const message = (role: Message['role']): Message =>
  ({ id: role, role, parts: [{ type: 'text', text: 'hi' }], status: 'complete' }) as Message

const base: CommandContext = {
  chat: null,
  messages: [],
  busy: false,
  lastReply: null,
  providerName: null,
  modelName: null,
  expanded: false,
  pinned: false,
}

const shown = (ctx: CommandContext): string[] =>
  COMMANDS.filter((c) => !('inPalette' in c) && commandApplies(c, ctx)).map((c) => commandLabel(c, ctx))

describe('COMMANDS', () => {
  it('have unique IDs', () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length)
  })

  it('only offer what applies to a new chat', () => {
    expect(shown(base)).toEqual(['New chat', 'Open chat…', 'Expand window', 'Pin window', 'Hide window', 'Settings'])
  })

  it('offer chat commands once the chat has messages', () => {
    const ctx: CommandContext = {
      ...base,
      chat,
      messages: [message('user'), message('assistant'), message('user'), message('assistant')],
      lastReply: 'hi',
      providerName: 'Anthropic',
      modelName: 'Claude Opus 5.5',
      expanded: true,
    }
    expect(shown(ctx)).toEqual([
      'Provider: Anthropic',
      'Model: Claude Opus 5.5',
      'New chat',
      'Open chat…',
      'Collapse window',
      'Pin window',
      'Hide window',
      'Settings',
      'Paste last reply into previous app',
      'Archive chat',
      'Copy summary of chat',
      'Compact chat',
    ])
  })

  it('swap Compact for Stop while a reply runs, and Archive for Unarchive', () => {
    const ctx: CommandContext = {
      ...base,
      chat: { ...chat, archivedAt: 1 },
      messages: [message('user'), message('assistant'), message('user')],
      busy: true,
    }
    const titles = shown(ctx)
    expect(titles).toContain('Stop reply')
    expect(titles).toContain('Unarchive chat')
    expect(titles).not.toContain('Compact chat')
    expect(titles).not.toContain('Archive chat')
  })
})
