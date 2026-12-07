import { describe, expect, it } from 'vitest'
import { audioSummary, audioType, canShrinkAudio, countWords, formatDuration, TRANSCRIPTION_PRICE } from './audio'
import { costOf, formatPrice } from './pricing'

describe('audio', () => {
  it('knows audio by its name', () => {
    expect(audioType('Memo.M4A')).toBe('audio/mp4')
    expect(audioType('note.opus')).toBe('audio/ogg')
    expect(audioType('clip.mp4')).toBeNull()
    expect(canShrinkAudio('talk.wav')).toBe(true)
    expect(canShrinkAudio('voice.ogg')).toBe(false)
  })

  it('describes a transcript for its chip', () => {
    expect(formatDuration(192)).toBe('3:12')
    expect(formatDuration(3870)).toBe('1:04:30')
    expect(audioSummary({ seconds: 192.4, words: 450 })).toBe('3:12 · 450 words')
    expect(audioSummary({ seconds: null, words: 1 })).toBe('1 word')
    expect(countWords('Hello, it’s me.')).toBe(4)
  })

  it('prices transcription by the minute', () => {
    const usage = { inputTokens: 0, outputTokens: 0, audioSeconds: 600, price: TRANSCRIPTION_PRICE }
    expect(costOf(usage)).toBeCloseTo(0.045)
    expect(formatPrice(TRANSCRIPTION_PRICE)).toBe('$0.0045 a minute of audio')
  })
})
