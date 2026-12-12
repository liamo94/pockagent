import { toast } from 'sonner'
import { audioType } from '@shared/audio'
import type { FolderListing } from '@shared/folders'
import { fitRange, numberedLines, rangeText, type LineRange } from '@shared/linked-lines'
import type { AttachmentInput } from '@shared/types'
import { api } from './api'
import { fileToAttachment, IMAGE_TYPES } from './attachments'
import { addToDraft, draftAttachment, revokeUrls, useStore, type DraftAttachment } from './store'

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
  const listing = await api.folders.choose()
  if (listing) addFolder(listing, chatId, { pick: true })
}

/** The folder a chat's `@path`s start from (8.1): the one it's linked to, or a new chat's. */
export function folderOf(chatId: string | null): string | null {
  const { chats, draftFolder } = useStore.getState()
  return chatId ? (chats.find((c) => c.id === chatId)?.folder ?? null) : draftFolder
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
): Promise<{ name: string } | { audio: File } | null> {
  const found = await api.folders.open(path, folderOf(chatId))
  if (!found) return null
  if ('folder' in found) {
    addFolder(found.folder, chatId, { pick })
    return { name: found.folder.name }
  }
  const file = toFile(found.file.name, found.file.data)
  if (audioType(file.name)) return { audio: file }
  const input = await fileToAttachment(file)
  addToDraft(chatId, draftAttachment(input))
  return { name: input.name }
}

/**
 * Reads the files you ticked in a folder, as attachments named `folder/path`. One that can't be
 * read or attached is left out, with a toast saying why.
 */
export async function readTicked(
  listing: FolderListing,
  paths: string[],
): Promise<{ path: string; input: AttachmentInput }[]> {
  if (paths.length === 0) return []
  const read: { path: string; input: AttachmentInput }[] = []
  for (const result of await api.folders.read(listing.id, paths)) {
    if ('error' in result) {
      toast.error(result.error)
      continue
    }
    const name = `${listing.name}/${result.path}`
    try {
      read.push({ path: result.path, input: await fileToAttachment(toFile(name, result.data), name) })
    } catch (error) {
      toast.error((error as Error).message)
    }
  }
  return read
}

/** Puts a folder's ticked files in its chat's draft, right after it, in place of the ones ticked before. */
export function setTicked(draft: string, key: number, read: { path: string; input: AttachmentInput }[]): void {
  useStore.getState().updateDraft(draft || null, (d) => {
    const rest = d.attachments.filter((a) => a.inFolder !== key)
    const at = rest.findIndex((a) => a.key === key)
    const folder = rest[at]
    if (!folder?.folder) return d
    revokeUrls(d.attachments.filter((a) => a.inFolder === key))
    const files = read.map((r) => ({ ...draftAttachment(r.input), inFolder: key }))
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
  const code = await api.folders.code(path, folderOf(chatId))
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
