import { toast } from 'sonner'
import type { CameFrom } from '@shared/came-from'
import { addAudio, addLink, addVideo } from './attach'
import { attachPath } from './folders'
import { addToDraft, draftAttachment } from './store'

/** The most of Finder's selection one click attaches. */
const MAX_FINDER_FILES = 20

/**
 * Attaches what the app you came from offers (10.1), once macOS has let pockagent read it: a tab as
 * its page, Finder's files as if typed after `@`, or else the app itself, as a line for the model.
 * The came-from chip and an empty chat's suggestions (10.6) both attach through here.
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
