import { describe, expect, it } from 'vitest'
import { parseAsk, pipedText } from './args'
import { onPathIn } from './path'

describe('the command line’s arguments (10.8)', () => {
  it('reads the question, its options and a chat’s link', () => {
    expect(parseAsk(['--json', 'why', 'is', '--chat', 'pockagent://chat/abc', 'the sky blue'])).toEqual({
      request: { command: 'ask', text: 'why is the sky blue', chat: 'abc' },
      json: true,
    })
    expect(parseAsk(['--model', 'openai/gpt-5', 'hi'])).toEqual({
      request: { command: 'ask', text: 'hi', model: 'openai/gpt-5' },
      json: false,
    })
  })

  it('takes everything after -- as the question (CLI review)', () => {
    expect(parseAsk(['--', 'what', 'does', '--json', 'do'])).toEqual({
      request: { command: 'ask', text: 'what does --json do' },
      json: false,
    })
  })

  it('says when an option is missing its value, or --model goes with --chat (CLI review)', () => {
    expect(parseAsk(['hi', '--model'])).toEqual({ problem: '--model needs provider/model.' })
    expect(parseAsk(['--chat', '--json', 'hi'])).toEqual({ problem: '--chat needs a chat’s ID or link.' })
    expect(parseAsk(['--chat', 'abc', '--model', 'openai/gpt-5', 'hi'])).toEqual({
      problem: '--model starts a new chat, so it can’t go with --chat.',
    })
  })

  it('cuts what was piped in where a character starts, and says so (CLI review)', () => {
    const bytes = new TextEncoder().encode('aé€')
    // a (1 byte) é (2) € (3): 4 bytes would end inside the €.
    expect(pipedText(bytes, 4)).toEqual({ text: 'aé', cut: true })
    expect(pipedText(bytes, 3)).toEqual({ text: 'aé', cut: true })
    expect(pipedText(bytes, 2)).toEqual({ text: 'a', cut: true })
    expect(pipedText(bytes, 6)).toEqual({ text: 'aé€', cut: false })
  })

  it('finds the command’s folder on PATH, with or without a trailing slash', () => {
    expect(onPathIn('/usr/bin:/Users/me/.local/bin/', '/Users/me/.local/bin')).toBe(true)
    expect(onPathIn('/usr/bin:/Users/me/.local/bin2', '/Users/me/.local/bin')).toBe(false)
  })
})
