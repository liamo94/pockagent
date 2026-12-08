import { describe, expect, it } from 'vitest'
import { decodeDataUrl, imageFileName, imageKey, isReplyImageType, replyImage } from './reply-images'

describe('replyImage', () => {
  it('shows an image written into the reply straight away', () => {
    expect(replyImage('data:image/png;base64,iVBORw0KGgo=')).toEqual({
      kind: 'inline',
      src: 'data:image/png;base64,iVBORw0KGgo=',
    })
    expect(replyImage('data:image/svg+xml,%3Csvg%3E%3C/svg%3E').kind).toBe('inline')
  })

  it('waits for a click before loading one from the web', () => {
    expect(replyImage('https://images.example.com/cat.jpg')).toEqual({
      kind: 'web',
      url: 'https://images.example.com/cat.jpg',
      site: 'images.example.com',
    })
  })

  it('never loads anything else', () => {
    for (const src of ['file:///Users/me/secret.png', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'cat.png'])
      expect(replyImage(src).kind).toBe('blocked')
  })
})

describe('isReplyImageType', () => {
  it('knows the image types a reply shows', () => {
    expect(isReplyImageType('image/webp')).toBe(true)
    expect(isReplyImageType('image/svg+xml')).toBe(true)
    expect(isReplyImageType('image/tiff')).toBe(false)
    expect(isReplyImageType('text/html')).toBe(false)
  })
})

describe('imageKey', () => {
  it('is per message and per image', () => {
    expect(imageKey('m1', 'https://a.example/x.png')).toBe(imageKey('m1', 'https://a.example/x.png'))
    expect(imageKey('m1', 'https://a.example/x.png')).not.toBe(imageKey('m2', 'https://a.example/x.png'))
  })
})

describe('decodeDataUrl', () => {
  it('reads base64 and percent-encoded data', () => {
    expect(decodeDataUrl('data:image/png;base64,iVBORw==')).toEqual({
      mediaType: 'image/png',
      data: new Uint8Array([137, 80, 78, 71]),
    })
    expect(new TextDecoder().decode(decodeDataUrl('data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E')!.data)).toBe(
      '<svg></svg>',
    )
  })

  it('is null for what it can’t read', () => {
    expect(decodeDataUrl('https://example.com/x.png')).toBeNull()
    expect(decodeDataUrl('data:image/png;base64,***')).toBeNull()
  })
})

describe('imageFileName', () => {
  it('names an image after its address', () => {
    expect(imageFileName('https://example.com/photos/My%20cat.jpg?size=large')).toBe('My cat')
    expect(imageFileName('https://example.com/')).toBe('Image')
    expect(imageFileName('data:image/png;base64,AAAA')).toBe('Image')
    expect(imageFileName('https://example.com/100%25%.png')).toBe('100%25%')
  })
})
