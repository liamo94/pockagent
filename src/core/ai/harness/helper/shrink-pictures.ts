import type { Picture, ShrinkPictures } from '../../context/office-pictures'
import type { RunHelper } from './helper'

/**
 * Shrinking pictures on this Mac (8.10): the helper's `shrink`, which reads each with ImageIO and
 * draws it no bigger than it's asked, as a PNG or JPEG, for pictures in Office files that are too
 * big to send or in a format models don't take (TIFF, BMP). It runs as its own process, so main
 * never waits on it. See docs/concepts/context.md.
 */
export const shrinkWith =
  (run: RunHelper): ShrinkPictures =>
  async (pictures, side, maxBytes) => {
    const shrunk: (Picture | null)[] = pictures.map(() => null)
    const request = { pictures: pictures.map((p) => Buffer.from(p.data).toString('base64')), side, maxBytes }
    for await (const line of run('shrink', request)) {
      if (line.type !== 'picture' || typeof line.index !== 'number') continue
      if (typeof line.mediaType === 'string' && typeof line.data === 'string')
        shrunk[line.index] = { mediaType: line.mediaType, data: new Uint8Array(Buffer.from(line.data, 'base64')) }
    }
    return shrunk
  }
