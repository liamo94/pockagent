import { describe, expect, it } from 'vitest'
import type { Message } from '@shared/types'
import { buildContext } from './build-context'
import { chatSize } from './chat-size'
import { estimateTextTokens } from '@shared/token-estimate'
import { PROMPTS } from '../prompts'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

let nextId = 0
const message = (role: Message['role'], text: string, extra: Partial<Message> = {}): Message => ({
  id: `m${nextId++}`,
  chatId: 'c',
  parentId: null,
  role,
  parts: [{ type: 'text', text }],
  model: role === 'assistant' ? model : null,
  status: 'complete',
  error: null,
  errorAction: null,
  finishReason: null,
  reasoning: null,
  branch: null,
  comparedWith: null,
  format: null,
  folder: null,
  attachments: [],
  usage: null,
  // In the order they're made, which isn't always their order in the chat.
  createdAt: nextId,
  updatedAt: 0,
  deletedAt: null,
  ...extra,
})

const contextOf = (messages: Message[]) =>
  buildContext({ messages, systemPrompt: 'Be brief.', loadAttachment: async () => null })

const size = async (messages: Message[], countsChat = true) =>
  chatSize({ messages, context: await contextOf(messages), contextOf, model, countsChat })

// The provider counted the first reply's request as 900 tokens; the estimate thinks it's far less.
const counted = { inputTokens: 900, outputTokens: 10, contextTokens: 900 }
const chat = [
  message('user', 'x'.repeat(400)),
  message('assistant', 'y'.repeat(40), { usage: counted }), // 4 + 10 tokens
  message('user', 'z'.repeat(80)), // 4 + 20
]

describe('chatSize', () => {
  it('starts from the provider’s count of the last reply, and estimates what came after', async () => {
    expect(await size(chat)).toEqual({ tokens: 900 + 14 + 24, counted: true })
  })

  it('adds the tools’ definitions to an estimate, not to the provider’s count, which has them', async () => {
    const withTools = async (messages: Message[], countsChat: boolean) =>
      chatSize({ messages, context: await contextOf(messages), contextOf, model, countsChat, toolTokens: 5000 })
    expect(await withTools(chat, true)).toEqual(await size(chat))
    const estimated = await size(chat, false)
    expect(await withTools(chat, false)).toEqual({ tokens: estimated.tokens + 5000, counted: false })
  })

  it('estimates throughout for a harness, whose count includes its own prompt', async () => {
    // "Be brief." (3 + 4) after the outside-content note (9.19), then each message.
    const note = estimateTextTokens(`${PROMPTS.outsideContent}\n\nBe brief.`) - estimateTextTokens('Be brief.')
    expect(await size(chat, false)).toEqual({ tokens: 7 + note + 104 + 14 + 24, counted: false })
  })

  it('estimates when the reply’s count is missing, estimated or from another model', async () => {
    for (const usage of [null, { ...counted, contextTokens: undefined }, { ...counted, estimated: true as const }]) {
      expect((await size([chat[0]!, { ...chat[1]!, usage }, chat[2]!])).counted).toBe(false)
    }
    const otherModel = { ...chat[1]!, model: { providerId: 'openai', modelId: 'gpt' } as const }
    expect((await size([chat[0]!, otherModel, chat[2]!])).counted).toBe(false)
  })

  it('estimates after a summary, which changed what’s sent', async () => {
    const compacted = [...chat, message('summary', 'They talked.'), message('user', 'Again')]
    expect((await size(compacted)).counted).toBe(false)
  })

  it('estimates after a Compact, whose summary goes above a reply it’s newer than', async () => {
    // Compact summarises everything before your latest message, and saves the summary above it.
    const [question, reply] = [message('user', 'Again'), message('assistant', 'Sure.', { usage: counted })]
    const compacted = [...chat.slice(0, 2), message('summary', 'They talked.'), question, reply]
    expect((await size(compacted)).counted).toBe(false)
  })

  it('uses an earlier reply’s count when the last one failed', async () => {
    const failed = message('assistant', 'half', { status: 'error' })
    // A failed reply isn't sent, so only your last message is added.
    expect(await size([...chat, failed])).toEqual({ tokens: 900 + 14 + 24, counted: true })
  })
})
