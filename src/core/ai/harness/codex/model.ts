import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import { typedCommand } from '@shared/plugins'
import { SKILL_KEY } from '../../skills/skill-key'
import type { ModelInfo, ReasoningLevel } from '@shared/types'
import { toClaudeInput, toWorkInput, type ClaudeContent } from '../claude-code/model'
import {
  HARNESS_METADATA,
  type HarnessCallMetadata,
  type HarnessWeb,
  type HarnessWork,
  type SearchesWeb,
  type WorksInFolder,
} from '../work'
import { codexItemCall } from './tools'

/**
 * Codex as an AI SDK model (9.13), the way Claude Code is one (claude-code/model.ts): your ChatGPT
 * plan through the `codex` app you've signed in to. Plain chat sends the chat as a transcript in one
 * message; working in a folder, Codex runs its own loop there and its commands and edits come
 * through as calls it ran, asking you first through `codex app-server`'s approval requests.
 */

/** One of Codex's notifications, as the turn goes. */
export interface CodexEvent {
  method: string
  params: unknown
}

/**
 * What Codex is given: one message's pieces (`UserInput` in its protocol). A `skill` is one of
 * Codex's own, which it loads from its SKILL.md as its own `$` would.
 */
export type CodexInput =
  | { type: 'text'; text: string; text_elements: [] }
  | { type: 'image'; url: string }
  | { type: 'skill'; name: string; path: string }

/** Runs one Codex turn. Injected so tests don't need the real app. */
export type RunCodex = (input: {
  system: string
  content: CodexInput[]
  /** Codex's reasoning effort, when one is asked for. */
  effort?: string
  abortSignal?: AbortSignal
  work?: HarnessWork
  /** Plain chat with its web search (12.22). */
  web?: HarnessWeb
  /** Codex's own code review (`/code-review`), then what you typed after it, if anything. */
  review?: { followUp: string }
}) => { events: AsyncIterable<CodexEvent>; denied: ReadonlySet<string> }

/**
 * Whether the message you sent is `/code-review`, which Codex does as its own review (core/ai/
 * review.ts), and what you typed after it, which goes once the review is done: a review takes
 * what to look at, not instructions, and Codex's `custom` target would replace the changes.
 */
export function reviewAsked(prompt: LanguageModelV4Prompt): { followUp: string } | null {
  const last = prompt.findLast((m) => m.role === 'user')
  if (!last || typeof last.content === 'string') return null
  // What you typed is the last text part: attachments come before it (build-context.ts).
  const text = last.content.findLast((part) => part.type === 'text')
  const typed = text?.type === 'text' ? typedCommand(text.text) : null
  return typed?.name === 'code-review' ? { followUp: typed.rest.trim() } : null
}

/** The thinking levels Codex takes that pockagent has names for; its own `ultra` and the rest aren't offered. */
const LEVELS: ReasoningLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** A model from Codex's list, as pockagent shows it. */
export function codexModelInfo(model: {
  id: string
  displayName: string
  description: string
  supportedReasoningEfforts: { reasoningEffort: string }[]
}): ModelInfo {
  const levels = model.supportedReasoningEfforts
    .map((e) => e.reasoningEffort as ReasoningLevel)
    .filter((level) => LEVELS.includes(level))
  return {
    providerId: 'codex',
    modelId: model.id,
    name: model.displayName,
    about: model.description,
    billing: 'plan',
    capabilities: levels.length ? { reasoning: true, reasoningLevels: levels } : { reasoning: false },
  }
}

/** The AI SDK's reasoning level as Codex's effort: Minimal is Low; Off and the default go without. */
const effortOf = (reasoning: LanguageModelV4CallOptions['reasoning']): string | undefined =>
  reasoning === 'minimal' ? 'low' : reasoning && LEVELS.includes(reasoning as ReasoningLevel) ? reasoning : undefined

/**
 * Codex's own skill picked for the message, as build-context writes it: `<skill name="…" path="…"
 * key="…">` with its SKILL.md after. Ours have no path, and go as text, and so does one without
 * this launch's key (skill-key.ts), which pockagent didn't write.
 */
const CODEX_SKILL = new RegExp(`<skill name="([^"]*)" path="([^"]*)" key="${SKILL_KEY}">\n[\\s\\S]*?\n</skill>`, 'g')

const unattribute = (value: string): string => value.replace(/&quot;/g, '"').replace(/&amp;/g, '&')

/** A text block as Codex's input: its own skills as `skill` pieces, the text around them as text. */
export function codexText(text: string): CodexInput[] {
  const pieces: CodexInput[] = []
  const plain = (value: string): void => {
    if (value.trim()) pieces.push({ type: 'text', text: value.replace(/^\n+|\n+$/g, ''), text_elements: [] })
  }
  let from = 0
  for (const match of text.matchAll(CODEX_SKILL)) {
    plain(text.slice(from, match.index))
    pieces.push({ type: 'skill', name: unattribute(match[1]!), path: unattribute(match[2]!) })
    from = match.index + match[0].length
  }
  if (from === 0) return [{ type: 'text', text, text_elements: [] }]
  plain(text.slice(from))
  return pieces
}

/** Claude Code's message blocks, which the transcript is built from, as Codex's input pieces. */
function toCodex(content: ClaudeContent): CodexInput[] {
  return content.flatMap((block): CodexInput[] => {
    if (block.type === 'text') return codexText(block.text)
    if (block.type === 'image' && block.source.type === 'base64') {
      return [{ type: 'image', url: `data:${block.source.media_type};base64,${block.source.data}` }]
    }
    return [{ type: 'text', text: '[An attachment that couldn’t be sent to Codex]', text_elements: [] }]
  })
}

/** How much of a running command's output shows as it prints: its last 4,000 characters. */
const PRINTED_KEPT = 4000

/** Codex's count of tokens: input includes what was read from the cache, output its reasoning. */
interface Count {
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  reasoningOutputTokens: number
}

/**
 * What a turn used. Codex says after each model call what that call used (`last`) and what the
 * thread has used so far (`total`); a turn that ran commands makes several calls, so it's what the
 * total grew by since the turn began: the latest total, less the first count's total before its call.
 */
export function turnCount(first: { total: Count; last: Count }, latest: { total: Count }): Count {
  const before = (key: keyof Count): number => first.total[key] - first.last[key]
  return {
    inputTokens: latest.total.inputTokens - before('inputTokens'),
    cachedInputTokens: latest.total.cachedInputTokens - before('cachedInputTokens'),
    outputTokens: latest.total.outputTokens - before('outputTokens'),
    reasoningOutputTokens: latest.total.reasoningOutputTokens - before('reasoningOutputTokens'),
  }
}

function usageOf(last?: Count): LanguageModelV4Usage {
  if (!last)
    return {
      inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: undefined, text: undefined, reasoning: undefined },
    }
  return {
    inputTokens: {
      total: last.inputTokens,
      noCache: last.inputTokens - last.cachedInputTokens,
      cacheRead: last.cachedInputTokens,
      cacheWrite: 0,
    },
    outputTokens: {
      total: last.outputTokens,
      text: last.outputTokens - last.reasoningOutputTokens,
      reasoning: last.reasoningOutputTokens,
    },
  }
}

interface Item {
  type: string
  id: string
  text?: string
  [field: string]: unknown
}

/**
 * Codex's notifications as AI SDK stream parts: its message as text, its reasoning summary as
 * reasoning, and, working in a folder, its commands, edits, searches and MCP calls as calls it ran.
 */
export async function* codexStreamParts(
  events: AsyncIterable<CodexEvent>,
  /** Working in a folder, or (no folder) plain chat with the web (12.22), where only its searches come. */
  work?: { folder?: string; denied?: ReadonlySet<string> },
): AsyncGenerator<LanguageModelV4StreamPart> {
  yield { type: 'stream-start', warnings: [] }
  const open = new Map<string, 'text' | 'reasoning'>()
  const streamed = new Set<string>()
  const called = new Set<string>()
  /** A running command's output so far, by item, as it prints. */
  const printed = new Map<string, string>()
  let plans = 0
  let first: { total: Count; last: Count } | undefined
  let usage: Count | undefined
  for await (const { method, params } of events) {
    const p = params as {
      itemId?: string
      delta?: string
      item?: Item
      tokenUsage?: { total: Count; last: Count }
      turn?: { status: string; error?: { message: string } | null }
      error?: { message?: string }
      message?: string
      willRetry?: boolean
      plan?: unknown[]
      explanation?: string | null
    }
    if (method === 'item/agentMessage/delta' && p.itemId && p.delta) {
      if (!open.has(p.itemId)) {
        open.set(p.itemId, 'text')
        yield { type: 'text-start', id: p.itemId }
      }
      streamed.add(p.itemId)
      yield { type: 'text-delta', id: p.itemId, delta: p.delta }
    } else if (method === 'item/reasoning/summaryTextDelta' && p.itemId && p.delta) {
      if (!open.has(p.itemId)) {
        open.set(p.itemId, 'reasoning')
        yield { type: 'reasoning-start', id: p.itemId }
      }
      yield { type: 'reasoning-delta', id: p.itemId, delta: p.delta }
    } else if ((method === 'item/started' || method === 'item/completed') && p.item) {
      const item = p.item
      if (method === 'item/completed' && open.has(item.id)) {
        yield { type: open.get(item.id) === 'text' ? 'text-end' : 'reasoning-end', id: item.id }
        open.delete(item.id)
      } else if (method === 'item/completed' && item.type === 'agentMessage' && item.text && !streamed.has(item.id)) {
        // A message that came whole, without deltas.
        yield { type: 'text-start', id: item.id }
        yield { type: 'text-delta', id: item.id, delta: item.text }
        yield { type: 'text-end', id: item.id }
      }
      const call = work ? codexItemCall(item, work.folder ?? '') : null
      if (!call) continue
      if (!called.has(item.id)) {
        called.add(item.id)
        // Its search shows as a provider's search does (12.22).
        const metadata: HarnessCallMetadata = {
          summary: call.summary,
          ...(call.toolName === 'web_search' && { search: true as const }),
        }
        yield {
          type: 'tool-call',
          toolCallId: item.id,
          toolName: call.toolName,
          input: JSON.stringify(call.input),
          providerExecuted: true,
          dynamic: true,
          providerMetadata: { [HARNESS_METADATA]: { ...metadata } },
        }
      }
      // Done: what it returned. One you said no to keeps its no.
      if (method === 'item/completed' && !work!.denied?.has(item.id)) {
        yield {
          type: 'tool-result',
          toolCallId: item.id,
          toolName: call.toolName,
          result: call.output ?? '',
          ...(call.failed && { isError: true }),
          dynamic: true,
        }
      }
    } else if (method === 'item/commandExecution/outputDelta' && work && p.itemId && p.delta && called.has(p.itemId)) {
      // What a command prints, as it prints, so a long test run doesn't look stuck. The finished
      // item's output replaces it.
      const sofar = (printed.get(p.itemId) ?? '') + p.delta
      printed.set(p.itemId, sofar)
      yield {
        type: 'tool-result',
        toolCallId: p.itemId,
        toolName: 'shell',
        result: sofar.length > PRINTED_KEPT ? `…${sofar.slice(-PRINTED_KEPT)}` : sofar,
        dynamic: true,
        // Not finished: the AI SDK drops `preliminary` from a provider's result, so it's said here.
        providerMetadata: { [HARNESS_METADATA]: { printing: true } },
      }
    } else if (method === 'turn/plan/updated' && work && Array.isArray(p.plan)) {
      // Its plan, the whole list each time: a call of its own, shown as a checklist.
      const id = `plan-${++plans}`
      const input = { plan: p.plan, ...(p.explanation && { explanation: p.explanation }) }
      yield {
        type: 'tool-call',
        toolCallId: id,
        toolName: 'update_plan',
        input: JSON.stringify(input),
        providerExecuted: true,
        dynamic: true,
        providerMetadata: { [HARNESS_METADATA]: { summary: 'Update its plan' } },
      }
      yield { type: 'tool-result', toolCallId: id, toolName: 'update_plan', result: 'Plan updated', dynamic: true }
    } else if (method === 'thread/tokenUsage/updated' && p.tokenUsage) {
      first ??= p.tokenUsage
      usage = turnCount(first, p.tokenUsage)
    } else if (method === 'error' && !p.willRetry) {
      throw new Error(p.error?.message ?? p.message ?? 'Codex couldn’t answer.')
    } else if (method === 'turn/completed' && p.turn) {
      for (const [id, kind] of open) yield { type: kind === 'text' ? 'text-end' : 'reasoning-end', id }
      if (p.turn.status === 'failed') throw new Error(p.turn.error?.message ?? 'Codex couldn’t answer.')
      yield {
        type: 'finish',
        usage: usageOf(usage),
        finishReason: { unified: p.turn.status === 'interrupted' ? 'other' : 'stop', raw: p.turn.status },
      }
      return
    }
  }
  throw new Error('Codex stopped without replying.')
}

/** Codex as an AI SDK model. `withWork` gives a copy that works in a folder with its tools (9.13). */
export class CodexModel implements LanguageModelV4, WorksInFolder, SearchesWeb {
  readonly specificationVersion = 'v4'
  readonly provider = 'codex'
  readonly supportedUrls = {}

  constructor(
    readonly modelId: string,
    private runCodex: RunCodex,
    private readonly work?: HarnessWork,
    private readonly web?: HarnessWeb,
  ) {}

  withWork(work: HarnessWork): CodexModel {
    return new CodexModel(this.modelId, this.runCodex, work)
  }

  /** A copy that searches the web in plain chat (12.22), with Codex's own search. */
  withWeb(web: HarnessWeb): CodexModel {
    return new CodexModel(this.modelId, this.runCodex, undefined, web)
  }

  doStream(options: LanguageModelV4CallOptions) {
    return Promise.resolve(this.run(options))
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream, request } = this.run(options)
    let reply = ''
    let usage: LanguageModelV4Usage | undefined
    let finishReason: LanguageModelV4FinishReason = { unified: 'other', raw: undefined }
    for await (const part of stream) {
      if (part.type === 'text-delta') reply += part.delta
      else if (part.type === 'error') throw part.error
      else if (part.type === 'finish') ({ usage, finishReason } = part)
    }
    const content: LanguageModelV4Content[] = [{ type: 'text', text: reply }]
    return { content, finishReason, usage: usage ?? usageOf(), request, warnings: [] }
  }

  private run(options: LanguageModelV4CallOptions) {
    const work = this.work
    const prompt: LanguageModelV4Prompt = options.prompt
    const { system, content } = work ? toWorkInput(prompt, !!work.sessionId, work.note) : toClaudeInput(prompt)
    const effort = effortOf(options.reasoning)
    const input = toCodex(content)
    // Only where it works in the folder, which a review reads.
    const review = work ? reviewAsked(prompt) : null
    const run = this.runCodex({
      system,
      content: input,
      ...(effort && { effort }),
      ...(options.abortSignal && { abortSignal: options.abortSignal }),
      ...(work && { work }),
      ...(!work && this.web && { web: this.web }),
      ...(review && { review }),
    })
    const parts = codexStreamParts(
      run.events,
      // Plain chat shows its calls too when it searches, or has ours (15.12).
      work
        ? { folder: work.folder, denied: run.denied }
        : this.web?.search || this.web?.tools?.length
          ? { denied: run.denied }
          : undefined,
    )
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        try {
          const next = await parts.next()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        } catch (error) {
          controller.enqueue({ type: 'error', error })
          controller.close()
        }
      },
      async cancel() {
        await parts.return(undefined)
      },
    })
    const working = work && { cwd: work.folder, ...(work.sessionId && { resume: work.sessionId }) }
    return { stream, request: { body: { system, input, ...(effort && { effort }), ...working } } }
  }
}
