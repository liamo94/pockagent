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
} from 'ai'
import { sentReasoning } from '@shared/reasoning'
import type { FinishReason, ReasoningLevel, ReplyFormat, TokenUsage, ToolState } from '@shared/types'
import { deniedText, type Approver } from '../tools/approval'
import type { Tool } from '../tools/tool'
import { planRetry } from '../retry'
import { fromSdkUsage, NO_USAGE, sumUsage } from '../usage'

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
  | { type: 'text'; text: string }
  /** A piece of thinking. Empty when the model starts thinking, before any of it arrives. */
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown; state: ToolState }
  | {
      type: 'tool-state'
      toolCallId: string
      state: ToolState
      output?: unknown
      error?: string
      reason?: string
      /** It asks though you'd allowed it: the reply has read outside text since (9.19). */
      askedAgain?: true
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
  /** A safety stop so a confused model can't loop forever. */
  maxSteps?: number
  /**
   * The reply has read outside text already: a Retry that picks up after its tools (9.2), one of
   * which brought some in. Every tool that asks first asks, as later in the run (9.19).
   */
  readOutside?: boolean
}

export interface AgentResult {
  usage: TokenUsage
  steps: number
  /** Why the last model call ended. 'length' means the reply was cut off. */
  finishReason: FinishReason | null
}

export async function runAgent(run: AgentRun, onEvent: (event: AgentEvent) => void): Promise<AgentResult> {
  const messages = [...run.messages]
  const tools = toSdkTools(run.tools)
  const maxSteps = run.maxSteps ?? 20
  let usage = NO_USAGE
  // Whether a tool has brought outside text into this run (9.19), after which every tool that asks
  // first asks, allowed or not: that text could have asked for the call.
  const read = { outside: !!run.readOutside }

  for (let step = 1; ; step++) {
    // 1. One model call. Its reply streams in as parts.
    const reply = await callModel(run, messages, tools, onEvent)
    if (!reply) return { usage, steps: step, finishReason: null } // stopped
    if (reply.usage) {
      const step = fromSdkUsage(reply.usage, reply.metadata)
      usage = sumUsage(usage, step)
      onEvent({ type: 'step-usage', usage: step })
    }

    // The reply goes into the conversation exactly as the provider sent it (including any
    // signatures on its thinking, which some providers need back while tools are in play).
    messages.push(...reply.messages)

    // 2. No tool calls means the model is done.
    if (!reply.askedForTools) return { usage, steps: step, finishReason: reply.finishReason }
    if (step >= maxSteps) throw new Error(`Stopped after ${maxSteps} rounds of tools.`)

    // Run the tools and send the results back. 3. Then loop.
    const results: ToolResultPart[] = []
    for (const call of reply.calls) results.push(await runTool(run, call, onEvent, read))
    if (results.length > 0) messages.push({ role: 'tool', content: results })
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
}

/**
 * One model call, tried again if it fails before saying anything (see retry.ts). Once words have
 * arrived, a retry would repeat them, so the error goes to you instead. null means it was stopped.
 */
async function callModel(
  run: AgentRun,
  messages: ModelMessage[],
  tools: ReturnType<typeof toSdkTools>,
  onEvent: (event: AgentEvent) => void,
): Promise<ModelReply | null> {
  for (let retries = 0; ; retries++) {
    let heard = false
    try {
      return await streamReply(run, messages, tools, (event) => {
        // The request going out says nothing yet, and nor does thinking starting.
        if (event.type !== 'sent' && !(event.type === 'reasoning' && !event.text)) heard = true
        onEvent(event)
      })
    } catch (error) {
      const plan = heard || run.signal.aborted ? null : planRetry(error, retries)
      if (!plan) throw error
      onEvent({ type: 'retrying', attempt: retries + 1, delay: plan.delay, reason: plan.reason })
      await sleep(plan.delay, undefined, { signal: run.signal }).catch(() => {})
      if (run.signal.aborted) return null
    }
  }
}

async function streamReply(
  run: AgentRun,
  messages: ModelMessage[],
  tools: ReturnType<typeof toSdkTools>,
  onEvent: (event: AgentEvent) => void,
): Promise<ModelReply | null> {
  const result = streamText({
    model: run.model,
    instructions: run.instructions,
    messages,
    tools,
    reasoning: run.reasoning,
    ...(run.output ? { output: Output.object({ schema: jsonSchema(run.output.schema), name: run.output.name }) } : {}),
    // The body the provider was sent, on 'start-step', to read the thinking level back from.
    // AI SDK v7 leaves it out unless asked.
    include: { requestBody: true },
    abortSignal: run.signal,
    maxRetries: 0, // we retry ourselves, in callModel
    onError: () => {}, // errors arrive as stream parts below
  })
  const reply: ModelReply = { messages: [], calls: [], askedForTools: false, usage: null, finishReason: null }
  for await (const part of result.fullStream) {
    if (part.type === 'start-step')
      onEvent({ type: 'sent', reasoning: sentReasoning(part.request.body)?.level ?? null })
    else if (part.type === 'text-delta') onEvent({ type: 'text', text: part.text })
    // Thinking can take a while to arrive (Claude Code sends its summary in one go at the end), so
    // its start already opens a thought that says it's thinking.
    else if (part.type === 'reasoning-start') onEvent({ type: 'reasoning', text: '' })
    else if (part.type === 'reasoning-delta') onEvent({ type: 'reasoning', text: part.text })
    else if (part.type === 'tool-call') {
      reply.askedForTools = true
      const { toolCallId, toolName, input } = part
      // The SDK checks input against the tool's schema. When it doesn't fit, it answers the
      // model with the error itself (the tool-error part below), so the model can try again.
      if (part.invalid) {
        onEvent({ type: 'tool-call', toolCallId, toolName, input, state: 'error' })
        continue
      }
      reply.calls.push({ toolCallId, toolName, input })
      onEvent({
        type: 'tool-call',
        toolCallId,
        toolName,
        input,
        // Tools run once the reply has finished, one at a time.
        state: 'queued',
      })
    } else if (part.type === 'tool-error') {
      onEvent({ type: 'tool-state', toolCallId: part.toolCallId, state: 'error', error: errorText(part.error) })
    } else if (part.type === 'finish-step') {
      reply.usage = part.usage
      reply.metadata = part.providerMetadata
      reply.finishReason = part.finishReason
    } else if (part.type === 'error') throw part.error
  }
  if (run.signal.aborted) return null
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

  if (tool.needsApproval) {
    // Waits here, mid-loop, until you answer: the card in the reply says so only if it has to ask.
    const answer = await run.approve(
      { chatId: run.chatId, toolCallId, toolName, input: call.input, ...(read.outside && { afterOutside: true }) },
      run.signal,
      (again) =>
        onEvent({ type: 'tool-state', toolCallId, state: 'awaiting-approval', ...(again && { askedAgain: true }) }),
    )
    if (!answer.allow) {
      const reason = answer.reason
      onEvent({ type: 'tool-state', toolCallId, state: 'denied', ...(reason && { reason }) })
      return result({ type: 'execution-denied', reason: deniedText(reason) })
    }
  }
  if (run.signal.aborted) return failed('Stopped before it ran.')
  onEvent({ type: 'tool-state', toolCallId, state: 'running' })
  try {
    // Already checked against the schema by the SDK.
    const output = await tool.execute(call.input, { signal: run.signal })
    if (tool.readsOutside) read.outside = true
    onEvent({ type: 'tool-state', toolCallId, state: 'done', output })
    return result(
      typeof output === 'string' ? { type: 'text', value: output } : { type: 'json', value: output as JSONValue },
    )
  } catch (error) {
    return failed(errorText(error))
  }
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * What the provider sees: each tool's description and input schema. No `execute`, so the SDK
 * stops after the model asks for a tool and hands the call to us.
 */
function toSdkTools(tools: Tool[]) {
  if (tools.length === 0) return undefined
  return Object.fromEntries(
    tools.map((t) => [t.name, sdkTool({ description: t.description, inputSchema: t.inputSchema })]),
  )
}
