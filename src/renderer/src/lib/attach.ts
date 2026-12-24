import { toast } from 'sonner'
import { audioType, soundtrackName, videoType } from '@shared/audio'
import { documentType } from '@shared/documents'
import { siteOf } from '@shared/pages'
import type { AttachmentInput } from '@shared/types'
import { api } from './api'
import {
  audioToAttachment,
  fileToAttachment,
  linkToAttachment,
  shrinkImage,
  videoToAttachment,
  type ChipWork,
} from './attachments'
import { toFile } from './folders'
import { addToDraft, draftAttachment, useStore, type DraftAttachment } from './store'

/**
 * The ways to add something to a chat's draft that the composer and ⌘K share: files, the clipboard,
 * a screenshot, a page from a link. Each takes the draft to add to (`to`, null for the new chat),
 * read when it starts, so switching chats while it works can't put it in the wrong one.
 */

/** What stops each chip's work, by the chip's key, for stopWaiting. */
const working = new Map<number, AbortController>()

/** Stops the work behind chips that were removed (7.22), like a transcription. */
export function stopWaiting(keys: number[]): void {
  for (const key of keys) working.get(key)?.abort()
}

/**
 * Adds an attachment that takes a while to make, like audio being transcribed or a page being
 * fetched: a chip saying `waiting` until it's ready, then the attachment. The chip is there as
 * soon as this is called. `make` can change what it says, and its signal is aborted when the chip
 * is removed (stopWaiting). Resolves to the attachment, or null when it failed, with a toast
 * saying why, or when the chip was removed, quietly. `mentioned`: drawn as a link in the text
 * rather than a chip, throughout.
 */
export async function addWhile(
  to: string | null,
  placeholder: AttachmentInput,
  waiting: string,
  make: (work: Required<ChipWork>) => Promise<AttachmentInput>,
  mentioned?: string,
): Promise<AttachmentInput | null> {
  const item: DraftAttachment = { ...draftAttachment(placeholder), waiting, mentioned }
  addToDraft(to, item)
  const stop = new AbortController()
  working.set(item.key, stop)
  // Removing the chip meanwhile leaves nothing to swap.
  const swap = (by: (p: DraftAttachment) => DraftAttachment[]): void =>
    useStore.getState().updateDraft(to, (draft) => ({
      ...draft,
      attachments: draft.attachments.flatMap((p) => (p.key === item.key ? by(p) : [p])),
    }))
  try {
    const made = await make({ signal: stop.signal, waiting: (text) => swap((p) => [{ ...p, waiting: text }]) })
    swap(() => [{ ...draftAttachment(made), key: item.key, mentioned }])
    return made
  } catch (error) {
    swap(() => [])
    if (!stop.signal.aborted) toast.error((error as Error).message)
    return null
  } finally {
    working.delete(item.key)
  }
}

export const addAudio = (file: File, to: string | null): Promise<AttachmentInput | null> =>
  addWhile(
    to,
    { kind: 'audio', name: file.name, mediaType: audioType(file.name)!, data: new Uint8Array() },
    'Transcribing…',
    (work) => audioToAttachment(file, to, work),
  )

/** Adds a video's soundtrack, transcribed (8.13), with a chip saying what it's doing meanwhile. */
export const addVideo = (
  video: File | { name: string; path: string },
  to: string | null,
): Promise<AttachmentInput | null> =>
  addWhile(
    to,
    { kind: 'audio', name: soundtrackName(video.name), mediaType: 'audio/mp4', data: new Uint8Array() },
    'Taking the sound out…',
    (work) => videoToAttachment(video, to, work),
  )

/**
 * Has an image in the draft described for models that can't see (6.29), with its chip waiting
 * meanwhile. `to` is the draft, null for the new chat, whose cost goes under it.
 */
export async function describeDraftImage(to: string | null, key: number): Promise<void> {
  const { updateDraft } = useStore.getState()
  const change = (patch: (p: DraftAttachment) => DraftAttachment): void =>
    updateDraft(to, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) => (p.key === key ? patch(p) : p)),
    }))
  const image = useStore.getState().drafts[to ?? '']?.attachments.find((p) => p.key === key)
  if (!image || image.waiting) return
  change((p) => ({ ...p, waiting: 'Describing…' }))
  try {
    const description = await api.attachments.describeImage(image.input.mediaType, image.input.data, to ?? '')
    change((p) => ({ ...p, waiting: undefined, input: { ...p.input, description } }))
    toast(`Described ${image.input.name}. Models that can’t see read that in its place.`)
  } catch (error) {
    change((p) => ({ ...p, waiting: undefined }))
    toast.error((error as Error).message)
  }
}

/**
 * Has a document in the draft opened in its app (Pages, Numbers or Keynote) and exported as
 * Office's own format, which takes its place (8.11), with its chip waiting meanwhile. The first time,
 * macOS asks whether pockagent may control the app.
 */
export async function readDraftWithApp(to: string | null, key: number): Promise<void> {
  const { updateDraft } = useStore.getState()
  const change = (patch: (p: DraftAttachment) => DraftAttachment): void =>
    updateDraft(to, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) => (p.key === key ? patch(p) : p)),
    }))
  const file = useStore.getState().drafts[to ?? '']?.attachments.find((p) => p.key === key)
  const app = file && documentType(file.input.name)?.app
  if (!file || !app || file.waiting) return
  change((p) => ({ ...p, waiting: `Reading with ${app}…` }))
  try {
    const exported = await api.attachments.readWithApp(file.input.name, file.input.data)
    change((p) => ({ ...p, waiting: undefined, input: exported }))
    toast(`${app} read ${file.input.name}: it goes as ${exported.name} from now on.`)
  } catch (error) {
    change((p) => ({ ...p, waiting: undefined }))
    toast.error((error as Error).message)
  }
}

/**
 * Has a recording in the draft transcribed again, telling who said what (8.14), with its chip
 * waiting meanwhile; × stops it. Its new transcript takes the old one's place.
 */
export async function labelDraftSpeakers(to: string | null, key: number): Promise<void> {
  const { updateDraft } = useStore.getState()
  const change = (patch: (p: DraftAttachment) => DraftAttachment): void =>
    updateDraft(to, (draft) => ({
      ...draft,
      attachments: draft.attachments.map((p) => (p.key === key ? patch(p) : p)),
    }))
  const audio = useStore.getState().drafts[to ?? '']?.attachments.find((p) => p.key === key)
  if (!audio?.input.audio || audio.waiting) return
  const id = crypto.randomUUID()
  const stop = new AbortController()
  stop.signal.addEventListener('abort', () => void api.attachments.stopTranscribing(id))
  working.set(key, stop)
  change((p) => ({ ...p, waiting: 'Telling voices apart…' }))
  try {
    const { input } = audio
    const labelled = await api.attachments.labelSpeakers(input.name, input.data, input.audio!.seconds, to ?? '', id)
    // Which video it's from stays; names given to the old labels don't.
    change((p) => ({
      ...p,
      waiting: undefined,
      input: { ...p.input, audio: { ...labelled.audio!, ...(input.audio!.video && { video: input.audio!.video }) } },
    }))
  } catch (error) {
    change((p) => ({ ...p, waiting: undefined }))
    if (!stop.signal.aborted) toast.error((error as Error).message)
  } finally {
    working.delete(key)
  }
}

/** Fetches a link's page (or the file it links to), with a chip saying "Fetching…" meanwhile. */
export const addLink = (url: string, to: string | null): Promise<AttachmentInput | null> =>
  addWhile(
    to,
    { kind: 'page', name: siteOf(url), mediaType: 'text/markdown', data: new Uint8Array() },
    'Fetching…',
    () => linkToAttachment(url),
  )

/** Adds files from Attach file…, a paste or a drop. Each that can't be attached says why in a toast. */
export async function addFiles(files: Iterable<File>, to: string | null): Promise<void> {
  for (const file of files) {
    // Transcribing takes a while, so audio and video don't hold up the files after them.
    if (audioType(file.name)) {
      void addAudio(file, to)
      continue
    }
    if (videoType(file.name)) {
      void addVideo(file, to)
      continue
    }
    try {
      addToDraft(to, draftAttachment(await fileToAttachment(file)))
    } catch (error) {
      toast.error((error as Error).message)
    }
  }
}

/** Attaches what's on the clipboard (the clipboard chip, ⌘K → Attach clipboard), or says there's nothing. */
export async function attachClipboard(to: string | null): Promise<void> {
  const attachment = await api.clipboard.take()
  useStore.getState().dismissClipboardOffer()
  if (!attachment) {
    toast('The clipboard has no text or image to attach.')
    return
  }
  await addShrunk(attachment, to)
}

/** Adds an attachment, an image scaled down to what models use first (shrinkImage). */
const addShrunk = async (attachment: AttachmentInput, to: string | null): Promise<void> =>
  addToDraft(to, draftAttachment(await shrinkImage(attachment).catch(() => attachment)))

/** Attach file… (⌘K, the attach button): asks for files with macOS's open dialog, and attaches them to the chat on screen. */
export async function chooseFiles(): Promise<void> {
  const to = useStore.getState().currentChatId
  for (const path of await api.attachments.choose()) {
    try {
      const found = await api.folders.open(path)
      if (!found) toast.error(`${path.slice(path.lastIndexOf('/') + 1)} isn’t there any more.`)
      else if ('video' in found) void addVideo(found.video, to)
      else if ('file' in found) await addFiles([toFile(found.file.name, found.file.data)], to)
    } catch (error) {
      toast.error((error as Error).message)
    }
  }
}

/**
 * ⌘K → Attach screenshot: the window gets out of the way while you pick a region or window, then
 * comes back with the shot in the chat on screen. Unlike ⌃⌥S, which starts a new chat with it.
 */
export async function attachScreenshot(): Promise<void> {
  const to = useStore.getState().currentChatId
  const image = await api.attachments.screenshot()
  if (image) await addShrunk(image, to)
}

/**
 * Edit this on a made picture (14.7): attaches it to its chat's composer at its own size, since
 * shrinking it would lose what the image model is asked to keep, and puts you in the composer to
 * say what to change. The chat model then sees the picture, and its ID, and calls make_image.
 */
export async function editPicture(
  chatId: string,
  picture: { name: string; mediaType: string; data: Uint8Array },
): Promise<void> {
  addToDraft(chatId, draftAttachment({ kind: 'image', ...picture }))
  useStore.getState().focusComposer()
}
