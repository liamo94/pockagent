import { describe, expect, it } from 'vitest'
import {
  applyDelta,
  applyPartUpdate,
  keptOfFailed,
  latestLine,
  messageText,
  PartsBuilder,
  partsToSave,
} from './message-parts'
import type { Message, MessagePart } from './types'

describe('PartsBuilder and applyPartUpdate', () => {
  it('builds the same parts on both sides of the wire', () => {
    const builder = new PartsBuilder()
    let ui: MessagePart[] = []
    const send = (update: ReturnType<PartsBuilder['append']> | null): void => {
      if (update) ui = applyPartUpdate(ui, update)
    }

    send(builder.append('reasoning', 'Let me '))
    send(builder.append('reasoning', 'think.'))
    send(builder.append('text', 'Checking'))
    send(builder.add({ type: 'tool', toolCallId: 'c1', toolName: 'time', input: {}, state: 'running' }))
    send(builder.updateTool('c1', { state: 'done', output: '12:00' }))
    send(builder.append('text', 'It is noon.'))

    expect(builder.parts.map((p) => p.type)).toEqual(['reasoning', 'text', 'tool', 'text'])
    expect(ui).toEqual(builder.parts)
    expect(messageText({ parts: ui })).toBe('Checking\n\nIt is noon.')
  })

  it('times each thought from its start until endThought', () => {
    let now = 1000
    const builder = new PartsBuilder([], () => now)
    let ui: MessagePart[] = []
    const send = (update: ReturnType<PartsBuilder['append']> | null): void => {
      if (update) ui = applyPartUpdate(ui, update)
    }

    send(builder.append('reasoning', ''))
    now = 3000
    send(builder.append('reasoning', 'Hmm.'))
    expect(ui[0]).toEqual({ type: 'reasoning', text: 'Hmm.', startedAt: 1000 })
    now = 13_400
    send(builder.endThought())
    send(builder.append('text', 'Hi'))
    // Only once.
    expect(builder.endThought()).toBeNull()

    expect(ui[0]).toEqual({ type: 'reasoning', text: 'Hmm.', ms: 12_400 })
    expect(ui).toEqual(builder.parts)
  })

  it('leaves the thoughts of a reply it carries on alone', () => {
    const builder = new PartsBuilder([{ type: 'reasoning', text: 'Old.', ms: 500 }])
    expect(builder.endThought()).toBeNull()
  })
})

describe('partsToSave', () => {
  it('saves a subagent still running as stopped, with nothing left to stop', () => {
    const handOff = (subagent: object): MessagePart => ({
      type: 'tool',
      toolCallId: 'a',
      toolName: 'Agent',
      input: {},
      state: 'done',
      harness: true,
      subagent,
    })
    expect(partsToSave([handOff({ state: 'running', stoppable: true, tokens: 5 })])).toEqual([
      handOff({ state: 'stopped', tokens: 5 }),
    ])
    expect(partsToSave([handOff({ state: 'completed' })])).toEqual([handOff({ state: 'completed' })])
  })

  it('drops a thought that never said anything, and keeps the rest in order', () => {
    expect(
      partsToSave([
        { type: 'reasoning', text: '' },
        { type: 'text', text: 'Hi' },
        { type: 'reasoning', text: 'Hmm.' },
      ]),
    ).toEqual([
      { type: 'text', text: 'Hi' },
      { type: 'reasoning', text: 'Hmm.' },
    ])
  })

  it('keeps a hidden thought that took a second or more, for "Thought for 12s"', () => {
    expect(
      partsToSave([
        { type: 'reasoning', text: '', ms: 12_000 },
        { type: 'reasoning', text: '', ms: 300 },
        { type: 'text', text: 'Hi' },
      ]),
    ).toEqual([
      { type: 'reasoning', text: '', ms: 12_000 },
      { type: 'text', text: 'Hi' },
    ])
  })
})

describe('latestLine', () => {
  it('is the last line with words, without Markdown marks', () => {
    expect(latestLine('**Planning**\n\nI should check the dates.\n')).toBe('I should check the dates.')
    expect(latestLine('## Weighing `fetch` options')).toBe('Weighing fetch options')
    expect(latestLine('')).toBe('')
  })
})

describe('applyDelta', () => {
  const reply = (text: string, seq?: number): Message =>
    ({ id: 'm1', parts: [{ type: 'text', text }], status: 'streaming', seq }) as Message

  it('applies the next update, and skips one the message already has', () => {
    expect(applyDelta(reply('Hel'), 1, { index: 0, append: 'lo' })).toMatchObject({
      parts: [{ text: 'Hello' }],
      seq: 1,
    })
    // Fetched mid-reply with two updates in: the second arriving late changes nothing.
    const fetched = reply('Hello', 2)
    expect(applyDelta(fetched, 2, { index: 0, append: 'lo' })).toBe(fetched)
    expect(applyDelta(fetched, 3, { index: 0, append: '!' })).toMatchObject({ parts: [{ text: 'Hello!' }], seq: 3 })
  })

  it('notices when updates went missing', () => {
    expect(applyDelta(reply('Hel', 1), 3, { index: 0, append: '!' })).toBeNull()
  })

  it('keeps text whole around a source, which shows at the end, once each (9.4)', () => {
    const parts = new PartsBuilder()
    parts.append('text', 'Otters ')
    expect(parts.addSource('https://a.example', 'A')).toEqual({
      index: 1,
      part: { type: 'source', url: 'https://a.example', title: 'A' },
    })
    expect(parts.addSource('https://a.example')).toBeNull()
    expect(parts.append('text', 'hold hands.')).toEqual({ index: 0, append: 'hold hands.' })
    expect(parts.parts).toEqual([
      { type: 'text', text: 'Otters hold hands.' },
      { type: 'source', url: 'https://a.example', title: 'A' },
    ])
  })
})

describe('hand-offs in saved and failed replies', () => {
  const tool = (id: string, state: 'done' | 'running', extra: object = {}): MessagePart => ({
    type: 'tool',
    toolCallId: id,
    toolName: 'hand_off',
    input: {},
    state,
    ...extra,
  })

  it('saves a worker still waiting its turn as stopped, like a running one', () => {
    const saved = partsToSave([
      tool('h1', 'running', { subagent: { state: 'queued', stoppable: true } }),
      tool('h2', 'running', { subagent: { state: 'running' } }),
    ])
    expect(saved.map((p) => p.type === 'tool' && p.subagent)).toEqual([{ state: 'stopped' }, { state: 'stopped' }])
  })

  it('drops a worker’s finished calls when its hand-off didn’t finish', () => {
    const kept = keptOfFailed([
      tool('h1', 'done'),
      tool('h1~a', 'done', { toolName: 'look_up', parent: 'h1' }),
      tool('h2', 'running'),
      tool('h2~a', 'done', { toolName: 'look_up', parent: 'h2' }),
    ])
    expect(kept.map((p) => p.type === 'tool' && p.toolCallId)).toEqual(['h1', 'h1~a'])
  })
})
