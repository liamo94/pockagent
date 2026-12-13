import { describe, expect, it } from 'vitest'
import { applyDelta, applyPartUpdate, messageText, PartsBuilder, partsToSave } from './message-parts'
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
})

describe('partsToSave', () => {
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
