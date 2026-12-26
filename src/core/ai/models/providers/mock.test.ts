import { describe, expect, it } from 'vitest'
import { mockSpeed } from './mock'

describe('mockSpeed', () => {
  it('reads a plain number, spaces around it allowed', () => {
    expect(mockSpeed('0.05')).toBe(0.05)
    expect(mockSpeed(' 2 ')).toBe(2)
    expect(mockSpeed('0')).toBe(0)
  })

  it('is 1 when unset, blank or not a plain number', () => {
    for (const raw of [undefined, '', ' ', 'fast', '-1', '0x10', '1e3', 'Infinity']) expect(mockSpeed(raw)).toBe(1)
  })
})
