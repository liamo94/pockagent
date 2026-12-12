import type { AssistantContent, JSONValue, ModelMessage, ToolContent, ToolResultPart, UserContent } from 'ai'
import { unseenImageText } from '@shared/capabilities'
import { latestSummary } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import { noPdfText, pdfsAsFiles, sentPdfs } from '@shared/pdf'
import type { AttachmentMeta, ChatLink, Memory, Message, PageInfo, Pin, ToolPart } from '@shared/types'
import { PROMPTS } from '../prompts'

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
}

/** An attachment's contents, and a PDF's text (shared/pdf.ts). */
export type LoadAttachment = (
  id: string,
) => Promise<{ mediaType: string; data: Uint8Array; text?: string | null } | null>

/**
 * Where a PDF sent as a file says how many pages it has, for the token estimate. Providers only
 * read their own namespace in `providerOptions`, so they ignore it.
 */
export const PDF_PAGES_OPTION = 'pockagent'

export async function buildContext(input: {
  messages: Message[]
  systemPrompt: string
  loadAttachment: LoadAttachment
  /** The chat has no tools, so the system prompt says the model can only reply with text. */
  noTools?: boolean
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
  seesImages?: boolean
  /** Facts from your memory, when the chat uses it (memoryText). */
  memory?: Pick<Memory, 'text'>[]
  /** Text pinned to the chat, sent with every request (pinnedText). */
  pinned?: Pick<Pin, 'name' | 'text'>[]
  /** The project the chat is in (8.6), with its folder's agent files when it sends them (projectText). */
  project?: ProjectContext | null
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
  const messages: ModelMessage[] = []
  const messageIds: string[] = []
  const add = (id: string, ...some: ModelMessage[]): void => {
    messages.push(...some)
    messageIds.push(...some.map(() => id))
  }
  for (const message of sent) {
    if (message.role === 'user')
      add(message.id, await userMessage(message, input.loadAttachment, pdfFiles, input.seesImages ?? true))
    else if (message.role === 'assistant' && message.status !== 'error') add(message.id, ...assistantMessages(message))
  }
  // It goes in the system prompt rather than as a message, so the conversation still starts with
  // one of yours and takes turns, which some providers require.
  // The project, memory and pins come after your system prompt and before a summary: they change
  // less often than the summary does, so the prompt cache keeps more of the start. The project
  // first, as every chat in it shares it.
  const parts = [
    input.noTools ? PROMPTS.noTools : '',
    input.systemPrompt.trim(),
    input.project ? projectText(input.project) : '',
    memoryText(input.memory ?? []),
    pinnedText(input.pinned ?? []),
    summary ? `${PROMPTS.compacted}\n\n<summary>\n${messageText(summary)}\n</summary>` : '',
  ]
  return { instructions: parts.filter(Boolean).join('\n\n') || undefined, messages, messageIds }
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
}

/**
 * A chat's project, as it goes in the system prompt: a line saying what it is, then one `<project>`
 * block with its instructions, notes (as pins) and agent files. Its folder's path isn't sent, as
 * linking a folder sends none. Empty when there's nothing to say.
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
  if (blocks.length === 0) return ''
  return `${PROMPTS.project}\n\n<project name="${attribute(project.name)}">\n${blocks.join('\n')}\n</project>`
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
const inlineFile = (name: string, body: string): string => `<file name="${attribute(name)}">\n${body}\n</file>`
/** A folder's file tree (core/ai/context/folder.ts). The files ticked in it follow as files named `folder/path`. */
const inlineFolder = (name: string, tree: string): string => `<folder name="${attribute(name)}">\n${tree}\n</folder>`
/** A page from a link, with where it came from, so the model can say so (core/ai/context/web-page.ts). */
const inlinePage = (page: PageInfo, text: string): string =>
  `<page url="${attribute(page.url)}" title="${attribute(page.title)}">\n${text}\n</page>`

/**
 * Another chat linked into this one (8.4): its summary, or its full text as Markdown, under its
 * title, so the model can tell it apart from what's said here.
 */
const inlineChat = (chat: ChatLink, text: string): string =>
  `<chat title="${attribute(chat.title)}" form="${chat.form === 'full' ? 'full text' : 'summary'}">\n${text}\n</chat>`

/** An image's description, for a model that can't see it (describe-image.ts). */
const inlineImage = (name: string, description: string): string =>
  `<image name="${attribute(name)}">\n${description}\n</image>`

/** Whether a text part is an attached file or folder, inlined by buildContext. */
export const isInlinedFile = (text: string): boolean =>
  (text.startsWith('<file name="') && text.endsWith('</file>')) ||
  (text.startsWith('<image name="') && text.endsWith('</image>')) ||
  (text.startsWith('<folder name="') && text.endsWith('</folder>')) ||
  (text.startsWith('<page url="') && text.endsWith('</page>')) ||
  (text.startsWith('<chat title="') && text.endsWith('</chat>'))

/**
 * Text files are inlined as text, a folder as its file tree, audio as its transcript and a page as
 * its Markdown; images go as files, which vision models can read, or for a model that can't
 * (`seesImages`) as their description if you asked for one, else a line naming them. PDFs in `pdfFiles` go as files too, and the rest as the text read from them.
 */
async function userMessage(
  message: Message,
  loadAttachment: LoadAttachment,
  pdfFiles: Set<string>,
  seesImages: boolean,
): Promise<ModelMessage> {
  const text = messageText(message)
  if (message.attachments.length === 0) return { role: 'user', content: text }
  const content: Exclude<UserContent, string> = []
  for (const a of message.attachments) {
    const stored = await loadAttachment(a.id)
    if (a.kind === 'image' && !seesImages) {
      // Described when you asked (describe-image.ts); otherwise a line saying there was one.
      content.push({ type: 'text', text: stored?.text ? inlineImage(a.name, stored.text) : unseenImageText(a.name) })
      continue
    }
    if (!stored) continue
    if (a.kind === 'image') content.push({ type: 'file', data: stored.data, mediaType: stored.mediaType })
    else if (a.kind === 'pdf' && pdfFiles.has(a.id)) content.push(pdfFile(a, stored.data))
    else if (a.kind === 'pdf')
      content.push({ type: 'text', text: inlineFile(a.name, stored.text || noPdfText(a.name)) })
    else if (a.kind === 'document')
      content.push({ type: 'text', text: inlineFile(a.name, stored.text || `[${a.name} has no text]`) })
    else if (a.kind === 'audio')
      content.push({ type: 'text', text: inlineFile(a.name, stored.text || `[${a.name} has no speech in it]`) })
    else if (a.kind === 'page' && a.page)
      content.push({ type: 'text', text: inlinePage(a.page, new TextDecoder().decode(stored.data)) })
    else if (a.kind === 'folder')
      content.push({ type: 'text', text: inlineFolder(a.name, new TextDecoder().decode(stored.data)) })
    else if (a.kind === 'chat' && a.chat)
      content.push({ type: 'text', text: inlineChat(a.chat, new TextDecoder().decode(stored.data)) })
    else {
      const body = new TextDecoder().decode(stored.data)
      content.push({ type: 'text', text: inlineFile(a.name, body) })
    }
  }
  if (text) content.push({ type: 'text', text })
  return { role: 'user', content }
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
 * continues. We store a reply as one list of parts, so this splits it at each round of tools.
 *
 * Thinking from earlier turns is left out: providers don't need it once the turn is over, and
 * it would cost tokens on every request. Empty replies are left out too. Failed ones never get
 * here (see buildContext): the model shouldn't see half an answer as something it said.
 */
function assistantMessages(message: Message): ModelMessage[] {
  const result: ModelMessage[] = []
  let said: Exclude<AssistantContent, string> = []
  let results: ToolContent = []
  const flush = (): void => {
    if (said.length > 0) result.push({ role: 'assistant', content: said })
    if (results.length > 0) result.push({ role: 'tool', content: results })
    said = []
    results = []
  }

  for (const part of message.parts) {
    if (part.type === 'text' && part.text.trim()) {
      if (results.length > 0) flush()
      said.push({ type: 'text', text: part.text })
    } else if (part.type === 'tool') {
      said.push({ type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input })
      results.push(toolResult(part))
    }
  }
  flush()
  return result
}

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
      return { ...base, output: { type: 'execution-denied', reason: 'The user said no.' } }
    case 'error':
      return { ...base, output: { type: 'error-text', value: part.error ?? 'The tool failed.' } }
    default:
      // Still running or waiting when the reply was stopped.
      return { ...base, output: { type: 'error-text', value: 'Interrupted before it finished.' } }
  }
}
