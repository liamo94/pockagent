/** Extensions for the kinds of attachment whose name may not have one: a page's title, a folder's name. */
const EXTENSIONS: Record<string, string> = { 'text/markdown': 'md', 'text/plain': 'txt' }

/**
 * A safe name to write an attachment to disk as: the last part of a name like `app/src/a.ts`,
 * without characters macOS or Finder trip on, and with an extension when it has none and its type
 * says one (a page titled "How we ship" becomes "How we ship.md").
 */
export function attachmentFileName(name: string, mediaType: string): string {
  const base =
    (name.split('/').pop() ?? '')
      .replace(/[:\\\0]/g, '-')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 200) || 'Attachment'
  const extension = EXTENSIONS[mediaType]
  return extension && !/\.\w{1,5}$/.test(base) ? `${base}.${extension}` : base
}
