import { describe, expect, it } from 'vitest'
import { typedArgument, typedAsk } from './command-args'
import type { ModelInfo } from './types'

describe('typed arguments in ⌘K', () => {
  it('takes what follows a command’s name and a space, the longest name first', () => {
    expect(typedArgument('rename Tax notes')).toEqual({ id: 'rename-chat', text: 'Tax notes' })
    expect(typedArgument('in the background tidy my notes')).toEqual({ id: 'background-task', text: 'tidy my notes' })
    expect(typedArgument('Rename chat to Tax notes')).toEqual({ id: 'rename-chat', text: 'Tax notes' })
    expect(typedArgument('remember that I use pnpm')).toEqual({ id: 'remember', text: 'I use pnpm' })
    expect(typedArgument('pin Postgres 16')).toEqual({ id: 'pin-note', text: 'Postgres 16' })
    expect(typedArgument('cd ~/dev/mangle')).toEqual({ id: 'link-folder', text: '~/dev/mangle' })
    expect(typedArgument('attach example.com/post')).toEqual({ id: 'attach-page', text: 'example.com/post' })
  })

  it('leaves a search that only starts like one alone', () => {
    expect(typedArgument('rename')).toBeNull()
    expect(typedArgument('rename ')).toBeNull()
    expect(typedArgument('renamed chats')).toBeNull()
    expect(typedArgument('pinned')).toBeNull()
    // Still typing the command's own name.
    expect(typedArgument('rename chat')).toBeNull()
    expect(typedArgument('rename ch')).toBeNull()
    expect(typedArgument('link fol')).toBeNull()
  })

  it('leaves the name of another command alone (11.1)', () => {
    const names = ['Pin chat', 'Pin window']
    expect(typedArgument('pin chat', names)).toBeNull()
    expect(typedArgument('pin ch', names)).toBeNull()
    expect(typedArgument('Pin window', names)).toBeNull()
    expect(typedArgument('pin chats to remember', names)).toEqual({ id: 'pin-note', text: 'chats to remember' })
    // Without the names, it's a note.
    expect(typedArgument('pin chat')).toEqual({ id: 'pin-note', text: 'chat' })
  })

  it('asks the model a word names', () => {
    const haiku: ModelInfo = { providerId: 'anthropic', modelId: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }
    const work: ModelInfo = { ...haiku, providerId: 'anthropic~work' }
    const gpt: ModelInfo = { providerId: 'openai', modelId: 'gpt-5-mini', name: 'GPT-5 mini' }
    expect(typedAsk('ask haiku what is a monad?', [gpt, haiku])).toEqual({ model: haiku, text: 'what is a monad?' })
    expect(typedAsk('ask gpt-5 hi there', [gpt, haiku])).toEqual({ model: gpt, text: 'hi there' })
    expect(typedAsk('ask haiku hi', [haiku, work], (m) => (m === work ? 2 : 0))?.model).toBe(work)
    expect(typedAsk('ask nobody hi', [gpt])).toBeNull()
    expect(typedAsk('ask haiku', [haiku])).toBeNull()
  })
})
