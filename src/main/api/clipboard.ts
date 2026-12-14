import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const clipboardApi = ({ clipboard, clipboardHistory, store, settings }: AppContext): ApiGroups['clipboard'] => ({
  take: () => clipboard.take(),
  link: () => clipboard.link(),
  text: () => clipboard.text(),
  write: (text, html) => clipboard.writeText(text, typeof html === 'string' ? html : undefined),
  writeImage: (png) => clipboard.writeImage(png),
  dismiss: () => void clipboard.dismiss(),
  history: async () => {
    if (!settings.settings.clipboardHistory) return []
    await clipboardHistory.prune()
    return store.listClipboardEntries(clipboardHistory.since())
  },
  // As the clipboard chip attaches what's copied now (main/clipboard.ts).
  fromHistory: async (id) => {
    const entry = await store.getClipboardEntry(id)
    if (!entry) return null
    if (entry.kind === 'image' && entry.image)
      return { kind: 'image', name: 'Clipboard image.png', mediaType: 'image/png', data: entry.image }
    return {
      kind: 'text',
      name: 'Clipboard.txt',
      mediaType: 'text/plain',
      data: new TextEncoder().encode(entry.text ?? ''),
    }
  },
  clearHistory: () => store.clearClipboardHistory(),
})
