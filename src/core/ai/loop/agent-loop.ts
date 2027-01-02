import { setTimeout as sleep } from 'node:timers/promises'
import {
  jsonSchema,
  Output,
  streamText,
  tool as sdkTool,
  type JSONValue,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ProviderMetadata,
  type ToolResultPart,
  type ToolSet,
} from 'ai'
import { sentReasoning } from '@shared/reasoning'
import type {
  AllowedBy,
  FinishReason,
  ReasoningLevel,
  ReplyFormat,
  SubagentRun,
  TokenUsage,
  ToolState,
} from '@shared/types'
import { deniedText, type Approver } from '../tools/approval'
import type { Tool } from '../tools/tool'
import type { ModelContext } from '../context/build-context'
import type { CountedInput } from '../context/compaction'
import { planRetry } from '../retry'
import { LEAST_RETRY, retryLimits, SilenceError, Watchdog, type SilenceLimits } from '../stream-watchdog'
import { HARNESS_METADATA, type HarnessCallMetadata } from '../harness/work'
import { chargedPerCall, fromSdkUsage, NO_USAGE, sumUsage } from '../usage'

/**
 * The agent loop: the idea behind Claude Code, Codex and every other agent.
 *
 *   1. Send the conversation to the model, along with the tools it may use.
 *   2. If the reply asks for tools, run them and add the results to the conversation.
 *   3. Go back to 1. Stop when a reply asks for no tools.
 *
 * Plain chat is the same loop with no tools: it stops after one step. The AI SDK can run this
 * loop for you (`stopWhen`); we write it out because it's the part worth understanding, and
 * because approvals need to sit in the middle of it. See docs/concepts/agent-loop.md.
 */

/** What happens during a run, in order. ChatRunner turns these into message parts. */
export type AgentEvent =
  /** A piece of the reply's words. `step`: which of the run's model calls wrote it, from 1. */
  | { type: 'text'; text: string; step?: number }
  /** A piece of thinking. Empty when the model starts thinking, before any of it arrives. */
  | { type: 'reasoning'; text: string; step?: number }
  | {
      type: 'tool-call'
      toolCallId: string
      toolName: string
      input: unknown
      state: ToolState
      /** It runs at the provider (its web search, 9.4), not here. */
      provider?: true
      /**
       * The harness ran it with its own tools (Claude Code in a folder, 9.12): it shows and asks as
       * ours do, but the harness runs it and keeps its result.
       */
      harness?: true
      /** The call in a few words, for its card (Tool.describe). */
      summary?: string
      /** Which of the run's model calls asked for it, from 1. */
      step: number
      /**
       * Anthropic's `caller` on the call (the model called it directly, or its code did), kept to
       * send back as it came: a later request that leaves it out no longer starts the same, and
       * misses the prompt cache from there.
       */
      caller?: unknown
      /** A harness's subagent's call: the hand-off it ran under (ToolPart.parent). */
      parent?: string
    }
  /**
   * How a subagent a harness's hand-off started is getting on, by the hand-off's call ID: changes
   * to merge into what's known (ToolPart.subagent).
   */
  | { type: 'subagent'; toolCallId: string; change: Partial<SubagentRun> }
  /** A page the provider's search drew on (9.4). */
  | { type: 'source'; url: string; title?: string }
  /** The provider's search suggestions for this call, as its own HTML (Gemini's): shown, never saved. */
  | { type: 'search-suggestions'; html: string }
  /** Your message from between steps went to the model, before this step (9.5). */
  | { type: 'steer'; text: string }
  /**
   * A harness's turn ended with commands still running in the background, and the reply waits for
   * them (`on`: what they're called, shared/chat-status.ts; `subagent`: one is); null once a
   * turn starts again.
   */
  | { type: 'waiting'; on: string | null; subagent?: true }
  | {
      type: 'tool-state'
      toolCallId: string
      state: ToolState
      output?: unknown
      error?: string
      reason?: string
      /** It asks though you'd allowed it: the reply has read outside text since (9.19). */
      askedAgain?: true
      /** It asks whatever you allowed: it could read a secret you gave (request_secret). */
      readsSecret?: true
      /** It asks every time, so it can't be allowed for the chat (Tool.asksFor). */
      asksEachTime?: true
      /** What its card says, when that's more than its row said (Tool.asksFor). */
      summary?: string
      /** What allowing it in the chat covers: fetch's site (9.4). */
      scope?: string
      /** Who let it run, once it does (9.3). */
      allowedBy?: AllowedBy
      /**
       * Its input as the harness asked about it, when that says more than the call did: Claude
       * Code's ExitPlanMode reads its plan from the plan file (2.1.352), so only the question has it.
       */
      input?: unknown
    }
  /** A model call failed before saying anything; trying again after `delay` ms. */
  | { type: 'retrying'; attempt: number; delay: number; reason: string }
  /**
   * A model call finished, with what it used as the provider counted it. A run that stops or fails
   * later keeps these, and only has to estimate the call that broke off.
   */
  | { type: 'step-usage'; usage: TokenUsage }
  /**
   * A model call went out, and this is the thinking level its request carried once the SDK put
   * `reasoning` into the provider's words (null when it carried none). See shared/reasoning.ts.
   */
  | { type: 'sent'; reasoning: ReasoningLevel | null }

export interface AgentRun {
  chatId: string
  /** The reply being written, for tools that keep something with it (make_image's picture, 14.6). */
  messageId?: string
  model: LanguageModel
  instructions: string | undefined
  messages: ModelMessage[]
  tools: Tool[]
  approve: Approver
  signal: AbortSignal
  reasoning?: ReasoningLevel
  /**
   * The shape the reply has to fit (structured output). The provider holds the model to it: the
   * request carries the schema, and the JSON streams in as text. See docs/concepts/structured-output.md.
   */
  output?: ReplyFormat
  /** A safety stop so a confused model can't loop forever: then it asks to keep going (9.5). */
  maxSteps?: number
  /**
   * What you sent while the reply was between steps (9.5), taken once, or null. It goes to the
   * model as your message before its next step, so it can change course.
   */
  takeSteers?: () => string | null
  /**
   * The reply reached `maxSteps` rounds of tools: whether to keep going for as many again (9.5).
   * Without it, the run stops there with an error, as it always did.
   */
  askToKeepGoing?: (steps: number) => Promise<boolean>
  /**
   * The reply has read outside text already: a Retry that picks up after its tools (9.2), one of
   * which brought some in. Every tool that asks first asks, as later in the run (9.19).
   */
  readOutside?: boolean
  /**
   * The chat it carries on holds outside text from earlier replies (a page fetched, a search), which
   * is still sent. Only tools that ask after outside text (remember, 9.21) treat that as read: what
   * they'd do lasts beyond the chat (Review 4). Others ask again only for this reply's.
   */
  outsideEarlier?: boolean
  /**
   * Tools the provider runs itself (its web search, 9.4), by the name the model calls them. The
   * model asks for them like ours, but the provider runs them and streams the results back.
   */
  providerTools?: Record<string, unknown>
  /**
   * Asks you in the reply to sign in to a web MCP server (9.7), for a tool whose sign-in ran out:
   * true once you have, and the tool tries again.
   */
  signIn?: (server: { id: string; name: string }) => Promise<boolean>
  /**
   * Before each step after the first: the conversation so far, and the last call's input as the
   * provider counted it. Tools' results can fill the model's room partway through a reply, so this
   * can make room (compaction): it returns the conversation to go on with, or null to send it as
   * it is.
   */
  makeRoom?: (context: ModelContext, counted: CountedInput | null) => Promise<ModelContext | null>
  /**
   * Before each step, the first too: throws to stop the run there, as a background task or a worker
   * does once it's past your spending limit (14.4). Its tools' results so far stay in the reply.
   * Checked before the first as well because a worker may wait (MCP servers starting) after the
   * check that let it start, while others spend.
   */
  beforeStep?: () => Promise<void>
  /** A provider whose searches come back only in its metadata (Gemini): the queries each call ran. */
  searchQueries?: (metadata: unknown) => string[]
  /** A provider whose terms want its search suggestions shown with the reply (Gemini): them as HTML. */
  searchSuggestions?: (metadata: unknown) => string | undefined
  /**
   * How many searches one model call is charged for, from its search calls' inputs and its
   * metadata's queries (WebSearch.charged). Without it, one a call.
   */
  searchesCharged?: (calls: unknown[], queries: string[]) => number
  /**
   * How long each model call may go with nothing arriving before it's given up on as a dropped
   * connection (stream-watchdog.ts). None for a provider whose replies go quiet for their own
   * reasons: a harness running its tools, a local app loading a model.
   */
  silence?: SilenceLimits
}

export interface AgentResult {
  usage: TokenUsage
  steps: number
  /** Why the last model call ended. 'length' means the reply was cut off. */
  finishReason: FinishReason | null
}

/** How many rounds of tools a reply takes before asking whether to go on (9.5). */
export const MAX_STEPS = 20

export async function runAgent(run: AgentRun, onEvent: (event: AgentEvent) => void): Promise<AgentResult> {
  let instructions = run.instructions
  let messages = [...run.messages]
  // The last call's input as the provider counted it, for makeRoom. Each call counts its own.
  let counted: CountedInput | null = null
  const tools = toSdkTools(run.tools, run.providerTools)
  let maxSteps = run.maxSteps ?? MAX_STEPS
  let usage = NO_USAGE
  // Whether a tool has brought outside text into this run (9.19), after which every tool that asks
  // first asks, allowed or not: that text could have asked for the call.
  const read = { outside: !!run.readOutside }

  for (let step = 1; ; step++) {
    await run.beforeStep?.()
    // What you sent between steps goes in after the tools' results, before the model goes on (9.5).
    const steer = step > 1 ? run.takeSteers?.() : null
    if (steer) {
      messages.push({ role: 'user', content: steer })
      onEvent({ type: 'steer', text: steer })
    }
    if (step > 1 && run.makeRoom) {
      const smaller = await run.makeRoom({ instructions, messages }, counted)
      if (run.signal.aborted) return { usage, steps: step - 1, finishReason: null }
      if (smaller) {
        instructions = smaller.instructions
        messages = [...smaller.messages]
      }
    }

    // 1. One model call. Its reply streams in as parts.
    const reply = await callModel(run, { instructions, messages }, tools, step, onEvent)
    if (!reply) return { usage, steps: step, finishReason: null } // stopped
    // The provider's search results are outside text too (9.19): the model read them in this call.
    if (reply.searches > 0) read.outside = true
    if (reply.usage) {
      const step = fromSdkUsage(reply.usage, reply.metadata)
      // Each search is charged on top of the tokens (9.4).
      if (reply.searches) step.searches = reply.searches
      usage = sumUsage(usage, step)
      onEvent({ type: 'step-usage', usage: step })
    }
    counted = reply.usage?.inputTokens ? { tokens: reply.usage.inputTokens, through: messages.length } : null

    // The reply goes into the conversation exactly as the provider sent it (including any
    // signatures on its thinking, which some providers need back while tools are in play).
    messages.push(...reply.messages)

    // 2. No tool calls means the model is done.
    if (!reply.askedForTools) return { usage, steps: step, finishReason: reply.finishReason }
    if (step >= maxSteps) {
      if (!run.askToKeepGoing) throw new Error(`Stopped after ${maxSteps} rounds of tools.`)
      // It stops between steps and asks (9.5). No: the reply ends here with what it has, its last
      // tool calls never run.
      if (!(await run.askToKeepGoing(step)) || run.signal.aborted) {
        return { usage, steps: step, finishReason: reply.finishReason }
      }
      maxSteps += run.maxSteps ?? MAX_STEPS
    }

    // Run the tools and send the results back. 3. Then loop. Once stopped, the rest never run: they
    // stay calls that didn't, rather than failing one by one. One at a time, in order, except those
    // that run alongside (hand_off's workers: fan-out): each starts and the next goes on without
    // waiting, and the results all go back together, in the calls' order (fan-in).
    // A call that throws (not one that fails: the store, say) ends the reply as it always did, but
    // only once the calls running alongside have ended, so no worker is left running on its own.
    const results: Promise<ToolResultPart | null>[] = []
    let threw: { error: unknown } | null = null
    for (const call of reply.calls) {
      if (run.signal.aborted || threw) break
      const running = runTool(run, call, onEvent, read).catch((error: unknown) => {
        threw ??= { error }
        return null
      })
      results.push(running)
      if (!run.tools.find((t) => t.name === call.toolName)?.alongside) await running
    }
    const settled = (await Promise.all(results)).filter((r): r is ToolResultPart => r !== null)
    if (threw) throw (threw as { error: unknown }).error
    if (run.signal.aborted) return { usage, steps: step, finishReason: null }
    if (settled.length > 0) messages.push({ role: 'tool', content: settled })
  }
}

/** One model call's reply. */
interface ModelReply {
  messages: ModelMessage[]
  calls: { toolCallId: string; toolName: string; input: unknown }[]
  askedForTools: boolean
  usage: LanguageModelUsage | null
  /** What the provider added about the call, e.g. what it would have cost at API prices. */
  metadata?: ProviderMetadata
  finishReason: FinishReason | null
  /** Web searches the provider ran in it (9.4). */
  searches: number
}

/**
 * One model call, tried again if it fails before saying anything (see retry.ts). Once words have
 * arrived, a retry would repeat them, so the error goes to you instead. null means it was stopped.
 */
async function callModel(
  run: AgentRun,
  context: ModelContext,
  tools: ReturnType<typeof toSdkTools>,
  step: number,
  onEvent: (event: AgentEvent) => void,
): Promise<ModelReply | null> {
  // A call that went quiet is tried again once, and only after a short limit (SilenceError.retries):
  // a second silence is more likely the provider, or a model thinking without a word for longer
  // than the watchdog allows, than the connection.
  let wentQuiet = false
  const started = Date.now()
  for (let retries = 0; ; retries++) {
    let heard = false
    // Once a silence has been retried, each try gets only what's left of the budget the first
    // try started. (The wait was checked to leave at least LEAST_RETRY; a late timer can't take
    // the watchdog away.)
    const silence =
      wentQuiet && run.silence
        ? (retryLimits(run.silence, Date.now() - started) ?? { first: LEAST_RETRY, between: LEAST_RETRY })
        : run.silence
    try {
      return await streamReply(run, context, tools, step, silence, (event) => {
        // The request going out says nothing yet, and nor does thinking starting.
        if (event.type !== 'sent' && !(event.type === 'reasoning' && !event.text)) heard = true
        onEvent(event)
      })
    } catch (error) {
      const noRetry = error instanceof SilenceError && (wentQuiet || !error.retries)
      const plan = heard || run.signal.aborted || noRetry ? null : planRetry(error, retries)
      if (!plan) throw error
      if (error instanceof SilenceError) wentQuiet = true
      // After a silence, the waits (a 503's, a 429's retry-after) come out of that budget too: one
      // that would leave the next try too little fails now, with the error that asked for it.
      if (wentQuiet && run.silence && !retryLimits(run.silence, Date.now() - started + plan.delay)) throw error
      onEvent({ type: 'retrying', attempt: retries + 1, delay: plan.delay, reason: plan.reason })
      await sleep(plan.delay, undefined, { signal: run.signal }).catch(() => {})
      if (run.signal.aborted) return null
    }
  }
}

async function streamReply(
  run: AgentRun,
  context: ModelContext,
  tools: ReturnType<typeof toSdkTools>,
  step: number,
  silence: SilenceLimits | undefined,
  onEvent: (event: AgentEvent) => void,
): Promise<ModelReply | null> {
  // Gives up on a call that goes quiet for too long, counting anything that arrives (see
  // stream-watchdog.ts); its requests are made inside `watchdog.run` so their bytes count too.
  const watchdog = silence ? new Watchdog(silence) : null
  // Gave up on, rather than stopped: then what it threw is only the abort.
  const quiet = (): SilenceError | null => (run.signal.aborted ? null : (watchdog?.error ?? null))
  let reply: ModelReply | null
  try {
    reply = await (watchdog
      ? watchdog.run(() => readReply(run, context, tools, step, onEvent, watchdog))
      : readReply(run, context, tools, step, onEvent, null))
  } catch (error) {
    throw quiet() ?? error
  } finally {
    watchdog?.stop()
  }
  const wentSilent = quiet()
  if (wentSilent) throw wentSilent
  return reply
}

async function readReply(
  run: AgentRun,
  { instructions, messages }: ModelContext,
  tools: ReturnType<typeof toSdkTools>,
  step: number,
  onEvent: (event: AgentEvent) => void,
  watchdog: Watchdog | null,
): Promise<ModelReply | null> {
  const result = streamText({
    model: run.model,
    instructions,
    messages,
    tools,
    reasoning: run.reasoning,
    ...(run.output ? { output: Output.object({ schema: jsonSchema(run.output.schema), name: run.output.name }) } : {}),
    // The body the provider was sent, on 'start-step', to read the thinking level back from.
    // AI SDK v7 leaves it out unless asked.
    include: { requestBody: true },
    abortSignal: watchdog ? AbortSignal.any([run.signal, watchdog.signal]) : run.signal,
    maxRetries: 0, // we retry ourselves, in callModel
    onError: () => {}, // errors arrive as stream parts below
  })
  const reply: ModelReply = {
    messages: [],
    calls: [],
    askedForTools: false,
    usage: null,
    finishReason: null,
    searches: 0,
  }
  // The inputs of the searches the provider ran as calls, to count what they're charged (9.4).
  const searchCalls: unknown[] = []
  for await (const part of result.fullStream) {
    // Everything but the SDK's own 'start', which comes before the request has even gone. A fetched
    // reply's bytes count already; this is for a model that isn't fetched. The model's own content
    // (words, thinking, even hidden thinking's empty delta, tool input) says it has begun writing.
    if (
      part.type === 'text-delta' ||
      part.type === 'reasoning-delta' ||
      part.type === 'tool-input-delta' ||
      part.type === 'tool-call'
    )
      watchdog?.began()
    else if (part.type !== 'start') watchdog?.heard()
    if (part.type === 'start-step')
      onEvent({ type: 'sent', reasoning: sentReasoning(part.request.body)?.level ?? null })
    else if (part.type === 'text-delta') onEvent({ type: 'text', text: part.text, step })
    // Thinking can take a while to arrive (Claude Code sends its summary in one go at the end), so
    // its start already opens a thought that says it's thinking.
    else if (part.type === 'reasoning-start') onEvent({ type: 'reasoning', text: '', step })
    else if (part.type === 'reasoning-delta') onEvent({ type: 'reasoning', text: part.text, step })
    else if (part.type === 'tool-call' && part.providerExecuted && part.dynamic) {
      // A harness's own tool (Claude Code working in a folder, 9.12): it runs there, asking you
      // first through the harness when it needs to; here it only shows.
      const { toolCallId, toolName, input } = part
      const said = part.providerMetadata?.[HARNESS_METADATA] as HarnessCallMetadata | undefined
      const summary = said?.summary
      const parent = said?.parent
      // Its web search (12.22) shows as a provider's does: a "Searched:" row and Sources.
      if (said?.search) {
        onEvent({
          type: 'tool-call',
          toolCallId,
          toolName,
          input,
          state: 'running',
          provider: true,
          step,
          ...(parent && { parent }),
        })
        continue
      }
      onEvent({
        type: 'tool-call',
        toolCallId,
        toolName,
        input,
        state: 'running',
        harness: true,
        step,
        ...(summary && { summary }),
        ...(parent && { parent }),
      })
    } else if (part.type === 'tool-call' && part.providerExecuted) {
      // The provider's own search (9.4): it runs on its side and streams the result back, so
      // there's nothing for us to run, ask or send back.
      const { toolCallId, toolName, input } = part
      searchCalls.push(input)
      onEvent({ type: 'tool-call', toolCallId, toolName, input, state: 'running', provider: true, step })
    } else if (part.type === 'tool-result' && part.providerExecuted) {
      // A harness's command printing as it runs is still running.
      const said = part.providerMetadata?.[HARNESS_METADATA] as HarnessCallMetadata | undefined
      const state = said?.printing ? 'running' : 'done'
      onEvent({ type: 'tool-state', toolCallId: part.toolCallId, state, output: part.output })
    } else if (part.type === 'source' && part.sourceType === 'url') {
      onEvent({ type: 'source', url: part.url, ...(part.title && { title: part.title }) })
    } else if (part.type === 'tool-call') {
      reply.askedForTools = true
      const { toolCallId, toolName, input } = part
      const caller = part.providerMetadata?.anthropic?.caller
      // The SDK checks input against the tool's schema. When it doesn't fit, it answers the
      // model with the error itself (the tool-error part below), so the model can try again.
      if (part.invalid) {
        onEvent({
          type: 'tool-call',
          toolCallId,
          toolName,
          input,
          state: 'error',
          step,
          ...(caller !== undefined && { caller }),
        })
        continue
      }
      reply.calls.push({ toolCallId, toolName, input })
      const summary = run.tools.find((t) => t.name === toolName)?.describe?.(input)
      onEvent({
        type: 'tool-call',
        toolCallId,
        toolName,
        input,
        // Tools run once the reply has finished, one at a time.
        state: 'queued',
        ...(summary && { summary }),
        step,
        ...(caller !== undefined && { caller }),
      })
    } else if (part.type === 'tool-error') {
      onEvent({ type: 'tool-state', toolCallId: part.toolCallId, state: 'error', error: errorText(part.error) })
    } else if (part.type === 'finish-step') {
      // Gemini before 3 says what it searched only here, not as calls: a row for each, done.
      const queries = run.searchQueries?.(part.providerMetadata) ?? []
      if (searchCalls.length === 0) {
        queries.forEach((query, i) => {
          const toolCallId = `search-${Date.now()}-${i}`
          onEvent({
            type: 'tool-call',
            toolCallId,
            toolName: 'web_search',
            input: { query },
            state: 'done',
            provider: true,
            step,
          })
        })
      }
      const suggestions = run.searchSuggestions?.(part.providerMetadata)
      if (suggestions) onEvent({ type: 'search-suggestions', html: suggestions })
      reply.searches = (run.searchesCharged ?? chargedPerCall)(searchCalls, queries)
      reply.usage = part.usage
      reply.metadata = part.providerMetadata
      reply.finishReason = part.finishReason
    } else if (part.type === 'error') throw part.error
  }
  if (run.signal.aborted || watchdog?.error) return null
  reply.messages = (await result.response).messages
  return reply
}

async function runTool(
  run: AgentRun,
  call: { toolCallId: string; toolName: string; input: unknown },
  onEvent: (event: AgentEvent) => void,
  read: { outside: boolean },
): Promise<ToolResultPart> {
  const { toolCallId, toolName } = call
  const result = (output: ToolResultPart['output']): ToolResultPart => ({
    type: 'tool-result',
    toolCallId,
    toolName,
    output,
  })
  const failed = (error: string): ToolResultPart => {
    onEvent({ type: 'tool-state', toolCallId, state: 'error', error })
    return result({ type: 'error-text', value: error })
  }

  const tool = run.tools.find((t) => t.name === toolName)
  if (!tool) return failed(`There is no tool called ${toolName}.`) // the SDK normally catches this first

  let allowedBy: AllowedBy = 'no-ask'
  // One that doesn't ask asks after outside text if it says so (remember, 9.21), the chat's earlier
  // replies' too.
  const afterOutside =
    typeof tool.asksAfterOutside === 'function' ? tool.asksAfterOutside(call.input) : !!tool.asksAfterOutside
  const outside = read.outside || (afterOutside && !!run.outsideEarlier)
  // Or this call asks, though the tool doesn't always (start_chat, for a chat that could do more):
  // every time, whatever you allowed, saying what it would do.
  const askedFor = await tool.asksFor?.(call.input)
  const asksForCall = !!askedFor
  const asks = tool.needsApproval || asksForCall || (afterOutside && outside)
  if (asks) {
    // What allowing it in the chat covers; input with nothing to allow fails here, before asking.
    let scope: string | undefined
    try {
      scope = tool.scope?.(call.input)
    } catch (error) {
      return failed(errorText(error))
    }
    // Waits here, mid-loop, until you answer: the card in the reply says so only if it has to ask.
    const answer = await run.approve(
      {
        chatId: run.chatId,
        toolCallId,
        toolName,
        input: call.input,
        ...(outside && { afterOutside: true }),
        ...(scope && { scope }),
        ...(asksForCall && { always: true }),
      },
      run.signal,
      (again) =>
        onEvent({
          type: 'tool-state',
          toolCallId,
          state: 'awaiting-approval',
          // It asks because of the outside text, whether you'd allowed it or it never asks.
          ...((again || (!tool.needsApproval && !asksForCall)) && { askedAgain: true }),
          ...(asksForCall && { asksEachTime: true as const }),
          ...(typeof askedFor === 'string' && { summary: askedFor }),
          ...(scope && { scope }),
        }),
    )
    // Stopped while it waited: you didn't say no, so it stays a call that never ran.
    if (run.signal.aborted) return result({ type: 'error-text', value: 'Stopped before it ran.' })
    if (!answer.allow) {
      const reason = answer.reason
      onEvent({ type: 'tool-state', toolCallId, state: 'denied', ...(reason && { reason }) })
      return result({ type: 'execution-denied', reason: deniedText(reason) })
    }
    allowedBy = answer.by
  }
  onEvent({ type: 'tool-state', toolCallId, state: 'running', allowedBy })
  try {
    // Already checked against the schema by the SDK.
    const output = await tool.execute(call.input, {
      signal: run.signal,
      toolCallId,
      readOutside: read.outside,
      broughtOutside: () => void (read.outside = true),
      ...(run.signIn && { signIn: run.signIn }),
      ...(run.messageId && { reply: { chatId: run.chatId, messageId: run.messageId } }),
    })
    if (typeof tool.readsOutside === 'function' ? tool.readsOutside(call.input) : tool.readsOutside) read.outside = true
    onEvent({ type: 'tool-state', toolCallId, state: 'done', output })
    return result(
      typeof output === 'string' ? { type: 'text', value: output } : { type: 'json', value: output as JSONValue },
    )
  } catch (error) {
    // Stopped while it ran: it was cut off, not broken, so it stays running in the reply (shown as
    // interrupted) and the tool log has it as stopped.
    if (run.signal.aborted) return result({ type: 'error-text', value: 'Stopped before it finished.' })
    return failed(errorText(error))
  }
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * What the provider sees: each tool's description and input schema. No `execute`, so the SDK
 * stops after the model asks for a tool and hands the call to us. The provider's own tools (its
 * search) go as they are: it runs those itself.
 */
export function toSdkTools(tools: Tool[], providerTools: Record<string, unknown> = {}): ToolSet | undefined {
  if (tools.length === 0 && Object.keys(providerTools).length === 0) return undefined
  return {
    ...(providerTools as ToolSet),
    ...Object.fromEntries(
      tools.map((t) => [t.name, sdkTool({ description: t.description, inputSchema: t.inputSchema })]),
    ),
  }
}
