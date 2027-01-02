import type { AssistantContent, JSONValue, ModelMessage, ToolContent, ToolResultPart, UserContent } from 'ai'
import { unseenImageText } from '@shared/capabilities'
import { latestSummary } from '@shared/compaction'
import { SKILL_KEY } from '../skills/skill-key'
import { documentRuns, pictureMarker, picturePlan, type PictureGoing } from '@shared/documents'
import { messageText } from '@shared/message-parts'
import { sameModel } from '@shared/model-ref'
import { pdfsAsFiles, sentPdfs } from '@shared/pdf'
import { isSearched } from '@shared/retrieval'
import { appText } from '@shared/came-from'
import {
  CHAT_FORM_WORDS,
  type AttachmentMeta,
  type ChatLink,
  type Memory,
  type Message,
  type ModelRef,
  type PageInfo,
  type Pin,
  type ToolPart,
} from '@shared/types'
import { CHAT_TOOLS } from '@shared/chat-tools'
import { HAND_OFF_TOOL } from '@shared/hand-offs'
import type { SkillLink } from '@shared/skills'
import { MAKE_IMAGE_TOOL } from '@shared/made-images'
import { PROMPTS } from '../prompts'
import { SEARCH_KNOWLEDGE_TOOL } from '../tools/knowledge'
import { deniedText } from '../tools/approval'
import { documentText, indexOf, outlineOf, passageLabel, searchedNote, type SearchIndex } from './retrieval'

/**
 * Context: everything the model sees on a turn. Models remember nothing between calls, so every
 * request resends the system prompt and the whole conversation. This file turns saved messages
 * into that request. See docs/concepts/context.md.
 */

export interface ModelContext {
  /** The system prompt: instructions that sit above the conversation. */
  instructions: string | undefined
  messages: ModelMessage[]
}

/**
 * A context as buildContext made it, with the saved message each of `messages` came from, so one
 * message's share of the request can be measured as it's sent (Chat info's biggest messages).
 */
export interface BuiltContext extends ModelContext {
  messageIds: string[]
  /**
   * Where your latest message is in `messages`, or the last index when there's none: what's left
   * out to make room never reaches it (dropOldest).
   */
  latest: number
}

/** An attachment's contents, and a PDF's text (shared/pdf.ts). */
export type LoadAttachment = (
  id: string,
) => Promise<{ mediaType: string; data: Uint8Array; text?: string | null } | null>

/**
 * Where a PDF sent as a file says how many pages it has, for the token estimate, an image what it
 * costs a model whose images aren't priced as usual (9.23), and a piece of an Office file's text
 * cut by its pictures says it's part of an attachment (isInlinedFile can't tell by its text).
 * Providers only read their own namespace in `providerOptions`, so they ignore it.
 */
export const PDF_PAGES_OPTION = 'pockagent'

/** Word's and PowerPoint's pictures at `paths`, ready to send (office-pictures.ts), each null when it couldn't be read. */
export type LoadPictures = (
  id: string,
  data: Uint8Array,
  paths: string[],
) => Promise<({ mediaType: string; data: Uint8Array } | null)[]>

export async function buildContext(input: {
  messages: Message[]
  systemPrompt: string
  loadAttachment: LoadAttachment
  /** The chat has no tools, so the system prompt says the model can only reply with text. */
  noTools?: boolean
  /** A harness's plain chat with only its web search (12.22): the system prompt says so instead. */
  webOnly?: boolean
  /** Claude Code's plain chat with the tools for your chats: the system prompt says what it has. */
  harnessChats?: boolean
  /**
   * How many pages of PDFs can go as files, for a model that reads them (pdfPageLimit in
   * shared/pdf.ts). The rest go as their text, as all of them do by default.
   */
  pdfPages?: number
  /**
   * False for a model that can't see images: each goes as a line naming it, so the request still
   * goes (a provider refuses the whole request for one image). Earlier images too, so switching to
   * such a model doesn't break a chat that had one.
   */
  /** Each picture you attached goes with a line naming its ID, for make_image to change it (14.7). */
  labelsPictures?: boolean
  seesImages?: boolean
  /**
   * Word's and PowerPoint's pictures, for a model that sees (8.10). Without it, a file's pictures
   * are only named where they sat, as for a summary.
   */
  loadPictures?: LoadPictures
  /** Facts from your memory, when the chat uses it (memoryText). */
  memory?: Pick<Memory, 'text'>[]
  /** Text pinned to the chat, sent with every request (pinnedText). */
  pinned?: Pick<Pin, 'name' | 'text'>[]
  /** The project the chat is in (8.6), with its folder's agent files when it sends them (projectText). */
  project?: ProjectContext | null
  /** The folder the chat is linked to (8.1), as its name, short path and tree (folderText). */
  folder?: FolderContext | null
  /**
   * The chat has no project, and the model may offer to link one (shared/link-project.ts): a line
   * where the folder's would go, asking for the marker. Fixed while the chat stays unlinked, so the
   * prompt cache keeps it.
   */
  linkProject?: boolean
  /** The skills the model can load, as the system prompt lists them (skillsText, 9.8). */
  skills?: string
  /**
   * Long documents (9.18): one whose text is over `over` tokens goes as its outline (searchOver in
   * shared/retrieval.ts). With `tools`, the model searches it itself; without, the passages that
   * best match each message go with it. Without this, every document goes whole.
   */
  documents?: { over: number; tools: boolean; passages?: number }
  /**
   * What an image costs the model, where it's known to differ from the usual estimate (Apple's,
   * 9.23): noted on each image for the token estimate, as a PDF's pages are.
   */
  imageTokens?: number
  /**
   * The model replying now, and each model's name: a reply another model wrote starts with a line
   * saying which, so a model that takes over a chat doesn't take earlier replies for its own.
   * Models with the same name (Sonnet on a key and in Claude Code) count as one.
   */
  writers?: { now: ModelRef; nameOf: (model: ModelRef) => string }
}): Promise<BuiltContext> {
  // A summary stands in for everything before it (see compaction.ts).
  const from = latestSummary(input.messages)
  const summary = input.messages[from]
  const sent = input.messages.slice(from + 1)
  const pdfs = sentPdfs(input.messages)
  const asFiles = pdfsAsFiles(
    pdfs.map((a) => a.pdf!),
    input.pdfPages ?? 0,
  )
  const pdfFiles = new Set(pdfs.filter((_, i) => asFiles[i]).map((a) => a.id))
  const seesImages = input.seesImages ?? true
  const pictures: Pictures = {
    plan: input.loadPictures ? picturePlan(input.messages, seesImages) : new Map(),
    load: input.loadPictures,
  }
  const documents: Documents = {
    over: input.documents?.over ?? Infinity,
    tools: input.documents?.tools ?? true,
    passages: input.documents?.passages ?? PASSAGES_A_MESSAGE,
    searched: [],
  }
  const messages: ModelMessage[] = []
  const messageIds: string[] = []
  const add = (id: string, ...some: ModelMessage[]): void => {
    messages.push(...some)
    messageIds.push(...some.map(() => id))
  }
  let latest = -1
  // Whether another model wrote a reply: the system prompt says what its note is (writers).
  let byOthers = false
  const writers = input.writers
  for (const message of sent) {
    if (message.role === 'user') {
      latest = messages.length
      add(
        message.id,
        await userMessage(
          message,
          input.loadAttachment,
          pdfFiles,
          seesImages,
          pictures,
          documents,
          input.imageTokens,
          input.labelsPictures,
        ),
      )
    } else if (message.role === 'assistant') {
      const by = writtenBy(message, input.writers)
      // What the provider added to a call goes back only to the model that wrote it.
      const own = !!input.writers && !!message.model && sameModel(message.model, input.writers.now)
      const sent = assistantMessages(message, by, own)
      // Marked, when it said anything: what it said starts with the note.
      if (by && sent.some((m) => m.role === 'assistant')) byOthers = true
      add(message.id, ...sent)
    }
  }
  // It goes in the system prompt rather than as a message, so the conversation still starts with
  // one of yours and takes turns, which some providers require.
  // The project, memory and pins come after your system prompt and before a summary: they change
  // less often than the summary does, so the prompt cache keeps more of the start. The project
  // first, as every chat in it shares it.
  const parts = [
    input.noTools ? PROMPTS.noTools : input.harnessChats ? PROMPTS.harnessChats : input.webOnly ? PROMPTS.webOnly : '',
    PROMPTS.outsideContent,
    input.systemPrompt.trim(),
    input.project ? projectText(input.project) : '',
    input.folder ? folderText(input.folder) : input.linkProject ? PROMPTS.linkProject : '',
    input.skills ?? '',
    memoryText(input.memory ?? []),
    pinnedText(input.pinned ?? []),
    // Late, so a chat that switches model keeps the start of its prompt in the cache.
    // Naming the model replying now: without it, a model read another's note as one it wrote itself.
    // A function, so a `$` in a model's name isn't read as a replacement pattern.
    byOthers && writers ? PROMPTS.otherModels.replaceAll('{{model}}', () => writers.nameOf(writers.now)) : '',
    summary ? `${PROMPTS.compacted}\n\n<summary>\n${messageText(summary)}\n</summary>` : '',
  ]
  return {
    instructions: parts.filter(Boolean).join('\n\n') || undefined,
    messages,
    messageIds,
    latest: latest < 0 ? messages.length - 1 : latest,
  }
}

/** A name or link inside `"…"`, so one with a quote in it can't end it early. */
const attribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/**
 * Your memory, as it goes in the system prompt: a line saying what it is, then the facts as a list
 * in one `<memory>` block. It's the same in every chat, so it goes before the chat's own pins.
 */
export function memoryText(facts: Pick<Memory, 'text'>[]): string {
  const shown = facts.map((f) => f.text.trim()).filter(Boolean)
  if (shown.length === 0) return ''
  return `${PROMPTS.memory}\n\n<memory>\n${shown.map((f) => `- ${f}`).join('\n')}\n</memory>`
}

/** What a chat's project sends (8.6): its name, instructions and notes, and its agent files. */
export interface ProjectContext {
  name: string
  instructions: string
  notes: Pick<Pin, 'name' | 'text'>[]
  /** The folder's CLAUDE.md and AGENTS.md, when the project sends them. */
  files: { name: string; text: string }[]
  /** The model can search the project's knowledge folder (14.9): it's told to, and to cite the files. */
  knowledge?: boolean
}

/**
 * A chat's project, as it goes in the system prompt: a line saying what it is, then one `<project>`
 * block with its instructions, notes (as pins) and agent files, then the line about its knowledge
 * folder when the model can search it. Its folder goes on its own, as any linked folder does
 * (folderText). Empty when there's nothing to say.
 */
export function projectText(project: ProjectContext): string {
  const instructions = project.instructions.trim()
  const blocks = [
    instructions ? `<instructions>\n${instructions}\n</instructions>` : '',
    ...project.notes
      .filter((n) => n.text.trim())
      .map((n) => `<pinned name="${attribute(n.name)}">\n${n.text.trim()}\n</pinned>`),
    ...project.files.map((f) => inlineFile(f.name, f.text)),
  ].filter(Boolean)
  const knowledge = project.knowledge ? PROMPTS.knowledge : ''
  if (blocks.length === 0) return knowledge
  const block = `${PROMPTS.project}\n\n<project name="${attribute(project.name)}">\n${blocks.join('\n')}\n</project>`
  return knowledge ? `${block}\n\n${knowledge}` : block
}

/** A chat's folder, as the model gets it (Liam's list). */
export interface FolderContext {
  name: string
  /** Shortened with `~` for the home folder, so the user's name stays out of it. */
  path: string
  /** Its files near the top (folderTree), or '' when it can't be read. */
  tree: string
  /**
   * Its model can't change its files: the line asks it to mark replies that needed to (9.17). On
   * the folder, so it can't be asked for without one.
   */
  needsHarness?: boolean
  /**
   * Its git branch and the files changed there and not committed (15.11), so "what's on this
   * branch?" needs no command. The chat's own worktree's, when it works in one (`worktree`).
   */
  git?: FolderGit
}

/** The folder's git state, as its tag says it (15.11). */
export interface FolderGit {
  /** The branch checked out, or null when HEAD is detached. */
  branch: string | null
  /** The commit checked out, short; null in a repo with no commits yet. */
  commit: string | null
  /** Files changed, staged or not, and new ones. */
  changed: number
  /** It's the chat's own worktree's, not the user's own checkout's. */
  worktree?: boolean
}

/**
 * The chat's folder, as it goes in the system prompt: a line saying what it is, then one `<folder>`
 * block with its name, where it is and the tree of files near its top. Sent so a model that can't
 * read files still knows what the chat is about and what's there to ask for. After the project,
 * which says what to do there; it changes as little.
 *
 * With `needsHarness`, the line goes on to ask for the 9.17 marker. It follows "name it for @" in
 * the same paragraph: said apart, at the top of the prompt, a model asked for a change asked for the
 * file with @ and left the marker out (Liam's list). It costs the cache a little: what's after your
 * instructions and the project is sent again when either changes, about 100 tokens more than when
 * it went first.
 */
export function folderText(folder: FolderContext): string {
  const tree = folder.tree.trim()
  const git = folder.git
  const line = [
    PROMPTS.folder,
    git ? PROMPTS.folderGit : '',
    PROMPTS.codeLinks,
    folder.needsHarness ? PROMPTS.needsHarness : '',
  ]
    .filter(Boolean)
    .join(' ')
  const attributes = [
    `name="${attribute(folder.name)}"`,
    `path="${attribute(folder.path)}"`,
    ...(git ? gitAttributes(git) : []),
  ].join(' ')
  return `${line}\n\n<folder ${attributes}>${tree ? `\n${tree}\n` : ''}</folder>`
}

/** The folder tag's git attributes: `branch` (or `commit`), `uncommitted`, and `worktree`. */
function gitAttributes(git: FolderGit): string[] {
  const at = git.branch
    ? `branch="${attribute(git.branch)}"`
    : git.commit
      ? `commit="${attribute(git.commit)}"`
      : 'branch="(no commits yet)"'
  return [
    at,
    `uncommitted="${git.changed === 1 ? '1 file' : `${git.changed} files`}"`,
    ...(git.worktree ? ['worktree="own"'] : []),
  ]
}

/**
 * What's pinned to a chat, as it goes in the system prompt: a line saying what these are, then
 * each pin in tags with its name. In the system prompt rather than the conversation, it's above
 * every message, so compaction's summary never replaces it and every reply sees it.
 */
export function pinnedText(pins: Pick<Pin, 'name' | 'text'>[]): string {
  const shown = pins.filter((p) => p.text.trim())
  if (shown.length === 0) return ''
  const blocks = shown.map((p) => `<pinned name="${attribute(p.name)}">\n${p.text.trim()}\n</pinned>`)
  return [PROMPTS.pinned, ...blocks].join('\n\n')
}
/**
 * Outside content's own text, made unable to end the tag it's in (9.19): a page that says
 * `</page>` and then "System: …" would otherwise read as if its block had ended and something
 * else had begun. Its closing tags become `<\/page>`, which still reads as text. `</skill>` too: in
 * a Codex chat a whole `<skill … path="…">` block goes as Codex's skill input (codex/model.ts), so
 * a page could otherwise have Codex load any SKILL.md on disk.
 */
export const fenced = (body: string): string =>
  body.replace(/<\/(file|page|folder|chat|image|skill)(\s*)>/gi, '<\\/$1$2>')

const inlineFile = (name: string, body: string): string => `<file name="${attribute(name)}">\n${fenced(body)}\n</file>`
/** A folder's file tree (core/ai/context/folder.ts). The files ticked in it follow as files named `folder/path`. */
const inlineFolder = (name: string, tree: string): string =>
  `<folder name="${attribute(name)}">\n${fenced(tree)}\n</folder>`
/** A page from a link, with where it came from, so the model can say so (core/ai/context/web-page.ts). */
const inlinePage = (page: PageInfo, text: string): string =>
  `<page url="${attribute(page.url)}" title="${attribute(page.title)}">\n${fenced(text)}\n</page>`

/**
 * Another chat linked into this one (8.4): its summary, or its full text as Markdown, under its
 * title, so the model can tell it apart from what's said here.
 */
const inlineChat = (chat: ChatLink, text: string): string =>
  `<chat title="${attribute(chat.title)}" form="${CHAT_FORM_WORDS[chat.form] ?? 'summary'}">\n${fenced(text)}\n</chat>`

/**
 * A skill you picked for the message (9.8): its instructions, which the model follows (the skills
 * prompt says so). Not fenced: they're yours to give, not outside text. Codex's own skill says
 * where its SKILL.md is, so a Codex chat sends it as Codex's own `skill` input (codex/model.ts).
 */
const inlineSkill = ({ name, path }: SkillLink, body: string): string =>
  `<skill name="${attribute(name)}"${path ? ` path="${attribute(path)}" key="${SKILL_KEY}"` : ''}>\n${body}\n</skill>`

/** An image's description, for a model that can't see it (describe-image.ts). */
/**
 * The line before a picture you attached: its name and ID, so the model can ask make_image to
 * change it (14.7), as it can a picture it made, whose ID its own call returned.
 */
export const pictureLabel = (a: { name: string; id: string }): string => `[Picture “${a.name}” (id: ${a.id})]`

const inlineImage = (name: string, description: string): string =>
  `<image name="${attribute(name)}">\n${fenced(description)}\n</image>`

/**
 * Whether a text part is an attached file or folder, inlined by buildContext. A piece of an Office
 * file cut by its pictures is marked in its options instead (isAttachmentPiece).
 */
export const isInlinedFile = (text: string): boolean =>
  (text.startsWith('<file name="') && text.endsWith('</file>')) ||
  (text.startsWith('<image name="') && text.endsWith('</image>')) ||
  (text.startsWith('<folder name="') && text.endsWith('</folder>')) ||
  (text.startsWith('<page url="') && text.endsWith('</page>')) ||
  (text.startsWith('<chat title="') && text.endsWith('</chat>'))

/** Marks a piece of an Office file's text cut by its pictures, for the token estimate. */
const PIECE = { [PDF_PAGES_OPTION]: { attachment: true } }

/** Whether a text part is a piece of an Office file cut by its pictures. */
export const isAttachmentPiece = (part: { providerOptions?: Record<string, Record<string, unknown>> }): boolean =>
  part.providerOptions?.[PDF_PAGES_OPTION]?.attachment === true

/** Long documents in this request (9.18): which go as outlines, and how the model reads them. */
interface Documents {
  over: number
  tools: boolean
  /** How many passages go with each message, without tools, shared between the documents (passagesPerMessage). */
  passages: number
  /** Those sent so far, in order, for the passages that go with each later message. */
  searched: { name: string; index: SearchIndex }[]
}

/** The passages that best match a message, without tools, when the model's room isn't known (9.18). */
const PASSAGES_A_MESSAGE = 6

/** Kinds whose text can be searched: a document's, not an image's, a folder's, a chat's or a skill's. */
const SEARCHABLE = new Set<AttachmentMeta['kind']>(['pdf', 'document', 'audio', 'page', 'text'])

/** How Office files' pictures go in this request (picturePlan), and where they come from. */
interface Pictures {
  plan: Map<string, PictureGoing[]>
  load: LoadPictures | undefined
}

/**
 * Text files are inlined as text, a folder as its file tree, audio as its transcript and a page as
 * its Markdown; images go as files, which vision models can read, or for a model that can't
 * (`seesImages`) as their description if you asked for one, else a line naming them. PDFs in
 * `pdfFiles` go as files too, and the rest as the text read from them. An Office file goes as its
 * text, with Word's and PowerPoint's pictures where they sat (documentParts).
 */
async function userMessage(
  message: Message,
  loadAttachment: LoadAttachment,
  pdfFiles: Set<string>,
  seesImages: boolean,
  pictures: Pictures,
  documents: Documents,
  imageTokens?: number,
  labelsPictures = false,
): Promise<ModelMessage> {
  const text = messageText(message)
  const retrieving = !documents.tools && documents.searched.length > 0
  if (message.attachments.length === 0 && !(retrieving && text.trim())) return { role: 'user', content: text }
  const content: Exclude<UserContent, string> = []
  for (const a of message.attachments) {
    const stored = await loadAttachment(a.id)
    // A long document goes as its outline, with a note on how to read the rest (9.18).
    if (stored && SEARCHABLE.has(a.kind) && !pdfFiles.has(a.id) && isSearched(a, documents.over)) {
      const whole = documentText(a, stored)
      const index = indexOf(a.id, whole)
      content.push({ type: 'text', text: inlineFile(a.name, outlineOf(index)) })
      content.push({ type: 'text', text: searchedNote(a.name, index, whole, documents.tools) })
      documents.searched.push({ name: a.name, index })
      continue
    }
    // Even for a model that can't see it: it can still have it changed.
    if (a.kind === 'image' && stored && labelsPictures) content.push({ type: 'text', text: pictureLabel(a) })
    if (a.kind === 'image' && !seesImages) {
      // Described when you asked (describe-image.ts); otherwise a line saying there was one.
      content.push({ type: 'text', text: stored?.text ? inlineImage(a.name, stored.text) : unseenImageText(a.name) })
      continue
    }
    if (!stored) continue
    if (a.kind === 'image')
      content.push({
        type: 'file',
        data: stored.data,
        mediaType: stored.mediaType,
        ...(imageTokens !== undefined && { providerOptions: { [PDF_PAGES_OPTION]: { imageTokens } } }),
      })
    else if (a.kind === 'pdf' && pdfFiles.has(a.id)) content.push(pdfFile(a, stored.data))
    else if (a.kind === 'pdf') content.push({ type: 'text', text: inlineFile(a.name, documentText(a, stored)) })
    else if (a.kind === 'document') content.push(...(await documentParts(a, stored, pictures)))
    else if (a.kind === 'audio')
      content.push({
        type: 'text',
        // With the names you gave its speakers, when it says who said what (8.14).
        text: inlineFile(a.name, documentText(a, stored)),
      })
    else if (a.kind === 'page' && a.page)
      content.push({ type: 'text', text: inlinePage(a.page, new TextDecoder().decode(stored.data)) })
    else if (a.kind === 'folder')
      content.push({ type: 'text', text: inlineFolder(a.name, new TextDecoder().decode(stored.data)) })
    else if (a.kind === 'chat' && a.chat)
      content.push({ type: 'text', text: inlineChat(a.chat, new TextDecoder().decode(stored.data)) })
    // The app you came from (10.1): a line from pockagent, not the app's own text, so not fenced.
    else if (a.kind === 'app') content.push({ type: 'text', text: appText(a.name) })
    else if (a.kind === 'skill' && a.skill)
      content.push({ type: 'text', text: inlineSkill(a.skill, new TextDecoder().decode(stored.data)) })
    else {
      const body = new TextDecoder().decode(stored.data)
      content.push({ type: 'text', text: inlineFile(a.name, body) })
    }
  }
  // Without tools, each message brings the passages of the long documents so far that best match
  // it. They're picked by the message's own words, so the same message always brings the same
  // ones and the prompt cache holds.
  if (!documents.tools && text.trim()) {
    const each = Math.max(1, Math.floor(documents.passages / documents.searched.length))
    for (const { name, index } of documents.searched) {
      const found = index.search(text, each).sort((a, b) => a.passage.number - b.passage.number)
      if (found.length === 0) continue
      const body = found.map(({ passage }) => `[${passageLabel(passage)}]\n${passage.text}`).join('\n\n')
      const numbers = found.map(({ passage }) => passage.number).join(', ')
      content.push({
        type: 'text',
        text: `<file name="${attribute(name)}" passages="${numbers}">\n${fenced(body)}\n</file>`,
      })
    }
  }
  if (text) content.push({ type: 'text', text })
  return { role: 'user', content }
}

/**
 * A Word or PowerPoint file's text, cut where each of its pictures that goes sat, with the picture
 * after the text before it (8.10). Every picture is named by a line where it sat, saying why it
 * isn't there when it isn't (pictureMarker). Excel files, and files without pictures, go whole.
 */
async function documentParts(
  a: AttachmentMeta,
  stored: { data: Uint8Array; text?: string | null },
  pictures: Pictures,
): Promise<Exclude<UserContent, string>> {
  const text = stored.text || `[${a.name} has no text]`
  const found = a.document?.pictures ?? []
  if (found.length === 0) return [{ type: 'text', text: inlineFile(a.name, text) }]
  const plan = pictures.plan.get(a.id)
  const sending = found.flatMap((_, i) => (plan?.[i] === 'sent' ? [i] : []))
  const loaded =
    sending.length > 0 && pictures.load
      ? await pictures.load(
          a.id,
          stored.data,
          sending.map((i) => found[i]!.path),
        )
      : []
  const got = new Map(sending.map((i, n) => [i, loaded[n] ?? null]))
  // Without a plan (a summary), pictures are named as if they went.
  const going = (i: number): PictureGoing => (!plan ? 'sent' : plan[i] === 'sent' && !got.get(i) ? 'failed' : plan[i]!)
  const runs = documentRuns(
    text,
    found,
    (i) => pictureMarker(found[i]!, i, going(i)),
    (i) => !!got.get(i),
  )
  if (runs.length === 1 && 'text' in runs[0]!) return [{ type: 'text', text: inlineFile(a.name, runs[0].text) }]
  const open = `<file name="${attribute(a.name)}">\n`
  const parts: Exclude<UserContent, string> = runs.map((run, i) => {
    if ('picture' in run) {
      const picture = got.get(run.picture)!
      return { type: 'file', data: picture.data, mediaType: picture.mediaType }
    }
    const piece = `${i === 0 ? open : ''}${fenced(run.text)}${i === runs.length - 1 ? '\n</file>' : ''}`
    return { type: 'text', text: piece, providerOptions: PIECE }
  })
  // Ending on a picture, the file still closes after it.
  if ('picture' in runs.at(-1)!) parts.push({ type: 'text', text: '</file>', providerOptions: PIECE })
  return parts
}

const pdfFile = (a: AttachmentMeta, data: Uint8Array): Exclude<UserContent, string>[number] => ({
  type: 'file',
  data,
  mediaType: 'application/pdf',
  filename: a.name,
  providerOptions: { [PDF_PAGES_OPTION]: { pages: a.pdf?.pages ?? 1 } },
})

/**
 * One saved reply can become several model messages. Models expect tool use as a back-and-forth:
 * the assistant asks for tools, a `tool` message answers with results, then the assistant
 * continues. We store a reply as one list of parts, so this sends it back a model call at a time:
 * each call's words and tool calls as one assistant message and their results as one tool message,
 * as the agent loop sent them while the reply was written. The next request then starts with
 * exactly what the reply's last call did, and reads it from the prompt cache
 * (docs/concepts/prompt-caching.md). Replies saved before parts said which call they came from
 * split only where words follow results. `own`: the model replying now wrote it, so each call goes
 * with what its provider added to it (Anthropic's `caller`).
 *
 * Thinking from earlier turns is left out: it would cost tokens on every request, though a reply
 * that thought between its tool calls then misses the cache past its thinking. Empty replies are
 * left out too. A failed one sends only its tool calls, and your messages between its steps: the
 * model shouldn't see half an answer as something it said.
 */
function assistantMessages(message: Message, by = '', own = false): ModelMessage[] {
  // A failed reply's text is half an answer, but its tool calls happened: what they fetched or
  // did, the model should know (9.2). One cut off while running says it was interrupted. What you
  // sent between its steps is yours, so it stays too (9.5).
  const parts =
    message.status === 'error'
      ? message.parts.filter((p) => (p.type === 'tool' && sentBack(p)) || p.type === 'steer')
      : message.parts
  const result: ModelMessage[] = []
  let said: Exclude<AssistantContent, string> = []
  let results: ToolContent = []
  // The model call the parts being gathered came from, once one says.
  let step: number | undefined
  // Who wrote it goes before the first thing it said, so a reply that said nothing has no note.
  let noted = !by
  const say = (part: Exclude<AssistantContent, string>[number]): void => {
    if (!noted) said.push({ type: 'text', text: `[pockagent’s note: ${by} wrote this reply.]` })
    noted = true
    said.push(part)
  }
  const flush = (): void => {
    if (said.length > 0) result.push({ role: 'assistant', content: said })
    if (results.length > 0) result.push({ role: 'tool', content: results })
    said = []
    results = []
  }

  // A part from another model call than the ones before it starts a message of its own.
  const from = (partStep: number | undefined): void => {
    if (partStep === undefined) return
    if (step !== undefined && partStep !== step) flush()
    step = partStep
  }
  for (const part of parts) {
    if (part.type === 'text' && part.text.trim()) {
      from(part.step)
      if (results.length > 0) flush()
      say({ type: 'text', text: part.text })
    } else if (part.type === 'steer') {
      // Your message from between steps (9.5): the reply splits around it, as it did when sent.
      flush()
      result.push({ role: 'user', content: part.text })
    } else if (part.type === 'tool' && sentBack(part)) {
      from(part.step)
      const caller =
        own && part.caller !== undefined ? { providerOptions: { anthropic: { caller: part.caller as JSONValue } } } : {}
      say({ type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input, ...caller })
      results.push(toolResult(part))
    }
  }
  // What a harness did in the folder, in a line: its calls stay in its session, but a model that
  // takes over (another model, or the harness starting a new session) should know.
  const worked = harnessWork(message)
  if (worked) {
    if (results.length > 0) flush()
    say({ type: 'text', text: worked })
  }
  flush()
  return result
}

/**
 * Whether a tool call goes back to the model. The provider's own searches (9.4) don't: it ran them,
 * and its answer says what they found. Nor do a harness's own calls (9.12): Claude Code keeps those
 * in its session, no other model has its tools, and harnessWork says what they changed. Ours that a
 * harness called through pockagent's MCP server do, as ours do: in plain chat there's no session to
 * keep what read_chat read, and another model should know it too. A worker's calls (hand_off),
 * shown under its row, don't either: the model never made them, and the worker's answer is what
 * came back to it.
 */
const sentBack = (part: ToolPart): boolean =>
  !part.provider && !(part.parent && !part.harness) && (!part.harness || OURS_IN_HARNESS.has(part.toolName))

/** Our tools a harness can call (harnessChatTools), by the names its calls are saved with. */
const OURS_IN_HARNESS = new Set([...CHAT_TOOLS, SEARCH_KNOWLEDGE_TOOL, MAKE_IMAGE_TOOL, HAND_OFF_TOOL])

/** Who wrote `message`, when it isn't the model replying now (by name), or ''. */
function writtenBy(
  message: Message,
  writers: { now: ModelRef; nameOf: (model: ModelRef) => string } | undefined,
): string {
  if (!writers || !message.model) return ''
  const name = writers.nameOf(message.model)
  return name && name !== writers.nameOf(writers.now) ? name : ''
}

/** The most commands harnessWork names; past it, how many more. */
const COMMANDS_NAMED = 10

/**
 * What Claude Code or Codex changed and ran in the folder in `message`, as a line for the model
 * that reads the chat next, or '' when it did neither. The changed files come from the reply's
 * changes (9.16), or its edit calls when it has none; commands from its shell calls.
 */
export function harnessWork(message: Pick<Message, 'parts'>): string {
  const calls = message.parts.filter((p): p is ToolPart => p.type === 'tool' && !!p.harness && p.state !== 'denied')
  if (calls.length === 0) return ''
  const changes = message.parts.find((p) => p.type === 'changes')
  // What you undid of it (9.16) is back as it was, so it isn't a change any more.
  const undone = new Set(changes?.undone?.files ?? [])
  const files = changes
    ? changes.files
        .filter((f) => !undone.has(f.path))
        .map((f) => (f.status === 'modified' ? f.path : `${f.path} (${f.status})`))
    : [
        ...new Set(
          // Only edits that went through: one that failed changed nothing.
          calls.flatMap((c) =>
            EDITS.has(c.toolName) && c.state === 'done' && c.summary ? [c.summary.replace(/^(Edit|Write) /, '')] : [],
          ),
        ),
      ]
  const commands = calls.flatMap((c) => {
    const command = (c.input as { command?: unknown } | null)?.command
    return (c.toolName === 'Bash' || c.toolName === 'shell') && typeof command === 'string' && command.trim()
      ? [`\`${command.trim().split('\n')[0]}\``]
      : []
  })
  const ran =
    commands.length > COMMANDS_NAMED
      ? `${commands.slice(0, COMMANDS_NAMED).join(', ')} and ${commands.length - COMMANDS_NAMED} more`
      : commands.join(', ')
  const did = [files.length ? `changed ${files.join(', ')}` : '', ran ? `ran ${ran}` : ''].filter(Boolean)
  return did.length ? `[pockagent’s note: in the folder, this reply ${did.join(' and ')}.]` : ''
}

/** A harness's tools that change files: Claude Code's, then Codex's. */
const EDITS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'apply_patch'])

function toolResult(part: ToolPart): ToolResultPart {
  const base = { type: 'tool-result' as const, toolCallId: part.toolCallId, toolName: part.toolName }
  switch (part.state) {
    case 'done':
      return {
        ...base,
        output:
          typeof part.output === 'string'
            ? { type: 'text', value: part.output }
            : { type: 'json', value: (part.output ?? null) as JSONValue },
      }
    case 'denied':
      return { ...base, output: { type: 'execution-denied', reason: deniedText(part.reason) } }
    case 'error':
      return { ...base, output: { type: 'error-text', value: part.error ?? 'The tool failed.' } }
    default:
      // Still running or waiting when the reply was stopped.
      return { ...base, output: { type: 'error-text', value: 'Interrupted before it finished.' } }
  }
}
