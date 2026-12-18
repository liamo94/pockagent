import { toast } from 'sonner'
import type { CameFrom } from '@shared/came-from'
import { addAudio, addLink, addVideo } from './attach'
import { attachPath } from './folders'
import { api } from './api'
import { addToDraft, draftAttachment, useStore } from './store'

/** The most of Finder's selection one click attaches. */
const MAX_FINDER_FILES = 20

/**
 * Attaches what the app you came from offers (10.1), once macOS has let pockagent read it: a tab as
 * its page, Finder's files as if typed after `@`, or else the app itself, as a line for the model.
 * ⌘K's Attach from the app you came from and an empty chat's suggestions (10.6) both attach through here.
 */
export async function attachFromApp({ app, tab, files }: CameFrom, chatId: string | null): Promise<void> {
  if (typeof tab === 'object') {
    void addLink(tab.url, chatId)
    return
  }
  if (Array.isArray(files)) {
    // A few hundred selected files would each be read and sent: the first are attached, and the
    // toast says how many weren't (Review 1).
    if (files.length > MAX_FINDER_FILES)
      toast(`Attached the first ${MAX_FINDER_FILES} of ${files.length} selected items.`, {
        description: 'Drop in any others you need.',
      })
    for (const path of files.slice(0, MAX_FINDER_FILES)) {
      try {
        const found = await attachPath(path, chatId)
        if (found && 'audio' in found) void addAudio(found.audio, chatId)
        else if (found && 'video' in found) void addVideo(found.video, chatId)
      } catch (error) {
        toast.error((error as Error).message)
      }
    }
    return
  }
  addToDraft(
    chatId,
    draftAttachment({
      kind: 'app',
      name: app.name,
      mediaType: 'text/plain',
      data: new TextEncoder().encode(app.bundleId),
    }),
  )
}

/**
 * ⌘K's Attach from the app you came from: attaches its tab or Finder's files. Until macOS has let
 * pockagent read the app, this is what makes macOS ask, and what it then offers is attached.
 */
export async function takeFromApp(cameFrom: CameFrom, chatId: string | null): Promise<void> {
  const { setCameFrom, focusComposer } = useStore.getState()
  let offer: CameFrom | null = cameFrom
  if (cameFrom.tab === 'ask' || cameFrom.files === 'ask') {
    offer = await api.cameFrom.allow().catch(() => null)
    // Turned down, the read fails and nothing's offered. A browser with no window just offers its name.
    if (!offer || offer.tab === 'ask' || offer.files === 'ask') {
      setCameFrom(offer)
      toast(`pockagent can’t read ${cameFrom.app.name}`, {
        description: `Allow it in System Settings → Privacy & Security → Automation → pockagent → ${cameFrom.app.name}.`,
      })
      return
    }
    if (offer.tab === undefined && offer.files === undefined) return setCameFrom(offer)
  }
  setCameFrom(null)
  focusComposer()
  await attachFromApp(offer, chatId)
}
