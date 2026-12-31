import { toast } from 'sonner'
import { audioType } from '@shared/audio'
import { splitMentions, writtenWithChats, type FileStamp, type FolderListing } from '@shared/folders'
import { IMAGE_TYPES } from '@shared/images'
import { fitRange, numberedLines, rangeText, type LineRange } from '@shared/linked-lines'
import type { AttachmentInput } from '@shared/types'
import { useEffect } from 'react'
import { filesFolder, inOwnWorktree, toMake } from '@shared/worktrees'
import { api } from './api'
import { fileToAttachment } from './attachments'
import {
  addToDraft,
  draftAttachment,
  revokeUrls,
  useStore,
  type Draft,
  type DraftAttachment,
  type StoreState,
} from './store'

/**
 * Folders in the composer (shared/folders.ts). A folder is an attachment of its own, its file tree,
 * and each file ticked in it is another, named by its path in the folder. ⌘K → Attach folder…,
 * dropping one, or typing `@path` adds one; ⌘K and a drop open the picker (FolderPicker.tsx).
 */

/** An image's type from its name, so fileToAttachment treats it as one. */
const mediaTypeOf = (name: string): string => {
  const extension = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  const type = `image/${extension === 'jpg' ? 'jpeg' : extension}`
  return IMAGE_TYPES.includes(type) ? type : ''
}

/** A file main read, as a File for fileToAttachment, named by the last part of its path. */
export const toFile = (name: string, data: Uint8Array): File =>
  new File([data as BlobPart], name.slice(name.lastIndexOf('/') + 1), { type: mediaTypeOf(name) })

/** Adds a folder main listed to a chat's draft, with nothing ticked, and opens the picker on it if `pick`. */
export function addFolder(listing: FolderListing, chatId: string | null, { pick = false } = {}): void {
  const input: AttachmentInput = {
    kind: 'folder',
    name: listing.name,
    mediaType: 'text/plain',
    data: new TextEncoder().encode(listing.tree),
  }
  const item: DraftAttachment = { ...draftAttachment(input), folder: { listing, ticked: [] } }
  addToDraft(chatId, item)
  if (pick) useStore.getState().setFolderPicker({ draft: chatId ?? '', key: item.key })
}

/** ⌘K → Attach folder…: asks for a folder, adds it to the chat on screen and opens the picker. */
export async function chooseFolder(): Promise<void> {
  const chatId = useStore.getState().currentChatId
  const listing = await api.folders.choose(folderOf(chatId))
  if (listing) addFolder(listing, chatId, { pick: true })
}

/** The folder a chat's `@path`s start from (8.1): the one it's linked to, or a new chat's. */
export function folderOf(chatId: string | null): string | null {
  const { chats, draftFolder } = useStore.getState()
  return chatId ? (chats.find((c) => c.id === chatId)?.folder ?? null) : draftFolder
}

/**
 * Where a chat's files are (the new chat's draft for null): its own worktree once it's made, where
 * a harness works in it (15.1), else its folder. `@` paths, the `@` menu and Link code start there.
 */
export const filesOf = (chatId: string | null): string | null => filesIn(useStore.getState(), chatId)

const filesIn = (s: Pick<StoreState, 'chats' | 'draftFolder'>, chatId: string | null): string | null => {
  const chat = chatId ? s.chats.find((c) => c.id === chatId) : null
  return chat ? filesFolder(chat) : chatId ? null : s.draftFolder
}

/**
 * `filesOf`, kept up to date, for the `@` menu and Link code: while `making`, a worktree the chat
 * wants and hasn't made yet is made (`madeFilesOf`), and its folder comes in once it is.
 */
export function useFilesOf(chatId: string | null, making: boolean): string | null {
  const files = useStore((s) => filesIn(s, chatId))
  const wanted = useStore((s) => {
    const chat = chatId ? s.chats.find((c) => c.id === chatId) : null
    return !!chat && toMake(chat.worktree) && inOwnWorktree(chat)
  })
  useEffect(() => {
    if (making && wanted) void madeFilesOf(chatId)
  }, [making, wanted, chatId])
  return files
}

/**
 * `filesOf`, making the chat's own worktree first when it wants one not made yet: its first `@` or
 * Link code makes it, as its first send would. One that can't be made leaves the folder's files,
 * which are the same commit's; the reply that needs it says why it can't.
 */
export async function madeFilesOf(chatId: string | null): Promise<string | null> {
  const chat = chatId ? useStore.getState().chats.find((c) => c.id === chatId) : null
  if (!chat || !toMake(chat.worktree) || !inOwnWorktree(chat)) return filesOf(chatId)
  return api.chats.filesFolder(chat.id).catch(() => chat.folder)
}

/**
 * Attaches what's at a path you dropped or typed after `@`, from the chat's folder: a folder,
 * opening the picker if `pick`, or a file. Resolves to the name it attached as, or null when there's nothing there. Audio isn't
 * attached here: it comes back as a file, for the composer to transcribe with a chip saying so.
 */
export async function attachPath(
  path: string,
  chatId: string | null,
  { pick = false } = {},
): Promise<{ name: string } | { audio: File } | { video: { name: string; path: string } } | null> {
  const found = await api.folders.open(path, await madeFilesOf(chatId))
  if (!found) return null
  if ('folder' in found) {
    addFolder(found.folder, chatId, { pick })
    return { name: found.folder.name }
  }
  if ('video' in found) return { video: found.video }
  const file = toFile(found.file.name, found.file.data)
  if (audioType(file.name)) return { audio: file }
  const input = await fileToAttachment(file)
  const { path: full, at, size } = found.file
  addToDraft(chatId, { ...draftAttachment(input), source: { path: full, at, size } })
  return { name: input.name }
}

/**
 * What a draft sends: all of it but a file, folder or chat an `@` mention attached whose `@name` is
 * no longer in the text (composer-mentions.tsx), with the files ticked in it. It stays in the draft
 * meanwhile, so ⌘Z or typing the name again brings it back.
 */
export function sentAttachments({ text, attachments }: Pick<Draft, 'text' | 'attachments'>): DraftAttachment[] {
  const names = attachments.flatMap((a) => (a.mentioned ? [a.mentioned] : []))
  if (names.length === 0) return attachments
  const inText = new Set(splitMentions(text, names, mentionWriter(attachments)).flatMap((piece) => piece.mention ?? []))
  const dropped = new Set(attachments.filter((a) => a.mentioned && !inText.has(a.mentioned)).map((a) => a.key))
  return attachments.filter((a) => !dropped.has(a.key) && !(a.inFolder !== undefined && dropped.has(a.inFolder)))
}

/**
 * How a draft's mentions are written: a chat the `@` menu linked as `@Its title` (writtenWithChats),
 * and a skill as its `$name`, which is what it's mentioned as.
 */
export const mentionWriter = (attachments: DraftAttachment[]): ((name: string) => string) => {
  const skills = new Set(attachments.flatMap((a) => (a.mentioned && a.input.kind === 'skill' ? [a.mentioned] : [])))
  const others = writtenWithChats(
    new Set(attachments.flatMap((a) => (a.mentioned && a.input.chat ? [a.mentioned] : []))),
  )
  return (name) => (skills.has(name) ? name : others(name))
}

/**
 * Reads the files you ticked in a folder, as attachments named `folder/path`. One that can't be
 * read or attached is left out, with a toast saying why.
 */
export async function readTicked(
  listing: FolderListing,
  paths: string[],
): Promise<{ path: string; input: AttachmentInput; stamp: FileStamp }[]> {
  if (paths.length === 0) return []
  const read: { path: string; input: AttachmentInput; stamp: FileStamp }[] = []
  for (const result of await api.folders.read(listing.id, paths)) {
    if ('error' in result) {
      toast.error(result.error)
      continue
    }
    const name = `${listing.name}/${result.path}`
    try {
      const stamp = { at: result.at, size: result.size }
      read.push({ path: result.path, input: await fileToAttachment(toFile(name, result.data), name), stamp })
    } catch (error) {
      toast.error((error as Error).message)
    }
  }
  return read
}

/** Puts a folder's ticked files in its chat's draft, right after it, in place of the ones ticked before. */
export function setTicked(
  draft: string,
  key: number,
  read: { path: string; input: AttachmentInput; stamp: FileStamp }[],
): void {
  useStore.getState().updateDraft(draft || null, (d) => {
    const rest = d.attachments.filter((a) => a.inFolder !== key)
    const at = rest.findIndex((a) => a.key === key)
    const folder = rest[at]
    if (!folder?.folder) return d
    revokeUrls(d.attachments.filter((a) => a.inFolder === key))
    const folderId = folder.folder.listing.id
    const files = read.map((r) => ({
      ...draftAttachment(r.input),
      inFolder: key,
      source: { folderId, path: r.path, ...r.stamp },
    }))
    const ticked = { ...folder, folder: { ...folder.folder, ticked: read.map((r) => r.path) } }
    return { ...d, attachments: [...rest.slice(0, at), ticked, ...files, ...rest.slice(at + 1)] }
  })
}

/**
 * Attaches lines of a text file to a chat's draft (Link code, 8.3), from a path as an `@path` takes
 * one. Resolves to the attachment's name (`src/app.ts:30-40`), or null when there's no file there.
 */
export async function attachLines(
  path: string,
  range: LineRange,
  chatId: string | null,
): Promise<{ name: string } | null> {
  const code = await api.folders.code(path, await madeFilesOf(chatId))
  return code && addLines(code, range, chatId)
}

/**
 * Adds a file's lines, each with its number, as a text attachment named by its path and range.
 * A range past the end stops there; one that doesn't fit at all throws, saying why.
 */
export function addLines(
  code: { name: string; lines: string[] },
  range: LineRange,
  chatId: string | null,
): { name: string } {
  const fitted = fitRange(range, code.lines.length, code.name.split('/').pop()!)
  if ('error' in fitted) throw new Error(fitted.error)
  const name = `${code.name}:${rangeText(fitted)}`
  const data = new TextEncoder().encode(numberedLines(code.lines, fitted))
  addToDraft(chatId, draftAttachment({ kind: 'text', name, mediaType: 'text/plain', data }))
  return { name }
}

/**
 * Brings a chat's draft up to date with the files it came from, as sending does first (8.12): each
 * folder's tree is listed again, and each ticked or `@path` file that has changed since it was read
 * is read again, so the model gets it as it is now. Resolves to those that are gone (or can't be
 * read now), which stay in the draft as they were for the composer to say so.
 */
export async function freshenDraft(chatId: string | null): Promise<{ key: number; name: string }[]> {
  const { attachments } = useStore.getState().drafts[chatId ?? ''] ?? { attachments: [] }
  const sourced = attachments.filter((a) => a.source)
  const folders = attachments.filter((a) => a.folder)
  if (sourced.length === 0 && folders.length === 0) return []
  const [stamps, listings] = await Promise.all([
    sourced.length > 0
      ? api.folders.check(sourced.map(({ source }) => ({ folderId: source!.folderId, path: source!.path })))
      : [],
    Promise.all(folders.map((a) => api.folders.relist(a.folder!.listing.id).catch(() => null))),
  ])
  const gone: DraftAttachment[] = []
  // What changes in each, applied to the draft as it is once everything's read: you may have ticked
  // or removed something meanwhile.
  const fresh = new Map<number, (now: DraftAttachment) => DraftAttachment>()
  await Promise.all(
    sourced.map(async (a, i) => {
      const stamp = stamps[i]!
      if (stamp === 'gone') return void gone.push(a)
      if (stamp === 'unknown' || (stamp.at === a.source!.at && stamp.size === a.source!.size)) return
      try {
        const read = await readAgain(a)
        fresh.set(a.key, (now) => ({ ...now, ...read, input: { ...read.input, ...yourChoices(now) } }))
      } catch {
        gone.push(a)
      }
    }),
  )
  folders.forEach((a, i) => {
    const listing = listings[i]
    if (!listing) return
    const tree = new TextEncoder().encode(listing.tree)
    fresh.set(a.key, (now) =>
      now.folder ? { ...now, input: { ...now.input, data: tree }, folder: { ...now.folder, listing } } : now,
    )
  })
  if (fresh.size > 0) {
    useStore.getState().updateDraft(chatId, (d) => {
      revokeUrls(d.attachments.filter((a) => fresh.has(a.key) && !a.folder))
      return { ...d, attachments: d.attachments.map((a) => fresh.get(a.key)?.(a) ?? a) }
    })
  }
  return gone.map((a) => ({ key: a.key, name: a.input.name.slice(a.input.name.lastIndexOf('/') + 1) }))
}

/** What you chose about a file in the draft, which reading it again keeps: a PDF as text, an Office file without pictures. */
const yourChoices = (a: DraftAttachment): Pick<AttachmentInput, 'asText' | 'noPictures'> => ({
  asText: a.input.asText,
  ...(a.input.noPictures && { noPictures: true }),
})

/**
 * A ticked or `@path` file read again: what changes in its draft attachment, keeping its name and
 * your choices. One Pages, Numbers or Keynote exported (8.11) is read as the file it was exported
 * from, which is what changed; the export was of the file as it was.
 */
async function readAgain(a: DraftAttachment): Promise<Pick<DraftAttachment, 'input' | 'url' | 'source'>> {
  const { folderId, path } = a.source!
  const read = folderId !== undefined ? (await api.folders.read(folderId, [path]))[0] : await api.folders.open(path)
  const file = !read || 'video' in read ? null : 'file' in read ? read.file : 'data' in read ? read : null
  if (!file) throw new Error(`${path} can’t be read any more.`)
  const name = a.input.document?.from ?? a.input.name
  const input = { ...(await fileToAttachment(toFile(name, file.data), name)), ...yourChoices(a) }
  const { url } = draftAttachment(input)
  return { input, url, source: { ...a.source!, at: file.at, size: file.size } }
}

/** A draft without the attachments `keys` names, a ticked file's folder no longer listing it as ticked. */
export function dropAttachments(draft: Draft, keys: Set<number>): Draft {
  const dropped = draft.attachments.filter((a) => keys.has(a.key))
  revokeUrls(dropped)
  return {
    ...draft,
    attachments: draft.attachments.flatMap((a) => {
      if (keys.has(a.key)) return []
      if (!a.folder) return [a]
      const untick = new Set(dropped.filter((d) => d.inFolder === a.key).map((d) => d.source?.path))
      return [{ ...a, folder: { ...a.folder, ticked: a.folder.ticked.filter((path) => !untick.has(path)) } }]
    }),
  }
}
