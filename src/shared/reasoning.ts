import type { ModelInfo, ReasoningLevel, ReplyReasoning } from './types'

/**
 * How hard a model thinks before it answers. A chat saves one of these levels; the AI SDK turns it
 * into each provider's own setting, and the request says what that came to. See
 * docs/concepts/reasoning.md.
 */

/** Every level, lowest first: the AI SDK's order, which it steps through when a model lacks one. */
const ORDER: ReasoningLevel[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** Every level a chat can save, the provider's default first. */
export const REASONING_LEVELS = ['provider-default', ...ORDER] as [ReasoningLevel, ...ReasoningLevel[]]

const NAMES: Record<ReasoningLevel, string> = {
  'provider-default': 'Default',
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
}

/** The levels the "Thinking" picker offers. Minimal and Extra high barely differ from their neighbours. */
export const THINKING_LEVELS: ReasoningLevel[] = ['provider-default', 'none', 'low', 'medium', 'high', 'max']

export const thinkingName = (level: ReasoningLevel): string => NAMES[level]

/** The model can think, as far as the catalogue (or Claude Code) knows. Unknown counts as no. */
export const canThink = (model: Pick<ModelInfo, 'capabilities'> | null | undefined): boolean =>
  model?.capabilities?.reasoning === true

/**
 * The levels to offer for a model: the picker's list, less any the provider says the model doesn't
 * take. Claude Code says (Off only for models that can stop thinking); for the rest, the SDK steps
 * a missing level down itself. Two more join the list in their place when it leaves them out: the
 * model's highest, so a model that tops out at Extra high offers it where Max would be, and
 * `sent`, the level the chat sends it (levelToSend), so the picker can show it picked and step
 * from it (a chat at Minimal from another model).
 */
export function thinkingLevels(
  model: Pick<ModelInfo, 'capabilities'> | null | undefined,
  sent?: ReasoningLevel,
): ReasoningLevel[] {
  const takes = model?.capabilities?.reasoningLevels
  const offered = THINKING_LEVELS.filter((level) => level === 'provider-default' || !takes || takes.includes(level))
  const highest = takes && ORDER.findLast((level) => takes.includes(level))
  const extra = [sent, highest].filter((level) => level && !offered.includes(level))
  return extra.length ? REASONING_LEVELS.filter((level) => extra.includes(level) || offered.includes(level)) : offered
}

/**
 * The level to send a model for a chat's level. Nothing for a model that can't think, since the
 * picker is hidden then and the level waits for a model that can. Where the provider lists what a
 * model takes, a missing level goes to the nearest one below it, or above if none is: the same
 * rule the AI SDK uses for the providers it knows. Never down to Off, though: a level that asks
 * for thinking goes up instead, or to the model's default (Haiku 4.5 on Claude Code takes Off and
 * nothing else).
 */
export function levelToSend(level: ReasoningLevel, model: Pick<ModelInfo, 'capabilities'> | undefined): ReasoningLevel {
  if (level === 'provider-default' || !canThink(model)) return 'provider-default'
  const takes = model?.capabilities?.reasoningLevels
  if (!takes || takes.includes(level)) return level
  const at = ORDER.indexOf(level)
  const below = ORDER.slice(1, at).reverse()
  const above = ORDER.slice(at + 1)
  return [...below, ...above].find((candidate) => takes.includes(candidate)) ?? 'provider-default'
}

/**
 * The level for a side job, like a title or a summary: Off, or the lowest the model takes where it
 * can't stop (a Claude Code model's Low; the SDK raises gpt-5-nano's to Minimal itself), and
 * nothing for a model that can't think. A small model given the default may spend a title's few
 * tokens thinking and write nothing.
 */
export const leastThinking = (model: Pick<ModelInfo, 'capabilities'> | undefined): ReasoningLevel =>
  levelToSend('none', model)

/** What a side job adds to its longest reply for a model that thinks even at its least. */
export const THINKING_ROOM = 1024

/**
 * The longest reply for a side job wanting `answer` tokens at `level` (leastThinking): more for a
 * model that can't stop thinking, since the thinking counts towards it. 7.8 found a title's 30
 * tokens all spent thinking on an OpenRouter model that has to think, and no title written.
 */
export const roomFor = (answer: number, level: ReasoningLevel): number =>
  level === 'none' || level === 'provider-default' ? answer : answer + THINKING_ROOM

const isLevel = (value: unknown): value is ReasoningLevel =>
  typeof value === 'string' && (ORDER as string[]).includes(value)

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined

/**
 * What a request body says about thinking, in each provider's own words. This is the setting after
 * the SDK has translated (and maybe stepped down) the level it was given:
 *
 * - Anthropic: `output_config.effort` for models that pick their own budget (adaptive thinking),
 *   `thinking.budget_tokens` for older ones, `thinking.type: 'disabled'` for off. A model that
 *   can't stop thinking gets `between_tools` for Off, which we call Minimal.
 * - OpenAI: `reasoning.effort` (Responses API) or `reasoning_effort` (Chat Completions).
 * - OpenRouter: `reasoning.effort`, which it passes on in each model's own terms.
 * - Gemini: `generationConfig.thinkingConfig`, with `thinkingLevel` for Gemini 3 and later, and
 *   `thinkingBudget` before that (0 is off).
 * - Ollama: `think`, only on or off. On counts as Medium, the level its picker offers for it.
 * - LM Studio: `reasoning_effort`, which it takes only as `none` or on.
 * - Claude Code and Mock: `effort` and `reasoning_effort`, which we put in the bodies they report,
 *   and Claude Code's Off as Anthropic's `thinking.type: 'disabled'`.
 *
 * Null when it says nothing: the provider's default.
 */
export function sentReasoning(body: unknown): { level?: ReasoningLevel; budget?: number } | null {
  const sent = record(body)
  if (!sent) return null
  const thinking = record(sent.thinking)
  const gemini = record(record(sent.generationConfig)?.thinkingConfig)
  const effort =
    record(sent.output_config)?.effort ??
    record(sent.reasoning)?.effort ??
    sent.reasoning_effort ??
    sent.effort ??
    gemini?.thinkingLevel
  if (thinking?.type === 'disabled' || gemini?.thinkingBudget === 0 || sent.think === false) return { level: 'none' }
  if (thinking?.type === 'between_tools') return { level: 'minimal' }
  if (isLevel(effort)) return { level: effort }
  if (sent.think === true) return { level: 'medium' }
  if (typeof thinking?.budget_tokens === 'number') return { budget: thinking.budget_tokens }
  if (typeof gemini?.thinkingBudget === 'number' && gemini.thinkingBudget > 0) return { budget: gemini.thinkingBudget }
  return null
}

/** What a reply's thinking was, for its notes: only said when it isn't what the chat asked for now. */
export function thinkingNote(
  reasoning: ReplyReasoning | null,
  chatLevel: ReasoningLevel,
): { text: string; hint: string } | null {
  if (!reasoning || reasoning.asked === 'provider-default') return null
  const { asked, sent } = reasoning
  if (sent && sent !== asked) {
    return {
      text: `Thinking: ${thinkingName(sent)}`,
      hint: `You asked for ${thinkingName(asked)} and it was sent ${thinkingName(sent)}: the model doesn’t take ${thinkingName(asked)}, or a limit lowered it.`,
    }
  }
  if (asked === chatLevel) return null
  return { text: `Thinking: ${thinkingName(asked)}`, hint: 'Written at a different thinking level from the chat’s now' }
}

/** The level a recorded request asked the SDK for, or the provider's default when it asked none. */
export function recordedReasoning(call: unknown): ReasoningLevel {
  const asked = record(call)?.reasoning
  return isLevel(asked) ? asked : 'provider-default'
}

/** The inspector's Thinking line: the level a request asked for, and what the provider was sent. */
export function requestThinking(call: unknown, body: unknown): string | null {
  const asked = recordedReasoning(call)
  if (asked === 'provider-default') return null
  const sent = sentReasoning(body)
  const budget = sent?.budget ? `, as a ${sent.budget.toLocaleString('en-US')}-token budget` : ''
  if (!sent?.level || sent.level === asked) return `${thinkingName(asked)}${budget}`
  return `${thinkingName(asked)}, sent as ${thinkingName(sent.level)}`
}
