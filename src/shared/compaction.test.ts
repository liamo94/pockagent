import { describe, expect, it } from 'vitest'
import { canCompact, compactionRange, latestSummary } from './compaction'
import { textParts } from './message-parts'
import type { Message } from './types'

const message = (role: Message['role'], text = 'x', extra: Partial<Message> = {}): Message => ({
  id: text,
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

describe('latestSummary', () => {
  it('only counts a summary that finished with some text', () => {
    const done = message('summary', 'They said hi.')
    expect(latestSummary([message('user'), done, message('user')])).toBe(1)
    expect(latestSummary([message('summary', '')])).toBe(-1)
    expect(latestSummary([message('summary', 'half', { status: 'stopped' })])).toBe(-1)
  })
})

describe('compactionRange', () => {
  it('covers what came after the last summary, up to your latest message', () => {
    const chat = [message('user'), message('assistant'), message('summary', 's'), message('user'), message('assistant')]
    expect(compactionRange([...chat, message('user'), message('assistant')])).toEqual({ from: 3, to: 5 })
  })

  it('is null when only your latest message is new, so the UI hides Compact', () => {
    expect(canCompact([])).toBe(false)
    expect(canCompact([message('user'), message('assistant')])).toBe(false)
    expect(canCompact([message('user'), message('summary', 's'), message('user'), message('assistant')])).toBe(false)
    expect(canCompact([message('user'), message('assistant'), message('user')])).toBe(true)
  })
})
