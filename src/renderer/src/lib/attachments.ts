import { audioType, MAX_VIDEO_BYTES, videoTip, videoType } from '@shared/audio'
import { documentType } from '@shared/documents'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE } from '@shared/images'
import type { AttachmentInput } from '@shared/types'
import { api } from './api'
import { locale } from '@shared/locale'

/**
 * Scales an image down to what models actually use, keeping its format (so screenshots stay PNG
 * and text stays sharp). Only if that's still too big does it become a JPEG. GIFs are left
 * alone (shrinking one would lose its animation).
 */
export async function shrinkImage(image: AttachmentInput): Promise<AttachmentInput> {
  if (image.kind !== 'image' || image.mediaType === 'image/gif') return image
  const bitmap = await createImageBitmap(new Blob([image.data as BlobPart], { type: image.mediaType }))
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && image.data.byteLength <= MAX_IMAGE_BYTES) {
    bitmap.close()
    return image
  }
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  const encode = (type: string): Promise<Blob> => {
    context.clearRect(0, 0, canvas.width, canvas.height)
    // JPEG has no transparency: without a background, see-through pixels (like the shadow
    // around a macOS window screenshot) would turn black.
    if (type === 'image/jpeg') {
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.convertToBlob({ type, quality: 0.9 })
  }
  let blob: Blob
  try {
    blob = await encode(image.mediaType)
    if (blob.size > MAX_IMAGE_BYTES) blob = await encode('image/jpeg')
  } finally {
    bitmap.close()
  }
  const name = blob.type === image.mediaType ? image.name : image.name.replace(/(\.\w+)?$/, '.jpg')
  return { ...image, name, mediaType: blob.type, data: new Uint8Array(await blob.arrayBuffer()) }
}

/** Every PDF starts with these bytes, whatever its name or type says. */
const isPdf = (data: Uint8Array): boolean => new TextDecoder().decode(data.subarray(0, 5)) === '%PDF-'

/**
 * Turns a pasted or dropped file into an attachment, or throws a message to show you. A PDF or
 * Office file is read by main first, for the chip to say what's in it (shared/pdf.ts,
 * shared/documents.ts). `name` is what to call it, when that isn't the file's own name: a file
 * ticked in a folder is named by its path there.
 */
export async function fileToAttachment(file: File, name = file.name): Promise<AttachmentInput> {
  // Transcribing costs money, so audio only goes through audioToAttachment, for a message.
  if (audioType(name)) throw new Error(`${name}: audio can only be attached to a message.`)
  if (videoType(name)) throw new Error(`${name}: videos can only be attached to a message.`)
  const tip = videoTip(name)
  if (tip) throw new Error(tip)
  const data = new Uint8Array(await file.arrayBuffer())
  const type = documentType(name)
  if (type) {
    const document = await api.attachments.describeDocument(name, data)
    return { kind: 'document', name, mediaType: type.mediaType, data, document }
  }
  if (file.type.startsWith('image/')) {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error(`${name}: use PNG, JPEG, GIF or WebP images.`)
    return shrinkImage({ kind: 'image', name: name || 'Image', mediaType: file.type, data })
  }
  if (isPdf(data)) {
    name ||= 'Document.pdf'
    const pdf = await api.attachments.describePdf(name, data)
    return { kind: 'pdf', name, mediaType: 'application/pdf', data, pdf }
  }
  if (!looksLikeText(data)) {
    throw new Error(`${name}: only images, PDFs, Office files, audio and text files can be attached.`)
  }
  return { kind: 'text', name: name || 'Text', mediaType: file.type || 'text/plain', data }
}

/** How long an audio file is, from its header, or null when the browser can't tell. */
function audioSeconds(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file)
  return new Promise<number | null>((resolve) => {
    const audio = new Audio()
    audio.preload = 'metadata'
    // A WebM recording, as browsers make them, says Infinity until it has been played through.
    // Seeking past the end makes the browser read to the end and find the real length.
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration)) return resolve(audio.duration)
      audio.ondurationchange = () => Number.isFinite(audio.duration) && resolve(audio.duration)
      audio.currentTime = Number.MAX_SAFE_INTEGER
      setTimeout(() => resolve(null), 5000)
    }
    audio.onerror = () => resolve(null)
    audio.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/** Work a chip waits on (lib/attach.ts): × aborts `signal`, and `waiting` changes what the chip says. */
export interface ChipWork {
  signal?: AbortSignal
  waiting?: (text: string) => void
}

/** A language's name in yours, from an identifier like `fr_FR`: "French". */
const languageName = (language: string): string =>
  new Intl.DisplayNames(locale(), { type: 'language' }).of(language.split(/[_-]/)[0]!) ?? language

/**
 * Turns an audio file into an attachment by transcribing it (core/ai/transcription.ts), which
 * costs money, logged under the chat it's for. `signal` stops it (7.22), and `waiting` hears
 * "Downloading French…" while the Mac fetches a language first. Throws a message to show you.
 */
export async function audioToAttachment(
  file: File,
  chatId: string | null,
  { signal, waiting }: ChipWork = {},
): Promise<AttachmentInput> {
  const [data, seconds] = await Promise.all([file.arrayBuffer().then((b) => new Uint8Array(b)), audioSeconds(file)])
  signal?.throwIfAborted()
  const id = crypto.randomUUID()
  const stop = (): void => void api.attachments.stopTranscribing(id)
  signal?.addEventListener('abort', stop)
  const off = api.onEvent((event) => {
    if (event.type !== 'transcription-downloading' || event.id !== id) return
    waiting?.(event.language ? `Downloading ${languageName(event.language)}…` : 'Transcribing…')
  })
  try {
    return await api.attachments.transcribe(file.name, data, seconds, chatId ?? '', id)
  } finally {
    off()
    signal?.removeEventListener('abort', stop)
  }
}

/**
 * A video's soundtrack, transcribed (8.13): main takes the sound out on the Mac, from the video's
 * path when it has one (a drop, Attach file…, `@path`), so a big video never loads in the window,
 * else from its bytes. `waiting` hears when it moves on to transcribing. Throws a message to show you.
 */
export async function videoToAttachment(
  video: File | { name: string; path: string },
  chatId: string | null,
  { signal, waiting }: ChipWork = {},
): Promise<AttachmentInput> {
  const path = video instanceof File ? api.pathForFile(video) : video.path
  // Checked before it's read: a pasted video's bytes load in the window, then go to main.
  if (!path && (video as File).size > MAX_VIDEO_BYTES) throw new Error(`${video.name} is too large to attach.`)
  const source = path ? { path } : { data: new Uint8Array(await (video as File).arrayBuffer()) }
  signal?.throwIfAborted()
  const id = crypto.randomUUID()
  const stop = (): void => void api.attachments.stopTranscribing(id)
  signal?.addEventListener('abort', stop)
  const off = api.onEvent((event) => {
    if (event.type === 'soundtrack-taken' && event.id === id) waiting?.('Transcribing…')
    else if (event.type === 'transcription-downloading' && event.id === id)
      waiting?.(event.language ? `Downloading ${languageName(event.language)}…` : 'Transcribing…')
  })
  try {
    return await api.attachments.transcribeVideo(source, video.name, chatId ?? '', id)
  } finally {
    off()
    signal?.removeEventListener('abort', stop)
  }
}

/**
 * Fetches a link you're attaching (core/ai/context/web-page.ts): a page as its text, or a link to
 * a file as that file, read as any file you attach would be. Throws a message to show you.
 */
export async function linkToAttachment(url: string): Promise<AttachmentInput> {
  const fetched = await api.attachments.fetchLink(url)
  if ('page' in fetched) return fetched.page
  const { name, mediaType, data } = fetched.file
  return fileToAttachment(new File([data as BlobPart], name, { type: mediaType }))
}

/** Code files often have no MIME type, so check the bytes: text has no NULs and decodes as UTF-8. */
function looksLikeText(data: Uint8Array): boolean {
  const head = data.subarray(0, 8192)
  if (head.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head)
    return true
  } catch {
    // A multi-byte character cut off at the 8 KB mark isn't a reason to refuse the file.
    return head.length === 8192
  }
}

export const formatBytes = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : bytes < 1024 * 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
        : `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
