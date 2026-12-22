import { audioType, videoType } from '@shared/audio'
import type { CliFile } from '@shared/cli'
import { documentType } from '@shared/documents'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE } from '@shared/images'
import { looksLikeText } from '@shared/text-bytes'
import type { AttachmentInput } from '@shared/types'
import { pictureSize, type ShrinkPictures } from '../ai/context/office-pictures'

/** Images by extension: those models take, and those this Mac turns into one (the helper's `shrink`). */
const IMAGES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
}

const extensionOf = (name: string): string => /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const isPdf = (data: Uint8Array): boolean => new TextDecoder().decode(data.subarray(0, 5)) === '%PDF-'

/**
 * Files given with `pockagent ask -f` (CLI review), as attachments the way the window makes them
 * from a dropped file: an Office file or a PDF whole (sending reads its text), an image no bigger
 * than models use (shrunk on this Mac, which also turns HEIC, TIFF and BMP into one they take),
 * and anything else only if it's text. Audio and video need the window, where you see the cost.
 */
export async function cliAttachments(files: CliFile[], shrink: ShrinkPictures | null): Promise<AttachmentInput[]> {
  const attachments: AttachmentInput[] = []
  for (const file of files) {
    const { name } = file
    const data = new Uint8Array(Buffer.from(file.data, 'base64'))
    if (audioType(name) || videoType(name))
      throw new Error(`${name}: attach audio and video in pockagent's window, where it says what transcribing costs.`)
    const document = documentType(name)
    if (document) {
      attachments.push({ kind: 'document', name, mediaType: document.mediaType, data })
      continue
    }
    const image = IMAGES[extensionOf(name)]
    if (image) {
      attachments.push(await fittedImage(name, image, data, shrink))
      continue
    }
    if (isPdf(data)) {
      attachments.push({ kind: 'pdf', name, mediaType: 'application/pdf', data })
      continue
    }
    if (!looksLikeText(data))
      throw new Error(`${name}: only images, PDFs, Office files and text files can be attached.`)
    attachments.push({ kind: 'text', name, mediaType: 'text/plain', data })
  }
  return attachments
}

/** An image as models take it: as it is when it already fits, else shrunk (GIFs only as they are). */
async function fittedImage(
  name: string,
  mediaType: string,
  data: Uint8Array,
  shrink: ShrinkPictures | null,
): Promise<AttachmentInput> {
  const size = pictureSize(data)
  const fits =
    IMAGE_TYPES.includes(mediaType) &&
    data.byteLength <= MAX_IMAGE_BYTES &&
    !!size &&
    Math.max(size.width, size.height) <= MAX_IMAGE_EDGE
  // Shrinking a GIF would lose its animation.
  if (fits || (mediaType === 'image/gif' && data.byteLength <= MAX_IMAGE_BYTES))
    return { kind: 'image', name, mediaType, data }
  const [shrunk] = shrink ? await shrink([{ mediaType, data }], MAX_IMAGE_EDGE, MAX_IMAGE_BYTES).catch(() => []) : []
  if (!shrunk) throw new Error(`${name}: this image couldn’t be made small enough to send.`)
  const renamed =
    shrunk.mediaType === mediaType
      ? name
      : name.replace(/(\.\w+)?$/, shrunk.mediaType === 'image/png' ? '.png' : '.jpg')
  return { kind: 'image', name: renamed, mediaType: shrunk.mediaType, data: shrunk.data }
}
