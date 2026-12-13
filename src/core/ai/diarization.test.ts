import { describe, expect, it } from 'vitest'
import { namedTranscript } from '@shared/audio'
import { joinParts, speakerTurns } from './diarization'

/** Google's reply, with each stretch's speaker. */
const reply = (...words: [string, string][]) => ({
  steps: [
    {
      content: [
        {
          type: 'text',
          text: words.map(([, t]) => t).join(' '),
          annotations: words.map(([speaker, text]) => ({ type: 'word_info', speaker, text })),
        },
      ],
    },
  ],
})

describe('diarization (8.14)', () => {
  it('turns Google’s labelled speech into turns, numbered as voices first speak', () => {
    expect(
      speakerTurns(
        reply(['spk:3', 'Hi Daniel.'], ['spk:3', 'Thanks for joining.'], ['spk:0', 'Thanks Sam.'], ['spk:3', 'So.']),
      ),
    ).toEqual({
      text: 'Speaker 1: Hi Daniel. Thanks for joining.\nSpeaker 2: Thanks Sam.\nSpeaker 1: So.',
      speakers: 2,
    })
    expect(speakerTurns({ steps: [{ content: [{ type: 'text', text: 'Hi' }] }] })).toBeNull()
    expect(speakerTurns(undefined)).toBeNull()
  })

  it('says where each part of a long recording starts, as its speakers are numbered afresh', () => {
    const parts = [
      { text: 'Speaker 1: One.', speakers: 1 },
      { text: 'Speaker 1: Two.\nSpeaker 2: Three.', speakers: 2 },
    ]
    expect(joinParts(parts, 900)).toEqual({
      text: '[Part 1 of 2, from 0:00]\nSpeaker 1: One.\n\n[Part 2 of 2, from 15:00; speaker numbers start again]\nSpeaker 1: Two.\nSpeaker 2: Three.',
      speakers: 2,
    })
    expect(joinParts([parts[0]!], 900)).toBe(parts[0])
  })

  it('puts the names you gave in place of the labels, at the start of a line only', () => {
    const text = 'Speaker 1: Ask Speaker 2.\nSpeaker 2: Fine.\nSpeaker 3: Me too.'
    expect(namedTranscript(text, { 1: 'Sam', 2: ' Daniel ', 3: '' })).toBe(
      'Sam: Ask Speaker 2.\nDaniel: Fine.\nSpeaker 3: Me too.',
    )
    expect(namedTranscript(text, undefined)).toBe(text)
  })
})
