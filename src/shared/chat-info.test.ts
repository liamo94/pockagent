import { describe, expect, it } from 'vitest'
import { chatInfoGroups, type InfoGroup } from './chat-info'
import type { Chat, ChatInfo, Message, TokenUsage } from './types'

const HOUR = 3_600_000
const now = 100 * HOUR
const chat = {
  createdAt: now - 3 * HOUR,
  lastActiveAt: now - 5 * 60_000,
  systemPrompt: null,
  usesMemory: true,
} as Chat
const price = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }

let nextId = 0
const message = (role: Message['role'], usage: TokenUsage | null = null, text = 'x'): Message =>
  ({
    id: `m${nextId++}`,
    role,
    usage,
    status: 'complete',
    parts: [{ type: 'text', text }],
    attachments: [] as Message['attachments'],
  }) as Message

const info: ChatInfo = {
  breakdown: { instructions: 0, user: 3000, assistant: 6000, tools: 0, attachments: 1000 },
  size: { tokens: 10_000, counted: false, limit: 200_000 },
  canCount: true,
  biggest: [],
  noTools: false,
  memory: null,
}

/** Each group's rows as `label: value (hint)`. */
const read = (groups: InfoGroup[]): Record<string, string[]> =>
  Object.fromEntries(
    groups.map((g) => [g.heading, g.rows.map((r) => `${r.label}: ${r.value}${r.hint ? ` (${r.hint})` : ''}`)]),
  )

describe('chatInfoGroups', () => {
  it('says what the chat is, what its next request sends and what it has cost', () => {
    const messages = [
      message('user'),
      message('assistant', { inputTokens: 11_000, cacheWriteTokens: 11_000, outputTokens: 400, price }),
      message('user'),
      message('assistant', {
        inputTokens: 12_000,
        cachedInputTokens: 11_000,
        cacheWriteTokens: 1000,
        outputTokens: 600,
        reasoningTokens: 300,
        price,
      }),
    ]
    expect(read(chatInfoGroups({ chat, messages, modelName: 'Claude Test', info, now }))).toEqual({
      Chat: ['Model: Claude Test', 'Started: 3h ago', 'Last active: 5m ago', 'Messages: 2 yours · 2 replies'],
      'Next request': [
        'System prompt: None (Your custom instructions)',
        'Memory: Nothing saved yet (Facts you asked it to keep, in the system prompt above. Settings → Memory lists them)',
        'Your messages: 3K · 30%',
        'Replies: 6K · 60% (Without their thinking, which isn’t sent again)',
        'Attachments: 1K · 10% (Images, PDFs and other files)',
        'Total: 10K of 200K · 5% (Sent again with every reply. An estimate)',
      ],
      'Biggest messages': [],
      'Spent so far': [
        'Tokens in: 23K',
        'Read from the cache: 11K · 48% (Of the tokens in, at a tenth of the price or less)',
        'Written to the cache: 12K · 52% (Of the tokens in, at a quarter more)',
        'Tokens out: 1K',
        'Thinking: 300 · 30% (Of the tokens out)',
        // 12K written at $3.75 a million, 11K read at $0.30, and 1K out at $15.
        'Cost: $0.063',
      ],
    })
  })

  it('says when a long chat is charged more per token (7.23)', () => {
    const tiered = { ...price, tiers: [{ above: 100_000, input: 15, output: 75 }] }
    const total = (tokens: number): string | undefined =>
      read(
        chatInfoGroups({
          chat,
          messages: [],
          modelName: 'Claude Test',
          info: { ...info, size: { ...info.size, tokens } },
          price: tiered,
          now,
        }),
      )['Next request']!.find((r) => r.startsWith('Total'))
    expect(total(10_000)).toBe('Total: 10K of 200K · 5% (Sent again with every reply. An estimate)')
    expect(total(150_000)).toBe(
      'Total: 150K of 200K · 75% (Sent again with every reply. Past 100K: 5× the price per token. An estimate)',
    )
  })

  it('mentions the summary in a compacted chat, and tools when it used them', () => {
    const messages = [message('summary'), message('user')]
    const compacted = {
      breakdown: { ...info.breakdown, instructions: 500, tools: 200 },
      size: { tokens: 10_700, counted: false, limit: null },
      canCount: false,
      biggest: [],
      noTools: true,
      memory: null,
    }
    const groups = read(chatInfoGroups({ chat, messages, modelName: 'Claude Test', info: compacted, now }))
    expect(groups.Chat).toContain('Messages: 1 yours · 0 replies · 1 summary')
    expect(groups['Next request']).toEqual([
      'System prompt: 500 · 5% (Your custom instructions, the note that the chat has no tools, the summary)',
      'Memory: Nothing saved yet (Facts you asked it to keep, in the system prompt above. Settings → Memory lists them)',
      'Your messages: 3K · 28%',
      'Replies: 6K · 56% (Without their thinking, which isn’t sent again)',
      'Tool calls: 200 · 2% (And their results)',
      'Attachments: 1K · 9% (Images, PDFs and other files)',
      'Total: 11K (Sent again with every reply. An estimate. Messages before the summary aren’t sent. The model’s limit isn’t known)',
    ])
  })

  it('names a chat’s own system prompt', () => {
    const own = { ...chat, systemPrompt: 'Answer in French.' }
    const groups = read(chatInfoGroups({ chat: own, messages: [], modelName: 'Claude Test', info, now }))
    expect(groups['Next request']![0]).toMatch(/\(This chat’s own instructions\)$/)
  })

  it('says where the total starts from the provider’s count, and how far off it was', () => {
    const counted = { ...info, size: { tokens: 12_000, counted: true, limit: 200_000 } }
    const rows = read(chatInfoGroups({ chat, messages: [], modelName: 'Claude', info: counted, exact: 12_500, now }))
    expect(rows['Next request']!.slice(-2)).toEqual([
      'Total: 12K of 200K · 6% (Sent again with every reply. From the provider’s count of the last reply, plus an estimate since)',
      'Counted exactly: 12,500 (The total is 4% low)',
    ])
    // The parts are shares of the estimate, which is all they're known by.
    expect(rows['Next request']![2]).toBe('Your messages: 3K · 30%')
  })

  it('lists the messages that take the most of the next request, to go to', () => {
    const screenshot = {
      ...message('user', null, ''),
      attachments: [{ id: 'a', kind: 'image', name: 'screenshot.png', mediaType: 'image/png', size: 1 }],
    } as Message
    const long = message('assistant', null, `${'A long answer. '.repeat(10)}\nSecond line`)
    const heading = message('assistant', null, '## A longer reply\n\nWith more')
    const withBiggest = {
      ...info,
      biggest: [
        { messageId: screenshot.id, tokens: 1604 },
        { messageId: long.id, tokens: 300 },
        { messageId: heading.id, tokens: 40 },
        { messageId: 'gone', tokens: 100 },
      ],
    }
    const messages = [screenshot, long, heading]
    const groups = chatInfoGroups({ chat, messages, modelName: 'C', info: withBiggest, now })
    expect(read(groups)['Biggest messages']).toEqual([
      'screenshot.png: 2K · 16% (Yours · 1 attachment)',
      'A long answer. A long answer. A long answer. A long answer.…: 300 · 3% (A reply)',
      // Without its Markdown marker, and a sliver as "<1%".
      'A longer reply: 40 · <1% (A reply)',
    ])
    expect(groups.find((g) => g.heading === 'Biggest messages')!.rows[0]!.messageId).toBe(screenshot.id)
  })

  it('says which PDFs go as the file, and offers each one’s text, biggest saving first', () => {
    const withPdfs = (id: string, pages: number, asText = false) =>
      ({
        ...message('user', null, ''),
        attachments: [
          {
            id,
            kind: 'pdf',
            name: `${id}.pdf`,
            mediaType: 'application/pdf',
            size: 1,
            pdf: { pages, chars: 4000, asText },
          },
        ],
      }) as Message
    const [small, big, chosen] = [withPdfs('small', 2), withPdfs('big', 10), withPdfs('chosen', 5, true)]
    const messages = [small, big, chosen]
    const biggest = [{ messageId: big.id, tokens: 25_000 }]
    const groups = chatInfoGroups({ chat, messages, modelName: 'C', info: { ...info, biggest }, pdfPages: 27, now })
    expect(read(groups)['Biggest messages']).toEqual([
      'big.pdf: 25K · 250% (Yours · 1 attachment · big.pdf as the file)',
      // 10 pages at 2,500 tokens, less 1,000 for its text.
      'Send big.pdf as text: −24K a reply (From now on. Far fewer tokens, but charts and scans are lost)',
      'Send small.pdf as text: −4K a reply (From now on. Far fewer tokens, but charts and scans are lost)',
    ])
    expect(groups.find((g) => g.heading === 'Biggest messages')!.rows[1]).toMatchObject({
      pdf: { id: 'big' },
      change: { saves: 24_000, inPlace: [], noText: false },
    })
    // An older PDF that would take its place is named, even when that saves nothing.
    const [older, newer] = [withPdfs('older', 20), withPdfs('newer', 20)]
    const both = [older, newer]
    const crowded = chatInfoGroups({ chat, messages: both, modelName: 'C', info, pdfPages: 27, now })
    expect(read(crowded)['Biggest messages']).toEqual([
      'Send newer.pdf as text: Saves nothing (From now on. older.pdf would go as the file in its place)',
    ])
    // A model that can't read PDFs gets them all as text already.
    const text = chatInfoGroups({ chat, messages, modelName: 'C', info: { ...info, biggest }, pdfPages: 0, now })
    expect(read(text)['Biggest messages']).toEqual(['big.pdf: 25K · 250% (Yours · 1 attachment)'])
    // A scan's text is nothing, which the saving alone wouldn't say.
    const scan = {
      ...withPdfs('scan', 4),
      attachments: [{ ...withPdfs('scan', 4).attachments[0]!, pdf: { pages: 4, chars: 0, asText: false } }],
    }
    expect(
      read(chatInfoGroups({ chat, messages: [scan], modelName: 'C', info, pdfPages: 27, now }))['Biggest messages'],
    ).toEqual([
      'Send scan.pdf as text: −10K a reply (From now on. It has no text, so the model would read nothing of it: it may be a scan)',
    ])
  })

  it('waits for the estimate, and says when nothing has been spent', () => {
    const groups = read(
      chatInfoGroups({ chat, messages: [message('user')], modelName: 'Claude Test', info: null, now }),
    )
    expect(groups['Next request']).toEqual([])
    expect(groups['Spent so far']).toEqual(['Nothing yet: '])
  })

  it('says a plan covers it, or that the price isn’t known', () => {
    const plan = [message('assistant', { inputTokens: 900, outputTokens: 100, apiCost: 0.02 })]
    expect(read(chatInfoGroups({ chat, messages: plan, modelName: 'Claude', info, now }))['Spent so far']).toContain(
      'Cost: Your plan covers it (About $0.02 at API prices)',
    )
    const unknown = [message('assistant', { inputTokens: 900, outputTokens: 100 })]
    expect(read(chatInfoGroups({ chat, messages: unknown, modelName: 'X', info, now }))['Spent so far']).toContain(
      'Cost: Unknown (On your plan, or at a price nobody knows)',
    )
  })
})

describe('the prompt cache row', () => {
  it('says whether the cache still has the chat, for providers whose cache we follow', () => {
    const rows = (warmth: Parameters<typeof chatInfoGroups>[0]['warmth']) =>
      read(chatInfoGroups({ chat, messages: [], modelName: 'Haiku', info, warmth, now }))['Chat']!
    expect(rows({ warm: true, until: now + 30 * 60_000 })).toContain(
      'Prompt cache: Warm for 30 more minutes (The next message reads the chat from the cache, for much less)',
    )
    expect(rows({ warm: false, since: now })).toContain(
      'Prompt cache: Cold (The next message sends the whole chat again at full price, or writes it to the cache again)',
    )
    expect(rows(null).some((r) => r.startsWith('Prompt cache'))).toBe(false)
  })
})
