import type { AttachmentInput } from '@shared/types'

/** Image types both Anthropic and OpenAI accept. */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

/** Turns a pasted or dropped file into an attachment, or throws a message to show you. */
export async function fileToAttachment(file: File): Promise<AttachmentInput> {
  const data = new Uint8Array(await file.arrayBuffer())
  if (file.type.startsWith('image/')) {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error(`${file.name}: use PNG, JPEG, GIF or WebP images.`)
    return { kind: 'image', name: file.name || 'Image', mediaType: file.type, data }
  }
  if (!looksLikeText(data)) throw new Error(`${file.name}: only images and text files can be attached.`)
  return { kind: 'text', name: file.name || 'Text', mediaType: file.type || 'text/plain', data }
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
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`
