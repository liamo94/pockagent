import { describe, expect, it } from 'vitest'
import { applyPartUpdate, messageText, PartsBuilder } from './message-parts'
import type { MessagePart } from './types'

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
