import { toast } from 'sonner'
import { api } from './api'
import { useStore, type DraftAttachment } from './store'

/**
 * Scanned PDFs in the composer (8.9). Main starts reading a PDF's scanned pages when you attach
 * it; this follows that reading for each chip, however the PDF got there (a file, a ticked file,
 * `@`), so it can say how far it's got, then shows what was read. The chip can be sent meanwhile:
 * sending waits for the same reading in main.
 */

/** The chips whose scans are being followed, by key. */
const following = new Set<number>()

const needsReading = (p: DraftAttachment): boolean =>
  p.input.kind === 'pdf' && !!p.input.pdf?.scanned && p.input.pdf.read === undefined

/** Changes the attachment with `key`, in whichever draft it's in by now. Gone, it does nothing. */
function change(key: number, patch: (p: DraftAttachment) => DraftAttachment): void {
  const { drafts, updateDraft } = useStore.getState()
  for (const [chatId, draft] of Object.entries(drafts)) {
    if (!draft.attachments.some((p) => p.key === key)) continue
    updateDraft(chatId || null, (d) => ({
      ...d,
      attachments: d.attachments.map((p) => (p.key === key ? patch(p) : p)),
    }))
  }
}

const setProgress = (key: number, progress: { read: number; total: number } | null): void =>
  useStore.setState((s) => {
    const scans = { ...s.scanProgress }
    if (progress) scans[key] = progress
    else delete scans[key]
    return { scanProgress: scans }
  })

async function follow(p: DraftAttachment): Promise<void> {
  following.add(p.key)
  const id = String(p.key)
  const off = api.onEvent((event) => {
    if (event.type === 'scan-progress' && event.id === id) setProgress(p.key, { read: event.read, total: event.total })
  })
  try {
    const { info, text } = await api.attachments.readScan(p.input.name, p.input.data, id)
    change(p.key, (q) => ({ ...q, input: { ...q.input, pdf: info }, pdfText: text }))
  } catch (error) {
    // It goes as the text it has, as before.
    change(p.key, (q) => ({ ...q, input: { ...q.input, pdf: { ...q.input.pdf!, read: 0 } } }))
    toast.error((error as Error).message)
  } finally {
    off()
    setProgress(p.key, null)
    following.delete(p.key)
  }
}

/** Follows each scan that turns up in a draft. Call once, at launch. */
export function watchScans(): void {
  useStore.subscribe((s, before) => {
    if (s.drafts === before.drafts) return
    for (const draft of Object.values(s.drafts)) {
      for (const p of draft.attachments) if (needsReading(p) && !following.has(p.key)) void follow(p)
    }
  })
}
