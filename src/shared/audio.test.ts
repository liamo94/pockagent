import { describe, expect, it } from 'vitest'
import {
  afinfoSeconds,
  audioSummary,
  audioType,
  macReadsAudio,
  countWords,
  formatDuration,
  soundtrackName,
  TRANSCRIPTION_PRICE,
  videoTip,
  videoType,
} from './audio'
import { costOf, formatPrice } from './pricing'

describe('audio', () => {
  it('reads a recording’s length from afinfo', () => {
    expect(afinfoSeconds('File type ID:   WAVE\nestimated duration: 1.501500 sec\naudio bytes: 24024')).toBe(1.5015)
    expect(afinfoSeconds('estimated duration: 0.000000 sec')).toBeNull()
    expect(afinfoSeconds('Audio file could not be opened')).toBeNull()
  })

  it('knows audio by its name', () => {
    expect(audioType('Memo.M4A')).toBe('audio/mp4')
    expect(audioType('note.opus')).toBe('audio/ogg')
    expect(audioType('clip.mp4')).toBeNull()
    expect(macReadsAudio('talk.wav')).toBe(true)
    expect(macReadsAudio('voice.ogg')).toBe(false)
  })

  it('describes a transcript for its chip', () => {
    expect(formatDuration(192)).toBe('3:12')
    expect(formatDuration(3870)).toBe('1:04:30')
    expect(audioSummary({ seconds: 192.4, words: 450 })).toBe('3:12 · 450 words')
    expect(audioSummary({ seconds: null, words: 1 })).toBe('1 word')
    expect(countWords('Hello, it’s me.')).toBe(4)
  })

  it('knows the videos whose sound it transcribes, and says what to do with the rest (8.13)', () => {
    expect(videoType('Call.MOV')).toBe('video/quicktime')
    expect(videoType('clip.mp4')).toBe('video/mp4')
    expect(videoType('talk.webm')).toBeNull()
    expect(soundtrackName('Team call.mov')).toBe('Team call.m4a')
    expect(videoTip('demo.mkv')).toBe(
      'pockagent transcribes the sound of .mp4, .mov and .m4v videos. Save demo.mkv as one of those, then attach that.',
    )
    expect(videoTip('Call.mov')).toBeNull()
    expect(audioSummary({ seconds: 720, words: 1500, video: 'Call.mov' })).toBe('12:00 · 1,500 words · from video')
    expect(audioSummary({ seconds: 720, words: 1500, speakers: 2, video: 'Call.mov' })).toBe(
      '12:00 · 1,500 words · 2 speakers · from video',
    )
  })

  it('prices transcription by the minute', () => {
    const usage = { inputTokens: 0, outputTokens: 0, audioSeconds: 600, price: TRANSCRIPTION_PRICE }
    expect(costOf(usage)).toBeCloseTo(0.045)
    expect(formatPrice(TRANSCRIPTION_PRICE)).toBe('$0.0045 a minute of audio')
  })
})
