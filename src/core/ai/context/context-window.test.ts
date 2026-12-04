import { describe, expect, it } from 'vitest'
import { measureContext, roomToSend } from './context-window'

describe('roomToSend', () => {
  it('keeps room in the window for the longest reply', () => {
    expect(roomToSend({ context: 200_000, output: 64_000 })).toBe(136_000)
    expect(roomToSend({ context: 200_000 })).toBe(200_000)
  })

  it('uses the input limit when the provider gives one', () => {
    expect(roomToSend({ context: 400_000, input: 272_000, output: 128_000 })).toBe(272_000)
  })

  it('ignores an output limit as big as the window', () => {
    expect(roomToSend({ context: 100_000, output: 100_000 })).toBe(100_000)
  })
})

describe('measureContext', () => {
  const limits = { context: 1200, output: 200 } // room for 1,000

  it('warns from 80%, and says when the chat no longer fits', () => {
    expect(measureContext(799, limits)).toEqual({ tokens: 799, limit: 1000, level: 'ok' })
    expect(measureContext(800, limits).level).toBe('near')
    expect(measureContext(1000, limits).level).toBe('over')
  })
})
