import { warmthLabel, type CacheWarmth } from './cache-warmth'
import { latestSummary } from './compaction'
import { formatTokens, listOf, timeAgo } from './format'
import { messageText } from './message-parts'
import { chatPdfs, textSwitch, type TextSwitch } from './pdf'
import { tierAt, tierTimes } from './pricing'
import type { AttachmentMeta, Chat, ChatInfo, Message, ModelPrice } from './types'
import { formatCost, totalUsage } from './usage-display'
import { chatUsages } from './hand-offs'

/**
 * Chat info (⌘K → Chat info): what a chat is, what its next request would send, and what it has
 * cost so far. Main works out the next request (ChatService.info); this words it. See
 * docs/concepts/tokens-and-cost.md.
 */

export interface InfoRow {
  id: string
  label: string
  value: string
  hint?: string
  /** A message in the chat: picking the row goes to it. */
  messageId?: string
  /**
   * A PDF that goes as the file: picking the row sends it as its text from now on (6.22), with
   * `change` to each request.
   */
  pdf?: Pick<AttachmentMeta, 'id' | 'name'>
  change?: TextSwitch
}

export interface InfoGroup {
  heading: string
  rows: InfoRow[]
}

const counted = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** "35%", or "<1%" for a sliver. */
function percent(part: number, of: number): string {
  const rounded = of ? Math.round((part / of) * 100) : 0
  return `${rounded === 0 && part > 0 ? '<1' : rounded}%`
}

/** "4K · 35%": tokens, and their share of a total. */
const share = (tokens: number, of: number): string => `${formatTokens(tokens)} · ${percent(tokens, of)}`

export function chatInfoGroups(input: {
  chat: Chat
  messages: Message[]
  modelName: string
  /** Which API key the chat bills (8.16a), "Anthropic · Work". None for a provider without one. */
  account?: string
  /** The project the chat is in (8.6), by name. */
  project?: string
  /** Null until main has worked it out. */
  info: ChatInfo | null
  /** The provider's exact count of the next request, once you've asked for it. */
  exact?: number | null
  /** How many pages of PDFs the chat's model gets as files (pdfPageLimit). */
  pdfPages?: number
  /** Whether the prompt cache still has the chat (shared/cache-warmth.ts). Null for a provider we don't follow. */
  warmth?: CacheWarmth | null
  /** The chat model's price, for a long chat's higher one (7.23). */
  price?: ModelPrice
  now?: number
}): InfoGroup[] {
  const { chat, messages, info, exact = null, pdfPages = 0, now = Date.now() } = input
  const kinds = (role: Message['role']): number => messages.filter((m) => m.role === role).length
  const summaries = kinds('summary')

  const about: InfoRow[] = [
    { id: 'model', label: 'Model', value: input.modelName },
    ...(input.account ? [{ id: 'account', label: 'Account', value: input.account }] : []),
    ...(input.project ? [{ id: 'project', label: 'Project', value: input.project }] : []),
    { id: 'started', label: 'Started', value: timeAgo(chat.createdAt, now) },
    { id: 'active', label: 'Last active', value: timeAgo(chat.lastActiveAt, now) },
    {
      id: 'messages',
      label: 'Messages',
      value: [
        counted(kinds('user'), 'yours', 'yours'),
        counted(kinds('assistant'), 'reply', 'replies'),
        summaries > 0 && counted(summaries, 'summary', 'summaries'),
      ]
        .filter(Boolean)
        .join(' · '),
    },
  ]
  if (input.warmth) {
    about.push({
      id: 'cache',
      label: 'Prompt cache',
      value: warmthLabel(input.warmth, now),
      hint: input.warmth.warm
        ? 'The next message reads the chat from the cache, for much less'
        : 'The next message sends the whole chat again at full price, or writes it to the cache again',
    })
  }

  return [
    { heading: 'Chat', rows: about },
    {
      heading: 'Next request',
      rows: info
        ? nextRequest(
            info,
            { compacted: latestSummary(messages) >= 0, own: chat.systemPrompt !== null, usesMemory: chat.usesMemory },
            exact,
            input.price,
          )
        : [],
    },
    { heading: 'Biggest messages', rows: info ? biggest(info, messages, pdfPages) : [] },
    { heading: 'Spent so far', rows: spent(messages) },
  ]
}

/**
 * The messages that take the most of the next request: often one pasted file or screenshot, sent
 * again with every reply. Shares are of the estimate, like the parts above. Then a row for each PDF
 * that goes as the file, biggest saving first, to send its text instead (6.22). An older PDF can
 * take its place, so a row can save little, and says so.
 */
function biggest({ breakdown, biggest }: ChatInfo, messages: Message[], pdfPages: number): InfoRow[] {
  const estimated = Object.values(breakdown).reduce((a, b) => a + b, 0)
  const going = chatPdfs(messages, pdfPages)
  const asFiles = (message: Message): AttachmentMeta[] => message.attachments.filter((a) => going.get(a.id)?.asFile)
  const rows = biggest.flatMap(({ messageId, tokens }): InfoRow[] => {
    const message = messages.find((m) => m.id === messageId)
    if (!message) return []
    const files = message.attachments.length
    const pdfs = asFiles(message).map((a) => `${a.name} as the file`)
    return [
      {
        id: `message:${messageId}`,
        label: preview(message),
        value: share(tokens, estimated),
        hint: [
          message.role === 'user' ? 'Yours' : 'A reply',
          files > 0 && counted(files, 'attachment', 'attachments'),
          ...pdfs,
        ]
          .filter(Boolean)
          .join(' · '),
        messageId,
      },
    ]
  })
  const switches = messages
    .flatMap(asFiles)
    .map((pdf) => ({ pdf, change: textSwitch(messages, pdfPages, pdf.id) }))
    .sort((a, b) => b.change.saves - a.change.saves)
    .map(({ pdf, change }): InfoRow => ({
      id: `pdf:${pdf.id}`,
      label: `Send ${pdf.name} as text`,
      value: change.saves > 0 ? `−${formatTokens(change.saves)} a reply` : 'Saves nothing',
      hint: change.noText
        ? 'From now on. It has no text, so the model would read nothing of it: it may be a scan'
        : change.inPlace.length
          ? `From now on. ${listOf(change.inPlace)} would go as the file in its place`
          : 'From now on. Far fewer tokens, but charts and scans are lost',
      pdf,
      change,
    }))
  return [...rows, ...switches]
}

/** A message's first line without its Markdown marker, or its attachments' names when it has no text. */
function preview(message: Message): string {
  const line = messageText(message)
    .trim()
    .split('\n')[0]!
    .replace(/^(#+|>|[-*+]|\d+\.)\s+/, '')
    .trim()
  const text = line || message.attachments.map((a) => a.name).join(', ') || 'No text'
  return text.length > 60 ? `${text.slice(0, 59)}…` : text
}

/**
 * What the next reply would send: every request sends the whole chat again, so this is what each
 * one costs. The parts are estimates; the total is the bar's size, which can start from the
 * provider's count (core/ai/context/chat-size.ts).
 */
function nextRequest(
  { breakdown, size, noTools, memory }: ChatInfo,
  { compacted, own, usesMemory }: { compacted: boolean; own: boolean; usesMemory: boolean },
  exact: number | null,
  price: ModelPrice | undefined,
): InfoRow[] {
  const estimated = Object.values(breakdown).reduce((a, b) => a + b, 0)
  const part = (tokens: number): string => share(tokens, estimated)
  const rows: InfoRow[] = [
    {
      id: 'instructions',
      label: 'System prompt',
      value: breakdown.instructions ? part(breakdown.instructions) : 'None',
      hint: [
        own ? 'This chat’s own instructions' : 'Your custom instructions',
        noTools && 'the note that the chat has no tools',
        memory && memory.facts > 0 && 'your memory',
        compacted && 'the summary',
      ]
        .filter(Boolean)
        .join(', '),
    },
    {
      id: 'memory',
      label: 'Memory',
      value: !usesMemory
        ? 'Off for this chat'
        : memory && memory.facts > 0
          ? `${counted(memory.facts, 'fact', 'facts')} · ${part(memory.tokens)}`
          : 'Nothing saved yet',
      hint: usesMemory
        ? 'Facts you asked it to keep, in the system prompt above. Settings → Memory lists them'
        : 'Your memory isn’t sent with this chat',
    },
    { id: 'user', label: 'Your messages', value: part(breakdown.user) },
    {
      id: 'assistant',
      label: 'Replies',
      value: part(breakdown.assistant),
      hint: 'Without their thinking, which isn’t sent again',
    },
  ]
  if (breakdown.tools)
    rows.push({ id: 'tools', label: 'Tool calls', value: part(breakdown.tools), hint: 'And their results' })
  if (breakdown.attachments)
    rows.push({
      id: 'attachments',
      label: 'Attachments',
      value: part(breakdown.attachments),
      hint: 'Images, PDFs and other files',
    })
  // A long chat is charged more per token (7.23).
  const tier = price ? tierAt(price, size.tokens) : null
  rows.push({
    id: 'size',
    label: 'Total',
    value: size.limit
      ? `${formatTokens(size.tokens)} of ${formatTokens(size.limit)} · ${percent(size.tokens, size.limit)}`
      : formatTokens(size.tokens),
    hint: [
      'Sent again with every reply',
      tier && `Past ${formatTokens(tier.above)}: ${tierTimes(price!, tier)} the price per token`,
      size.counted ? 'From the provider’s count of the last reply, plus an estimate since' : 'An estimate',
      compacted && 'Messages before the summary aren’t sent',
      !size.limit && 'The model’s limit isn’t known',
    ]
      .filter(Boolean)
      .join('. '),
  })
  if (exact !== null) {
    const off = Math.round(((size.tokens - exact) / exact) * 100)
    rows.push({
      id: 'exact',
      label: 'Counted exactly',
      value: exact.toLocaleString('en-US'),
      hint: off === 0 ? 'The total is right' : `The total is ${Math.abs(off)}% ${off > 0 ? 'high' : 'low'}`,
    })
  }
  return rows
}

/** Every reply and summary added up, as the provider counted them. */
function spent(messages: Message[]): InfoRow[] {
  const total = totalUsage(chatUsages(messages))
  if (total.inputTokens + total.outputTokens === 0) return [{ id: 'nothing', label: 'Nothing yet', value: '' }]
  const rows: InfoRow[] = [{ id: 'in', label: 'Tokens in', value: formatTokens(total.inputTokens) }]
  if (total.cachedInputTokens)
    rows.push({
      id: 'cache-read',
      label: 'Read from the cache',
      value: share(total.cachedInputTokens, total.inputTokens),
      hint: 'Of the tokens in, at a tenth of the price or less',
    })
  if (total.cacheWriteTokens)
    rows.push({
      id: 'cache-write',
      label: 'Written to the cache',
      value: share(total.cacheWriteTokens, total.inputTokens),
      hint: 'Of the tokens in, at a quarter more',
    })
  rows.push({ id: 'out', label: 'Tokens out', value: formatTokens(total.outputTokens) })
  if (total.reasoningTokens)
    rows.push({
      id: 'thinking',
      label: 'Thinking',
      value: share(total.reasoningTokens, total.outputTokens),
      hint: 'Of the tokens out',
    })

  const unpriced = total.unpriced === 1 ? '1 reply isn’t in it' : `${total.unpriced} replies aren’t in it`
  const apiCost = total.apiCost ? `About ${formatCost(total.apiCost)} at API prices` : ''
  rows.push(
    total.cost === null
      ? apiCost
        ? { id: 'cost', label: 'Cost', value: 'Your plan covers it', hint: apiCost }
        : { id: 'cost', label: 'Cost', value: 'Unknown', hint: 'On your plan, or at a price nobody knows' }
      : {
          id: 'cost',
          label: 'Cost',
          value: `${total.estimated ? '~' : ''}${formatCost(total.cost)}`,
          hint:
            [total.estimated && 'Partly estimated', total.unpriced > 0 && unpriced, apiCost]
              .filter(Boolean)
              .join('. ') || undefined,
        },
  )
  return rows
}
