import { describe, expect, it, vi } from 'vitest'
import { fakePng } from '../../testing/make-office'
import { PictureReader, pictureSize, pictureType, type ShrinkPictures } from './office-pictures'

describe('office pictures (8.10)', () => {
  it('reads a picture’s size from its first bytes', () => {
    expect(pictureSize(fakePng(800, 600))).toEqual({ width: 800, height: 600 })
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00])
    expect(pictureSize(gif)).toEqual({ width: 320, height: 240 })
    // A JPEG: an APP0 segment, then the frame header with height 480 and width 640.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0, 0, 0,
    ])
    expect(pictureSize(jpeg)).toEqual({ width: 640, height: 480 })
    expect(pictureSize(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('knows which pictures can go, and names the ones that can’t', () => {
    expect(pictureType('ppt/media/image1.JPG')).toEqual({ mediaType: 'image/jpeg' })
    expect(pictureType('ppt/media/image1.tiff')).toEqual({ mediaType: 'image/tiff' })
    expect(pictureType('word/media/image2.wmf')).toEqual({ unreadable: 'WMF' })
  })

  it('sends small pictures as they are, shrinks the rest once, and remembers them', async () => {
    const files: Record<string, Uint8Array> = {
      'small.png': fakePng(400, 300),
      'big.png': fakePng(4000, 3000),
      'scan.tiff': new Uint8Array([1]),
    }
    const unpack = vi.fn(async (_: Uint8Array, paths: string[]) =>
      Object.fromEntries(paths.flatMap((p) => (files[p] ? [[p, files[p]]] : []))),
    )
    const shrink = vi.fn<ShrinkPictures>(async (pictures) =>
      pictures.map((p) =>
        p.mediaType === 'image/tiff' ? null : { mediaType: 'image/jpeg', data: new Uint8Array([9]) },
      ),
    )
    const reader = new PictureReader({ unpack, shrink })
    const paths = ['small.png', 'big.png', 'scan.tiff', 'gone.png']
    const read = await reader.read('a1', new Uint8Array(), paths)
    expect(read).toEqual([
      { mediaType: 'image/png', data: files['small.png'] },
      { mediaType: 'image/jpeg', data: new Uint8Array([9]) },
      null,
      null,
    ])
    expect(shrink).toHaveBeenCalledWith(
      [expect.objectContaining({ mediaType: 'image/png' }), expect.anything()],
      1568,
      4 * 1024 * 1024,
    )
    await reader.read('a1', new Uint8Array(), paths.slice(0, 2))
    expect(unpack).toHaveBeenCalledOnce()
  })

  it('without shrinking, sends only the pictures already small enough', async () => {
    const reader = new PictureReader({
      unpack: async () => ({ 'small.png': fakePng(400, 300), 'big.png': fakePng(4000, 3000) }),
    })
    const read = await reader.read('a1', new Uint8Array(), ['small.png', 'big.png'])
    expect(read.map((p) => p?.mediaType ?? null)).toEqual(['image/png', null])
  })
})
