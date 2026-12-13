import { createHash } from 'node:crypto'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE } from '@shared/images'
import type { DocumentPicture } from '@shared/types'
import { unzip } from './office-files'

/**
 * Pictures in Word and PowerPoint files (8.10). Reading a file (office.ts) notes where each
 * picture sat in its text; sending it to a model that sees takes them out of the file kept with
 * the message, shrinks them like attached images, and buildContext puts each after the text
 * before it. See docs/concepts/context.md.
 */

/** A picture as the text reader met it, before tiny ones and repeats are dropped. */
export interface FoundPicture {
  path: string
  alt?: string | undefined
  slide?: number
}

/** Smaller than this each way, a picture is a bullet, an icon or a line, and is left out. */
export const MIN_PICTURE = 64
/** The most picture bytes a file's pictures can unpack to, the way MAX_UNPACKED limits its XML. */
export const MAX_PICTURES_UNPACKED = 64 * 1024 * 1024

/** Where picture `found[i]` sat in the text being read, until keepPictures takes it out. */
export function pictureMark(found: FoundPicture[], picture: FoundPicture): string {
  found.push(picture)
  return `\u0000${found.length - 1}\u0000`
}

/**
 * The text with its picture marks taken out, and the pictures kept, each with where it sat. A
 * picture already met (a logo on every slide, by its file or its bytes), one too small to matter,
 * and one missing from the file are left out. When the pictures unpack too big to look at, they're
 * all kept as they are.
 */
export function keepPictures(
  text: string,
  found: FoundPicture[],
  data: Uint8Array,
): { text: string; pictures: DocumentPicture[] } {
  const paths = new Set(found.map((f) => f.path))
  let files: Record<string, Uint8Array> | null = null
  try {
    files = paths.size ? unzip(data, (name) => paths.has(name), MAX_PICTURES_UNPACKED) : {}
  } catch {
    // Too big: kept unchecked.
  }
  const seen = new Set<string>()
  const kept = found.map((f): Omit<DocumentPicture, 'at'> | null => {
    if (seen.has(f.path)) return null
    seen.add(f.path)
    const bytes = files?.[f.path]
    if (files && !bytes) return null
    const type = pictureType(f.path)
    if (bytes) {
      const hash = createHash('sha1').update(bytes).digest('hex')
      if (seen.has(hash)) return null
      seen.add(hash)
      const size = 'mediaType' in type ? pictureSize(bytes) : null
      if (size && size.width < MIN_PICTURE && size.height < MIN_PICTURE) return null
    }
    return {
      path: f.path,
      ...(f.slide && { slide: f.slide }),
      ...(f.alt && { alt: f.alt }),
      ...('unreadable' in type && { unreadable: type.unreadable }),
    }
  })
  // Each mark is on a line of its own; what was either side of one is kept a paragraph apart.
  // eslint-disable-next-line no-control-regex -- marks are NUL, which XML can't have, so no text looks like one.
  const pieces = text.split(/\u0000(\d+)\u0000/)
  let out = ''
  const pictures: DocumentPicture[] = []
  pieces.forEach((piece, i) => {
    if (i % 2 === 1) {
      const picture = kept[Number(piece)]
      if (picture) pictures.push({ at: out.length, ...picture })
      return
    }
    const trimmed = piece.replace(/^\n+|\n+$/g, '')
    if (trimmed) out += (out ? '\n\n' : '') + trimmed
  })
  return { text: out, pictures }
}

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  // Not ones models take, but this Mac turns them into one (the helper's `shrink`).
  tif: 'image/tiff',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
}

/** What a picture is, by its file's extension: an image type, or the name of a format that can't go (EMF). */
export function pictureType(path: string): { mediaType: string } | { unreadable: string } {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
  const mediaType = TYPES[extension]
  return mediaType ? { mediaType } : { unreadable: extension ? extension.toUpperCase() : 'unknown' }
}

/** A PNG's, JPEG's, GIF's or WebP's size in pixels, from its first bytes, or null for another kind. */
export function pictureSize(data: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const ascii = (at: number, length: number): string => String.fromCharCode(...data.subarray(at, at + length))
  try {
    if (ascii(1, 3) === 'PNG') return { width: view.getUint32(16), height: view.getUint32(20) }
    if (ascii(0, 3) === 'GIF') return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
    if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      const chunk = ascii(12, 4)
      if (chunk === 'VP8X') {
        const u24 = (at: number): number => data[at]! | (data[at + 1]! << 8) | (data[at + 2]! << 16)
        return { width: u24(24) + 1, height: u24(27) + 1 }
      }
      if (chunk === 'VP8L') {
        const bits = view.getUint32(21, true)
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
      }
      if (chunk === 'VP8 ')
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
      return null
    }
    if (data[0] === 0xff && data[1] === 0xd8) {
      // A JPEG's size is in its frame header (SOF0 to SOF15, but not DHT, JPG or DAC).
      let at = 2
      while (at + 9 < data.length) {
        if (data[at] !== 0xff) return null
        const marker = data[at + 1]!
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
          return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) }
        at += 2 + view.getUint16(at + 2)
      }
    }
  } catch {
    // Cut short.
  }
  return null
}

/** The files at `paths` in an Office file, unpacked, to send. Missing ones are left out. */
export const unpackPictures = (data: Uint8Array, paths: string[]): Record<string, Uint8Array> =>
  unzip(data, (name) => paths.includes(name), MAX_PICTURES_UNPACKED)

export interface Picture {
  mediaType: string
  data: Uint8Array
}

/**
 * Turns pictures into ones a model takes, no bigger than `side` on their longest side and
 * `maxBytes`, null for one that can't be read: the helper's `shrink` on a Mac.
 */
export type ShrinkPictures = (pictures: Picture[], side: number, maxBytes: number) => Promise<(Picture | null)[]>

/**
 * A sent Word or PowerPoint file's pictures, ready for a model: taken out of the file in a worker
 * (`unpack`, DocumentReader's), then shrunk on the Mac where they're too big or of a kind models
 * don't take. They're kept by the attachment, as every reply in the chat sends them again, and
 * the size bar measures the chat often; an attachment never changes. Without `shrink` (off a Mac),
 * only pictures already small enough go.
 */
export class PictureReader {
  private recent = new Map<string, Promise<Picture | null>>()

  constructor(
    private readonly deps: {
      unpack: (data: Uint8Array, paths: string[]) => Promise<Record<string, Uint8Array>>
      shrink?: ShrinkPictures | null
      /** How many pictures to keep. */
      keep?: number
    },
  ) {}

  /** Attachment `id`'s pictures at `paths`, in order, each null when it couldn't be read. */
  read(id: string, data: Uint8Array, paths: string[]): Promise<(Picture | null)[]> {
    const key = (path: string): string => `${id}\n${path}`
    const missing = paths.filter((path) => !this.recent.has(key(path)))
    const loading = missing.length > 0 ? this.load(data, missing) : null
    return Promise.all(
      paths.map((path) => {
        const known = this.recent.get(key(path))
        if (known) return known
        const picture = loading!.then((pictures) => pictures[missing.indexOf(path)] ?? null)
        this.remember(key(path), picture)
        return picture
      }),
    )
  }

  private remember(key: string, picture: Promise<Picture | null>): void {
    this.recent.set(key, picture)
    // Each gone once it's done, so a failure is tried again next time.
    void picture.then((p) => p ?? this.recent.delete(key)).catch(() => this.recent.delete(key))
    if (this.recent.size > (this.deps.keep ?? 200)) this.recent.delete(this.recent.keys().next().value!)
  }

  private async load(data: Uint8Array, paths: string[]): Promise<(Picture | null)[]> {
    const files = await this.deps.unpack(data, paths).catch(() => ({}) as Record<string, Uint8Array>)
    const pictures = paths.map((path): Picture | null => {
      const bytes = files[path]
      const type = pictureType(path)
      return bytes && 'mediaType' in type ? { mediaType: type.mediaType, data: bytes } : null
    })
    // Already one models take, and small enough: it goes as it is.
    const fits = (p: Picture): boolean => {
      const size = pictureSize(p.data)
      return (
        IMAGE_TYPES.includes(p.mediaType) &&
        p.data.byteLength <= MAX_IMAGE_BYTES &&
        !!size &&
        Math.max(size.width, size.height) <= MAX_IMAGE_EDGE
      )
    }
    const shrinking = pictures.flatMap((p, i) => (p && !fits(p) ? [i] : []))
    const { shrink } = this.deps
    if (shrinking.length === 0) return pictures
    const shrunk = shrink
      ? await shrink(
          shrinking.map((i) => pictures[i]!),
          MAX_IMAGE_EDGE,
          MAX_IMAGE_BYTES,
        ).catch(() => [])
      : []
    shrinking.forEach((at, i) => (pictures[at] = shrunk[i] ?? null))
    return pictures
  }
}
