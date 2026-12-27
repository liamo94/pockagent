import { describe, expect, it } from 'vitest'
import {
  canThink,
  leastThinking,
  levelToSend,
  recordedReasoning,
  requestThinking,
  roomFor,
  sentReasoning,
  THINKING_ROOM,
  thinkingLevels,
  thinkingNote,
} from './reasoning'
import type { ReasoningLevel } from './types'

const thinks = { capabilities: { reasoning: true } }
const takes = (...reasoningLevels: ReasoningLevel[]) => ({ capabilities: { reasoning: true, reasoningLevels } })

describe('canThink', () => {
  it('is only true when the catalogue says so', () => {
    expect(canThink(thinks)).toBe(true)
    expect(canThink({ capabilities: { reasoning: false } })).toBe(false)
    expect(canThink({})).toBe(false)
    expect(canThink(null)).toBe(false)
  })
})

describe('thinkingLevels', () => {
  it('offers the short list, Max included, when the provider doesn’t say', () => {
    expect(thinkingLevels(thinks)).toEqual(['provider-default', 'none', 'low', 'medium', 'high', 'max'])
  })

  it('leaves out what the provider says the model doesn’t take', () => {
    expect(thinkingLevels(takes('low', 'high'))).toEqual(['provider-default', 'low', 'high'])
  })

  it('adds the model’s highest level when the short list leaves it out, in its place', () => {
    // Picked or not: stepping down from Extra high mustn't leave no way back to it.
    const grok = takes('low', 'medium', 'high', 'xhigh')
    const row = ['provider-default', 'low', 'medium', 'high', 'xhigh']
    expect(thinkingLevels(grok)).toEqual(row)
    expect(thinkingLevels(grok, 'high')).toEqual(row)
    // A chat at Max on it sends Extra high (levelToSend).
    expect(thinkingLevels(grok, levelToSend('max', grok))).toEqual(row)
  })

  it('adds the level being sent when the short list leaves it out, in its place', () => {
    expect(thinkingLevels(thinks, 'minimal')).toEqual([
      'provider-default',
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'max',
    ])
    expect(thinkingLevels(thinks, 'high')).toEqual(['provider-default', 'none', 'low', 'medium', 'high', 'max'])
  })
})

describe('levelToSend', () => {
  it('sends the chat’s level to a model that thinks', () => {
    expect(levelToSend('high', thinks)).toBe('high')
    expect(levelToSend('none', thinks)).toBe('none')
  })

  it('sends nothing to a model that can’t, or isn’t known to', () => {
    expect(levelToSend('high', { capabilities: { reasoning: false } })).toBe('provider-default')
    expect(levelToSend('high', undefined)).toBe('provider-default')
  })

  it('steps a level the model lacks down, or up when nothing is below', () => {
    expect(levelToSend('max', takes('low', 'medium', 'high'))).toBe('high')
    expect(levelToSend('medium', takes('low', 'high'))).toBe('low')
    expect(levelToSend('none', takes('low', 'high'))).toBe('low')
  })

  it('never steps a level that asks for thinking down to Off', () => {
    // Haiku 4.5 on Claude Code takes only Off: anything else is its own default, thinking.
    expect(levelToSend('high', takes('none'))).toBe('provider-default')
    expect(levelToSend('low', takes('none', 'medium'))).toBe('medium')
    expect(levelToSend('none', takes('none'))).toBe('none')
  })
})

describe('leastThinking', () => {
  it('asks a model that thinks for Off, and leaves one that can’t alone', () => {
    // Off even where the model lacks it: the SDK raises it to the lowest the model takes.
    expect(leastThinking(thinks)).toBe('none')
    // Where the provider lists the levels, the lowest it takes: a Claude Code model without Off.
    expect(leastThinking(takes('low', 'high'))).toBe('low')
    expect(leastThinking(takes('none', 'low'))).toBe('none')
    expect(leastThinking({ capabilities: { reasoning: false } })).toBe('provider-default')
    expect(leastThinking(undefined)).toBe('provider-default')
  })
})

describe('sentReasoning', () => {
  it('reads Anthropic’s effort, budget and off', () => {
    expect(sentReasoning({ thinking: { type: 'adaptive' }, output_config: { effort: 'high' } })).toEqual({
      level: 'high',
    })
    expect(sentReasoning({ thinking: { type: 'enabled', budget_tokens: 16000 } })).toEqual({ budget: 16000 })
    expect(sentReasoning({ thinking: { type: 'disabled' } })).toEqual({ level: 'none' })
    expect(sentReasoning({ thinking: { type: 'between_tools' } })).toEqual({ level: 'minimal' })
  })

  it('reads Gemini’s thinking level, budget and off', () => {
    expect(sentReasoning({ generationConfig: { thinkingConfig: { thinkingLevel: 'high' } } })).toEqual({
      level: 'high',
    })
    expect(sentReasoning({ generationConfig: { thinkingConfig: { thinkingBudget: 8192 } } })).toEqual({ budget: 8192 })
    expect(sentReasoning({ generationConfig: { thinkingConfig: { thinkingBudget: 0 } } })).toEqual({ level: 'none' })
    expect(sentReasoning({ generationConfig: { temperature: 1 } })).toBeNull()
  })

  it('reads Ollama’s on and off, on as Medium', () => {
    expect(sentReasoning({ think: false })).toEqual({ level: 'none' })
    expect(sentReasoning({ think: true })).toEqual({ level: 'medium' })
  })

  it('reads OpenAI’s, Claude Code’s and Mock’s', () => {
    expect(sentReasoning({ reasoning: { effort: 'low' } })).toEqual({ level: 'low' })
    expect(sentReasoning({ reasoning_effort: 'medium' })).toEqual({ level: 'medium' })
    expect(sentReasoning({ effort: 'max' })).toEqual({ level: 'max' })
  })

  it('is null when the body says nothing about thinking', () => {
    expect(sentReasoning({ model: 'x', messages: [] })).toBeNull()
    expect(sentReasoning(undefined)).toBeNull()
    expect(sentReasoning({ effort: 'loads' })).toBeNull()
  })
})

describe('thinkingNote', () => {
  it('says what was sent when it isn’t what was asked', () => {
    expect(thinkingNote({ asked: 'max', sent: 'high' }, 'max')).toEqual({
      text: 'Thinking: High',
      hint: 'You asked for Max and it was sent High: the model doesn’t take Max, or a limit lowered it.',
    })
  })

  it('says the level when the chat has moved on from it', () => {
    expect(thinkingNote({ asked: 'high', sent: 'high' }, 'low')?.text).toBe('Thinking: High')
    expect(thinkingNote({ asked: 'high', sent: null }, 'low')?.text).toBe('Thinking: High')
  })

  it('says nothing when it’s the chat’s level, or the model’s default', () => {
    expect(thinkingNote({ asked: 'high', sent: 'high' }, 'high')).toBeNull()
    expect(thinkingNote({ asked: 'provider-default', sent: null }, 'high')).toBeNull()
    expect(thinkingNote(null, 'high')).toBeNull()
  })
})

describe('requestThinking', () => {
  it('shows the level asked and what the provider was sent', () => {
    expect(requestThinking({ reasoning: 'high' }, { output_config: { effort: 'high' } })).toBe('High')
    expect(requestThinking({ reasoning: 'max' }, { reasoning_effort: 'high' })).toBe('Max, sent as High')
    expect(requestThinking({ reasoning: 'high' }, { thinking: { type: 'enabled', budget_tokens: 51200 } })).toBe(
      'High, as a 51,200-token budget',
    )
  })

  it('is null for the model’s default', () => {
    expect(requestThinking({ reasoning: 'provider-default' }, {})).toBeNull()
    expect(requestThinking({}, {})).toBeNull()
    expect(recordedReasoning({})).toBe('provider-default')
  })
})

describe('roomFor', () => {
  it('leaves room for thinking only where a side job can’t turn it off', () => {
    expect(roomFor(30, 'none')).toBe(30)
    expect(roomFor(30, 'provider-default')).toBe(30)
    expect(roomFor(30, 'minimal')).toBe(30 + THINKING_ROOM)
  })
})
