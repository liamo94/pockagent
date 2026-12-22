import { describe, expect, it } from 'vitest'
import { parseAsk, pipedText, readAnswer } from './args'
import { onPathIn } from './path'

describe('the command line’s arguments (10.8)', () => {
  it('reads the question, its options and a chat’s link', () => {
    expect(parseAsk(['--json', 'why', 'is', '--chat', 'pockagent://chat/abc', 'the sky blue'])).toEqual({
      request: { command: 'ask', text: 'why is the sky blue', chat: 'abc' },
      json: true,
      files: [],
      schema: null,
    })
    expect(parseAsk(['--model', 'openai/gpt-5', 'hi'])).toEqual({
      request: { command: 'ask', text: 'hi', model: 'openai/gpt-5' },
      json: false,
      files: [],
      schema: null,
    })
  })

  it('takes everything after -- as the question (CLI review)', () => {
    expect(parseAsk(['--', 'what', 'does', '--json', 'do'])).toEqual({
      request: { command: 'ask', text: 'what does --json do' },
      json: false,
      files: [],
      schema: null,
    })
  })

  it('says when an option is missing its value, or --model goes with --chat (CLI review)', () => {
    expect(parseAsk(['hi', '--model'])).toEqual({
      problem: '--model needs provider/model (pockagent models lists them).',
    })
    expect(parseAsk(['--chat', '--json', 'hi'])).toEqual({ problem: '--chat needs a chat’s ID or link.' })
    expect(parseAsk(['--chat', 'abc', '--model', 'openai/gpt-5', 'hi'])).toEqual({
      problem: '--model starts a new chat, so it can’t go with --chat.',
    })
  })

  it('reads -c, -t, -m and every -f (CLI review)', () => {
    expect(parseAsk(['-c', '-f', 'a.png', '--file', 'b.pdf', 'what', 'changed'])).toEqual({
      request: { command: 'ask', text: 'what changed', continue: true },
      json: false,
      files: ['a.png', 'b.pdf'],
      schema: null,
    })
    expect(parseAsk(['-t', '-m', 'openai/gpt-5', 'hi'])).toEqual({
      request: { command: 'ask', text: 'hi', temporary: true, model: 'openai/gpt-5' },
      json: false,
      files: [],
      schema: null,
    })
  })

  it('refuses options that pull different ways, or that it doesn’t know (CLI review)', () => {
    expect(parseAsk(['-c', '--chat', 'abc', 'hi'])).toEqual({
      problem: '-c carries on the last chat, so it can’t go with --chat.',
    })
    expect(parseAsk(['-c', '-m', 'openai/gpt-5', 'hi'])).toEqual({
      problem: '--model starts a new chat, so it can’t go with -c.',
    })
    expect(parseAsk(['-c', '-t', 'hi'])).toEqual({ problem: '--temporary starts a new chat, so it can’t go with -c.' })
    expect(parseAsk(['--jsno', 'hi'])).toEqual({ problem: "there's no option --jsno. Try pockagent --help." })
    // A word that starts with a dash and a number is part of the question.
    expect(parseAsk(['is', '-5', 'cold'])).toMatchObject({ request: { text: 'is -5 cold' } })
  })

  it('reads --schema, --here, --folder and -p (CLI review)', () => {
    expect(parseAsk(['--schema', '{"type":"object"}', '--here', '-p', 'Triage', 'logs'])).toEqual({
      request: { command: 'ask', text: 'logs', folder: '.', prompt: 'Triage' },
      json: false,
      files: [],
      schema: '{"type":"object"}',
    })
    expect(parseAsk(['--folder', '../site', 'hi'])).toMatchObject({ request: { folder: '../site' } })
    expect(parseAsk(['-c', '--here', 'hi'])).toEqual({
      problem: '--here and --folder start a new chat, so they can’t go with -c.',
    })
    expect(parseAsk(['--schema'])).toEqual({
      problem: '--schema needs a JSON Schema, a file of one, or a shape like Event.',
    })
  })

  it('reads your answer to a tool that waits (CLI review)', () => {
    expect(readAnswer(' Y ')).toEqual({ allow: 'once' })
    expect(readAnswer('always')).toEqual({ allow: 'chat' })
    expect(readAnswer('n')).toEqual({ deny: true })
    expect(readAnswer('not that folder')).toEqual({ deny: true, reason: 'not that folder' })
    expect(readAnswer('  ')).toBeNull()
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
