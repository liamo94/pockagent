/** Code files often have no MIME type, so check the bytes: text has no NULs and decodes as UTF-8. */
export function looksLikeText(data: Uint8Array): boolean {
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
