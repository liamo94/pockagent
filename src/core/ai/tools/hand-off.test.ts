import { describe, expect, it } from 'vitest'
import { HAND_OFF_CAPS, type HandOffCaps } from '@shared/hand-offs'
import type { MessagePart } from '@shared/types'
import { answerOf, finalText, HandOffGate } from './hand-off'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('HandOffGate', () => {
  const gateWith = (caps: Partial<HandOffCaps>) => new HandOffGate(() => ({ ...HAND_OFF_CAPS, ...caps }))

  it('lets nobody new start while the Mac sleeps, though a place frees, and lets them in on waking', async () => {
    const gate = gateWith({ atOnce: 1 })
    const lane = gate.lane()
    const signal = new AbortController().signal
    const first = await gate.enter(lane, signal)
    let started = false
    const second = gate.enter(lane, signal).then((release) => ((started = true), release))
    gate.pause()
    first()
    await settle()
    expect(started).toBe(false)
    gate.resume()
    ;(await second)()
    expect(started).toBe(true)
  })

  it('counts a reply’s earlier hand-offs against its cap (a Retry goes on in the same reply)', async () => {
    const gate = gateWith({ perReply: 2 })
    const lane = gate.lane(2)
    await expect(gate.enter(lane, new AbortController().signal)).rejects.toThrow(/handed off 2 pieces/)
  })

  it('lets so many run at once in a reply and queues the rest, first come first', async () => {
    const gate = gateWith({ atOnce: 2 })
    const lane = gate.lane()
    const signal = new AbortController().signal
    const first = await gate.enter(lane, signal)
    await gate.enter(lane, signal)
    const order: string[] = []
    let waited = 0
    const third = gate.enter(lane, signal, () => waited++).then((release) => (order.push('third'), release))
    const fourth = gate.enter(lane, signal, () => waited++).then((release) => (order.push('fourth'), release))
    await settle()
    expect(waited).toBe(2)
    expect(order).toEqual([])
    first()
    // Releasing twice frees one place, not two.
    first()
    await settle()
    expect(order).toEqual(['third'])
    ;(await third)()
    await fourth
    expect(order).toEqual(['third', 'fourth'])
  })

  it('runs at most so many Claude Code or Codex workers at once in a reply, while others still start', async () => {
    const gate = gateWith({ atOnce: 4, harness: 2 })
    const lane = gate.lane()
    const signal = new AbortController().signal
    const first = await gate.enter(lane, signal, undefined, true)
    await gate.enter(lane, signal, undefined, true)
    let third = false
    let waited = 0
    const heavy = gate.enter(lane, signal, () => waited++, true).then((release) => ((third = true), release))
    // A worker on a model on your keys isn't held up behind it.
    const light = await gate.enter(lane, signal)
    await settle()
    expect([third, waited, lane.running, lane.heavy]).toEqual([false, 1, 3, 2])
    // A key worker ending frees no harness place.
    light()
    await settle()
    expect(third).toBe(false)
    first()
    ;(await heavy)()
    expect(third).toBe(true)
    expect(lane.heavy).toBe(1)
  })

  it('holds every reply to the cap across the app', async () => {
    const gate = gateWith({ atOnce: 4, app: 2 })
    const signal = new AbortController().signal
    const a = gate.lane()
    const b = gate.lane()
    const release = await gate.enter(a, signal)
    await gate.enter(b, signal)
    let started = false
    const waiting = gate.enter(a, signal).then(() => (started = true))
    await settle()
    expect(started).toBe(false)
    expect(gate.runningNow).toBe(2)
    release()
    await waiting
    expect(gate.runningNow).toBe(2)
  })

  it('refuses past the reply’s cap, saying what to do instead', async () => {
    const gate = gateWith({ perReply: 2 })
    const lane = gate.lane()
    const signal = new AbortController().signal
    ;(await gate.enter(lane, signal))()
    ;(await gate.enter(lane, signal))()
    await expect(gate.enter(lane, signal)).rejects.toThrow(/handed off 2 pieces of work already.*Do the rest yourself/)
    // Another reply has its own count.
    await expect(gate.enter(gate.lane(), signal)).resolves.toBeTypeOf('function')
  })

  it('lets go of a place when one waiting is stopped, so it doesn’t count', async () => {
    const gate = gateWith({ atOnce: 1, perReply: 2 })
    const lane = gate.lane()
    const release = await gate.enter(lane, new AbortController().signal)
    const stop = new AbortController()
    const waiting = gate.enter(lane, stop.signal)
    stop.abort()
    await expect(waiting).rejects.toThrow('Stopped before it started.')
    release()
    expect(gate.runningNow).toBe(0)
    // The stopped one never counted towards the reply's two.
    await expect(gate.enter(lane, new AbortController().signal)).resolves.toBeTypeOf('function')
  })
})

describe('finalText', () => {
  it('is the last step’s words, not the notes on the way', () => {
    const parts: MessagePart[] = [
      { type: 'text', text: 'Let me look.', step: 1 },
      { type: 'tool', toolCallId: 'c', toolName: 'look', input: {}, state: 'done', step: 1 },
      { type: 'text', text: 'It’s 42.', step: 2 },
      { type: 'text', text: 'Sources below.', step: 2 },
    ]
    expect(finalText(parts)).toBe('It’s 42.\n\nSources below.')
    expect(finalText([])).toBe('')
  })
})

describe('answerOf', () => {
  const end = { chatId: 'w', status: 'complete' as const, text: 'It’s 42.' }
  const schema = {
    type: 'object',
    properties: { answer: { type: 'number' } },
    required: ['answer'],
  }

  it('is the worker’s final message, or the JSON when it fits the shape asked for', () => {
    expect(answerOf(end, undefined)).toBe('It’s 42.')
    expect(answerOf({ ...end, text: '{"answer": 42}' }, schema)).toEqual({ answer: 42 })
    expect(answerOf({ ...end, text: '{"answer": "lots"}' }, schema)).toEqual({
      answer: '{"answer": "lots"}',
      note: 'The answer doesn’t fit answerShape.',
    })
  })

  it('says when it stopped or ran out of steps, with what it had, and fails when it failed', () => {
    expect(answerOf({ ...end, status: 'stopped' }, undefined)).toBe(
      'The user stopped the worker before it finished. What it had written:\n\nIt’s 42.',
    )
    expect(answerOf({ ...end, hitLimit: true }, undefined)).toMatch(/^The worker reached its step limit/)
    expect(() => answerOf({ ...end, status: 'error', error: 'Overloaded', text: '' }, undefined)).toThrow(
      'The worker failed: Overloaded.',
    )
  })
})
