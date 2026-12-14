import { describe, expect, it } from 'vitest'
import { encodeWav } from './voice'

describe('encodeWav (10.4)', () => {
  it('writes 16-bit mono PCM with a header transcribers read', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16_000)
    const view = new DataView(wav.buffer)
    const text = (at: number, n: number) => String.fromCharCode(...wav.subarray(at, at + n))
    expect(text(0, 4)).toBe('RIFF')
    expect(text(8, 4)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1) // mono
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16) // bits
    expect(view.getUint32(40, true)).toBe(8) // 4 samples of 2 bytes
    expect([1, 2, 3, 4].map((i) => view.getInt16(42 + i * 2, true))).toEqual([0, 32767, -32768, 16383])
  })
})
