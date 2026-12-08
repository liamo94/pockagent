import { describe, expect, it } from 'vitest'
import { chipLabel, chipOffer } from './clipboard-chip'

const text = { kind: 'text', preview: 'my secret plan' } as const
const image = { kind: 'image', preview: '1280×720' } as const

describe('chipOffer', () => {
  it('shows the offer, only its kind, or nothing', () => {
    expect(chipOffer(text, 'show')).toEqual(text)
    expect(chipOffer(text, 'kind')).toEqual({ kind: 'text', preview: '' })
    expect(chipOffer(text, 'off')).toBeNull()
    expect(chipOffer(null, 'show')).toBeNull()
  })
})

describe('chipLabel', () => {
  it('says what was copied, or only what kind of thing it is', () => {
    expect(chipLabel(text)).toBe('my secret plan')
    expect(chipLabel(image)).toBe('Clipboard image 1280×720')
    expect(chipLabel(chipOffer(text, 'kind')!)).toBe('Clipboard text')
    expect(chipLabel(chipOffer(image, 'kind')!)).toBe('Clipboard image')
  })
})
