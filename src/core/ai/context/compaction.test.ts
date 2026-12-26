import { describe, expect, it } from 'vitest'
import { textParts } from '@shared/message-parts'
import type { Message } from '@shared/types'
import type { ModelContext } from './build-context'
import { dropOldest, planCompaction, shouldCompact, sizeBetweenSteps } from './compaction'

let nextId = 0
const message = (role: Message['role'], text: string, extra: Partial<Message> = {}): Message => ({
  id: `m${nextId++}`,
  chatId: 'c',
  parentId: null,
  role,
  parts: textParts(text),
  model: null,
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
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  ...extra,
})

describe('shouldCompact', () => {
  it('compacts from 90% of the room, leaving room for the reply', () => {
    const limits = { context: 1200, output: 200 } // 1000 to send
    expect(shouldCompact(899, limits)).toBe(false)
    expect(shouldCompact(900, limits)).toBe(true)
  })
})

describe('planCompaction', () => {
  it('summarises everything before your latest message', () => {
    const turns = [message('user', 'a'), message('assistant', 'b')]
    const latest = message('user', 'c')
    expect(planCompaction([...turns, latest, message('assistant', 'd')])).toEqual({
      turns,
      previous: undefined,
      before: latest,
    })
  })

  it('starts from the last summary, and folds it in', () => {
    const old = [message('user', 'a'), message('assistant', 'b')]
    const summary = message('summary', 'They said a and b.')
    const since = [message('user', 'c'), message('assistant', 'd')]
    const latest = message('user', 'e')
    expect(planCompaction([...old, summary, ...since, latest])).toEqual({
      turns: since,
      previous: 'They said a and b.',
      before: latest,
    })
  })

  it('has nothing to do when only your latest message is new', () => {
    expect(planCompaction([message('user', 'a')])).toBeNull()
    expect(planCompaction([message('user', 'a'), message('summary', 's'), message('user', 'b')])).toBeNull()
    expect(planCompaction([])).toBeNull()
  })
})

describe('dropOldest', () => {
  const limits = { context: 100 } // compacts from 90 tokens
  const long = 'x'.repeat(200) // 50 tokens, plus 4 for the message

  it('leaves out the oldest messages until the rest fits, starting with one of yours', () => {
    const context: ModelContext = {
      instructions: undefined,
      messages: [
        { role: 'user', content: long },
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 't', toolName: 'look', input: {} }],
        },
        {
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId: 't', toolName: 'look', output: { type: 'text', value: long } }],
        },
        { role: 'user', content: 'latest' },
      ],
    }
    const { context: fitted, dropped } = dropOldest(context, limits, { keep: 3 })
    expect(fitted.messages).toEqual([{ role: 'user', content: 'latest' }])
    expect(dropped).toBe(3)
  })

  it('always keeps your latest message', () => {
    const context: ModelContext = { instructions: undefined, messages: [{ role: 'user', content: long + long }] }
    expect(dropOldest(context, limits, { keep: 0 })).toEqual({ context, dropped: 0 })
  })

  it('keeps what comes after your latest message: a reply being continued, or a Retry’s tools', () => {
    const continuing: ModelContext = {
      instructions: undefined,
      messages: [
        { role: 'user', content: long },
        { role: 'assistant', content: 'ok' },
        { role: 'user', content: 'latest' },
        { role: 'assistant', content: long },
        { role: 'user', content: 'Please continue.' },
      ],
    }
    expect(dropOldest(continuing, limits, { keep: 2 }).context.messages.map((m) => m.content)).toEqual([
      'latest',
      long,
      'Please continue.',
    ])

    const resuming: ModelContext = {
      instructions: undefined,
      messages: [
        { role: 'user', content: long },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 't', toolName: 'look', input: {} }] },
        {
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId: 't', toolName: 'look', output: { type: 'text', value: long } }],
        },
      ],
    }
    // Too long even so, but a tool result alone would be refused: it goes as it is.
    expect(dropOldest(resuming, limits, { keep: 0 })).toEqual({ context: resuming, dropped: 0 })
  })

  it('scales the estimate up to the size measured, which can start from the provider’s count', () => {
    const context: ModelContext = {
      instructions: undefined,
      messages: [
        { role: 'user', content: 'x'.repeat(100) },
        { role: 'assistant', content: 'ok' },
        { role: 'user', content: 'latest' },
      ],
    }
    // About 40 tokens by the estimate, which fits; the provider counted 400.
    expect(dropOldest(context, limits, { keep: 2 }).dropped).toBe(0)
    expect(dropOldest(context, limits, { keep: 2, tokens: 400 }).dropped).toBe(2)
  })

  it('counts what goes with every request, the tools’ definitions, which leaving messages out can’t shrink', () => {
    const context: ModelContext = {
      instructions: undefined,
      messages: [
        { role: 'user', content: 'x'.repeat(100) },
        { role: 'assistant', content: 'ok' },
        { role: 'user', content: 'latest' },
      ],
    }
    // About 40 tokens of chat fits alone; with 60 of tools it's past 90.
    expect(dropOldest(context, limits, { keep: 2, fixed: 60 }).dropped).toBe(2)
  })
})

describe('sizeBetweenSteps', () => {
  const context: ModelContext = {
    instructions: 'Be brief.',
    messages: [
      { role: 'user', content: 'x'.repeat(400) },
      { role: 'assistant', content: 'y'.repeat(40) },
    ],
  }

  it('starts from the last call’s count and estimates what’s been added since', () => {
    const added = sizeBetweenSteps({ instructions: undefined, messages: context.messages.slice(1) }, null)
    expect(sizeBetweenSteps(context, { tokens: 500, through: 1 })).toBe(500 + added)
    expect(sizeBetweenSteps(context, { tokens: 500, through: 2 })).toBe(500)
  })

  it('estimates throughout without a count, with the tools’ definitions, which a count has already', () => {
    expect(sizeBetweenSteps(context, null)).toBeGreaterThan(100)
    expect(sizeBetweenSteps(context, null, 300)).toBe(sizeBetweenSteps(context, null) + 300)
    expect(sizeBetweenSteps(context, { tokens: 500, through: 2 }, 300)).toBe(500)
  })
})
