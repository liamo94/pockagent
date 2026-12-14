import type { LanguageModelV4Prompt } from '@ai-sdk/provider'
import type { ModelMessage } from 'ai'
import {
  CHARS_PER_TOKEN,
  estimateTextTokens,
  IMAGE_TOKENS,
  MESSAGE_TOKENS,
  PDF_PAGE_TOKENS,
} from '@shared/token-estimate'
import type { TokenBreakdown } from '@shared/types'
import { jsonSchemaOf, type Tool } from '../tools/tool'
import { isAttachmentPiece, isInlinedFile, PDF_PAGES_OPTION, type ModelContext } from './build-context'

/**
 * Roughly what tools' definitions add to a request: each one's name, description and input schema
 * go with every call (9.4). A provider's own tools (its search) add a little of its own, left out.
 */
export const estimateToolTokens = (tools: Pick<Tool, 'name' | 'description' | 'inputSchema'>[]): number =>
  tools.length === 0
    ? 0
    : estimateTextTokens(
        JSON.stringify(tools.map((t) => ({ name: t.name, description: t.description, schema: jsonSchemaOf(t) }))),
      )

/**
 * A rough count of the tokens in a context, without asking the provider: about four characters a
 * token, and a fixed amount per image (shared/token-estimate.ts). See docs/concepts/tokens-and-cost.md.
 */

export { CHARS_PER_TOKEN, estimateTextTokens, IMAGE_TOKENS } from '@shared/token-estimate'

export function estimateTokens(context: ModelContext): number {
  return Object.values(estimateBreakdown(context)).reduce((a, b) => a + b, 0)
}

/**
 * The same estimate of a request as the AI SDK hands it to the provider, which is what the request
 * recorder sees: the prompt, and the tool definitions, which the provider counts too. The inspector
 * shows it beside the provider's count, to see how far off the estimate runs.
 */
export function estimateRequest(prompt: LanguageModelV4Prompt, tools?: unknown[]): number {
  const system = prompt.flatMap((m) => (m.role === 'system' ? [m.content] : []))
  // The provider's messages have the same parts as the AI SDK's (text, files, tool calls and
  // results), which is all the estimate reads.
  const messages = prompt.filter((m) => m.role !== 'system') as unknown as ModelMessage[]
  const definitions = tools?.length ? estimateTextTokens(JSON.stringify(tools)) : 0
  return estimateTokens({ instructions: system.join('\n\n') || undefined, messages }) + definitions
}

/**
 * Where a context's tokens go, by estimate: the system prompt, your messages, replies, tool calls
 * and their results, and attachments. Every request sends all of it again, so it shows what makes
 * a chat expensive.
 */
export function estimateBreakdown(context: ModelContext): TokenBreakdown {
  const breakdown: TokenBreakdown = { instructions: 0, user: 0, assistant: 0, tools: 0, attachments: 0 }
  if (context.instructions) breakdown.instructions += estimateTextTokens(context.instructions) + MESSAGE_TOKENS
  for (const message of context.messages) {
    const kind = KINDS[message.role]
    breakdown[kind] += MESSAGE_TOKENS
    if (typeof message.content === 'string') {
      breakdown[kind] += estimateTextTokens(message.content)
      continue
    }
    for (const part of message.content) {
      const attachment =
        part.type === 'image' ||
        part.type === 'file' ||
        (part.type === 'text' && (isInlinedFile(part.text) || isAttachmentPiece(part)))
      breakdown[attachment ? 'attachments' : part.type === 'tool-call' ? 'tools' : kind] += partTokens(part)
    }
  }
  return breakdown
}

const KINDS: Record<ModelMessage['role'], keyof TokenBreakdown> = {
  system: 'instructions',
  user: 'user',
  assistant: 'assistant',
  tool: 'tools',
}

type Part = Exclude<ModelMessage['content'], string>[number]

function partTokens(part: Part): number {
  switch (part.type) {
    case 'text':
    case 'reasoning':
      return estimateTextTokens(part.text)
    case 'image':
      return imageTokens(part.providerOptions)
    case 'file':
      // A provider's prompt can say just "image" for the type.
      if (part.mediaType.startsWith('image')) return imageTokens(part.providerOptions)
      if (part.mediaType === 'application/pdf') return pdfPages(part.providerOptions) * PDF_PAGE_TOKENS
      return fileTokens(part.data)
    case 'tool-call':
      return estimateTextTokens(part.toolName + JSON.stringify(part.input ?? null))
    case 'tool-result':
      return estimateTextTokens(JSON.stringify(part.output))
    default:
      // Anything else is rare in a chat; count what it would look like written out.
      return estimateTextTokens(JSON.stringify(part))
  }
}

/** The pages buildContext noted on a PDF it sent as a file, or one if it didn't. */
function pdfPages(options: unknown): number {
  const pages = (options as Record<string, { pages?: unknown } | undefined> | undefined)?.[PDF_PAGES_OPTION]?.pages
  return typeof pages === 'number' && pages > 0 ? pages : 1
}

/** Files that aren't images are sent as their contents, so count them as text. */
function fileTokens(data: unknown): number {
  if (typeof data === 'string') return estimateTextTokens(data)
  if (data instanceof Uint8Array) return Math.ceil(data.byteLength / CHARS_PER_TOKEN)
  // A provider's prompt wraps the contents: `{ type: 'data', data }` or `{ type: 'text', text }`.
  if (data && typeof data === 'object' && 'type' in data) {
    if (data.type === 'data' && 'data' in data) return fileTokens(data.data)
    if (data.type === 'text' && 'text' in data) return fileTokens(data.text)
  }
  return 0 // a URL or a file the provider already has: we can't see inside
}

/** What an image costs: as buildContext noted it for a model that prices images its own way (9.23), else the usual. */
const imageTokens = (options: { [key: string]: Record<string, unknown> } | undefined): number => {
  const noted = options?.[PDF_PAGES_OPTION]?.imageTokens
  return typeof noted === 'number' ? noted : IMAGE_TOKENS
}
