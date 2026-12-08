import { describe, expect, it } from 'vitest'
import { modelFitNote, pinsLevel, seesImages, sendsImages } from './capabilities'
import type { AttachmentMeta, Message } from './types'

const image = { kind: 'image' } as AttachmentMeta
const said = (role: Message['role'], attachments: AttachmentMeta[] = []) => ({ role, attachments })

describe('seesImages', () => {
  it('treats only a model known not to see as blind', () => {
    expect(seesImages({ capabilities: { vision: false } })).toBe(false)
    expect(seesImages({ capabilities: { vision: true } })).toBe(true)
    expect(seesImages({})).toBe(true)
    expect(seesImages(undefined)).toBe(true)
  })
})

describe('sendsImages', () => {
  it('looks at the messages after the latest summary only', () => {
    expect(sendsImages([said('user', [image]), said('assistant')])).toBe(true)
    expect(sendsImages([said('user', [image]), said('summary'), said('user')])).toBe(false)
  })
})

describe('modelFitNote', () => {
  const small = { limits: { context: 1000 } }
  it('says when a model can’t see the chat’s images or the chat is too long for it', () => {
    expect(modelFitNote(small, { tokens: 500, images: false })).toBeNull()
    expect(modelFitNote(small, { tokens: 1500, images: false })).toBe('Too small for this chat: it’d be summarised')
    expect(modelFitNote({ ...small, capabilities: { vision: false } }, { tokens: 1500, images: true })).toBe(
      'Can’t see this chat’s images, and too small for this chat: it’d be summarised',
    )
  })

  it('says nothing about size for a new chat, or a model whose limits aren’t known', () => {
    expect(modelFitNote(small, { tokens: null, images: false })).toBeNull()
    expect(modelFitNote({}, { tokens: 1_000_000, images: false })).toBeNull()
  })
})

describe('pinsLevel', () => {
  const size = (tokens: number, instructions: number) => ({ limit: 1000, pins: { tokens, instructions } })
  it('warns from a quarter of the room, and stops sending when the system prompt alone doesn’t fit', () => {
    expect(pinsLevel(size(249, 300))).toBe('ok')
    expect(pinsLevel(size(250, 300))).toBe('big')
    expect(pinsLevel(size(900, 1001))).toBe('too-big')
    expect(pinsLevel({ limit: 1000 })).toBe('ok')
    expect(pinsLevel(null)).toBe('ok')
  })
})
