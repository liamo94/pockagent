import type { AssistantContent, JSONValue, ModelMessage, ToolContent, ToolResultPart, UserContent } from 'ai'
import { latestSummary } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import type { Message, ToolPart } from '@shared/types'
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

export type LoadAttachment = (id: string) => Promise<{ mediaType: string; data: Uint8Array } | null>

export async function buildContext(input: {
  messages: Message[]
  systemPrompt: string
  loadAttachment: LoadAttachment
  /** The chat has no tools, so the system prompt says the model can only reply with text. */
  noTools?: boolean
}): Promise<ModelContext> {
  // A summary stands in for everything before it (see compaction.ts).
  const from = latestSummary(input.messages)
  const summary = input.messages[from]
  const messages: ModelMessage[] = []
  for (const message of input.messages.slice(from + 1)) {
    if (message.role === 'user') messages.push(await userMessage(message, input.loadAttachment))
    else if (message.role === 'assistant' && message.status !== 'error') messages.push(...assistantMessages(message))
  }
  // It goes in the system prompt rather than as a message, so the conversation still starts with
  // one of yours and takes turns, which some providers require.
  const parts = [
    input.noTools ? PROMPTS.noTools : '',
    input.systemPrompt.trim(),
    summary ? `${PROMPTS.compacted}\n\n<summary>\n${messageText(summary)}\n</summary>` : '',
  ]
  return { instructions: parts.filter(Boolean).join('\n\n') || undefined, messages }
}

const inlineFile = (name: string, body: string): string => `<file name="${name}">\n${body}\n</file>`

/** Whether a text part is an attached text file, inlined by buildContext. */
export const isInlinedFile = (text: string): boolean => text.startsWith('<file name="') && text.endsWith('</file>')

/** Text files are inlined as text; images go as files, which vision models can read. */
async function userMessage(message: Message, loadAttachment: LoadAttachment): Promise<ModelMessage> {
  const text = messageText(message)
  if (message.attachments.length === 0) return { role: 'user', content: text }
  const content: Exclude<UserContent, string> = []
  for (const a of message.attachments) {
    const stored = await loadAttachment(a.id)
    if (!stored) continue
    if (a.kind === 'image') content.push({ type: 'file', data: stored.data, mediaType: stored.mediaType })
    else {
      const body = new TextDecoder().decode(stored.data)
      content.push({ type: 'text', text: inlineFile(a.name, body) })
    }
  }
  if (text) content.push({ type: 'text', text })
  return { role: 'user', content }
}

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
