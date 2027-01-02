import { z } from 'zod'
import { HAND_OFF_TOOL, type HandOffCaps } from '@shared/hand-offs'
import { parseReply, fitsSchema, readSchema } from '@shared/structured'
import type { JsonSchema, MessagePart } from '@shared/types'
import { defineTool, type Tool, type ToolContext } from './tool'

/**
 * hand_off: a model hands a piece of work to a worker, a fresh agent loop with a context of its own
 * that knows only the brief it's given, and gets back its answer. Several in one step run at once
 * (fan-out), and their answers all come back to the model together (fan-in). Step 2 of Agents that
 * hand off work, for models on your keys; Claude Code's own subagents are step 1's (shared/hand-offs.ts).
 *
 * The worker is a real chat, hidden from the list (Chat.handOff), run by the runner with the
 * parent's tools and the parent's permissions, never more. This file is the tool and its caps; the
 * runner (core/chats/chat-runner.ts) makes and runs the worker. See docs/concepts/agent-loop.md.
 */

/** hand_off's input. */
export interface HandOffInput {
  task: string
  brief: string
  model?: string
  answerShape?: string
}

/** How a worker's reply ended, for the tool to answer the model with. */
export interface WorkerEnd {
  chatId: string
  status: 'complete' | 'stopped' | 'error'
  /** Its final step's words: its answer. */
  text: string
  /** Why it failed. */
  error?: string
  /** It reached its step limit before it finished, and ended with what it had. */
  hitLimit?: boolean
  /** The Mac went to sleep, which stopped it (12.26): not the user. */
  slept?: boolean
}

/** What the runner does for the tool: makes the worker and runs it, once the gate lets it start. */
export interface WorkerRunner {
  /**
   * The model the call's `model` picks, checked (start_chat's pickNamedModel), or the default worker
   * model. Picked once a call, when its card asks or it first runs: the same for the rest of it.
   */
  pickModel(ask: HandOffInput): Promise<{ name: string }>
  /**
   * What the card says when the call asks every time, as start_chat's does on another model with
   * Settings → Tools' Ask before another model on; false when it doesn't.
   */
  asksFor?(input: HandOffInput): Promise<string | false>
  /** Throws, saying why, when the worker's model is past your spending limit. */
  mayStart(ask: HandOffInput): Promise<void>
  /** It waits its turn, past the caps: the row says so. */
  queued(toolCallId: string): void
  /** It got its turn but never ran to the end (the spending limit, or its chat couldn't be made): the row says so. */
  ended(toolCallId: string, how: 'failed' | 'stopped'): void
  /** Makes the worker and runs it to the end. */
  run(ask: HandOffInput, schema: JsonSchema | undefined, context: ToolContext): Promise<WorkerEnd>
}

/** A reply's own count of its hand-offs. */
export interface ReplyLane {
  started: number
  running: number
}

/**
 * The caps on workers (agreed with Liam, 1 January 2027): so many at once in a reply, the rest
 * waiting their turn rather than refused; so many in a reply in all, past which the model is told
 * to do the rest itself; so many running across the app, the rest waiting. Read each time, from
 * Settings. One gate for the app; each reply has its own lane.
 */
export class HandOffGate {
  private running = 0
  private waiting: { lane: ReplyLane; go: () => void }[] = []
  /** The Mac is asleep: nobody new starts, as a worker's requests would be cut off. */
  private paused = false

  constructor(private readonly caps: () => HandOffCaps) {}

  /** A reply's lane: `started` of its hand-offs ran before (a Retry, or carrying on after sleep). */
  lane(started = 0): ReplyLane {
    return { started, running: 0 }
  }

  /**
   * The Mac is going to sleep: whoever waits keeps waiting, even when a worker the sleep stopped
   * frees a place, and whoever comes waits too. `resume` lets them in.
   */
  pause(): void {
    this.paused = true
  }

  /** The Mac is awake: whoever waits starts, as places allow. */
  resume(): void {
    this.paused = false
    this.next()
  }

  /** How many run across the app now. */
  get runningNow(): number {
    return this.running
  }

  /**
   * Resolves to `release` once the worker may start, calling `onWait` first if it has to wait.
   * Throws past the reply's cap, and when stopped while it waits.
   */
  async enter(lane: ReplyLane, signal: AbortSignal, onWait?: () => void): Promise<() => void> {
    const { perReply } = this.caps()
    if (lane.started >= perReply) {
      throw new Error(
        `This reply has handed off ${perReply} pieces of work already, the most one reply may (Settings → Tools). Do the rest yourself, or tell the user what’s left.`,
      )
    }
    if (signal.aborted) throw new Error('Stopped before it started.')
    lane.started++
    if (this.fits(lane)) this.take(lane)
    else {
      onWait?.()
      await new Promise<void>((resolve, reject) => {
        const waiter = {
          lane,
          go: () => {
            signal.removeEventListener('abort', stop)
            this.take(lane)
            resolve()
          },
        }
        const stop = (): void => {
          this.waiting = this.waiting.filter((w) => w !== waiter)
          lane.started--
          reject(new Error('Stopped before it started.'))
        }
        signal.addEventListener('abort', stop, { once: true })
        this.waiting.push(waiter)
      })
    }
    let released = false
    return () => {
      if (released) return
      released = true
      lane.running--
      this.running--
      this.next()
    }
  }

  private fits(lane: ReplyLane): boolean {
    const { atOnce, app } = this.caps()
    return !this.paused && lane.running < atOnce && this.running < app
  }

  private take(lane: ReplyLane): void {
    lane.running++
    this.running++
  }

  /** Lets in whoever waits and now fits, first come first. */
  private next(): void {
    for (const waiter of [...this.waiting]) {
      if (!this.fits(waiter.lane)) continue
      this.waiting = this.waiting.filter((w) => w !== waiter)
      waiter.go()
    }
  }
}

/** The words of a reply's last step that has any: a worker's answer, not its notes on the way. */
export function finalText(parts: MessagePart[]): string {
  const texts = parts.filter((p) => p.type === 'text' && p.text.trim()) as { text: string; step?: number }[]
  const last = texts.at(-1)?.step
  return texts
    .filter((p) => p.step === last)
    .map((p) => p.text)
    .join('\n\n')
    .trim()
}

/** What the model hears back from a worker that ended. Throws for one that failed. */
export function answerOf(end: WorkerEnd, schema: JsonSchema | undefined): unknown {
  const had = end.text ? ` What it had written:\n\n${end.text}` : ''
  if (end.status === 'error') throw new Error(`The worker failed: ${end.error ?? 'it didn’t say why'}.${had}`)
  if (end.status === 'stopped' && end.slept)
    return `The Mac went to sleep, which stopped the worker before it finished. Hand it off again if it’s still needed.${had}`
  if (end.status === 'stopped') return `The user stopped the worker before it finished.${had}`
  if (end.hitLimit) return `The worker reached its step limit before it finished.${had}`
  if (!schema) return end.text || 'The worker finished without saying anything.'
  const value = parseReply(end.text)
  if (value !== undefined && fitsSchema(value, schema)) return value
  return { answer: end.text, note: 'The answer doesn’t fit answerShape.' }
}

/** The tool, for one reply: `lane` counts its hand-offs. */
export function handOffTool(deps: { gate: HandOffGate; lane: ReplyLane; workers: WorkerRunner }): Tool {
  const { gate, lane, workers } = deps
  return defineTool({
    name: HAND_OFF_TOOL,
    description:
      'Hands a self-contained piece of work to a worker: a fresh agent with its own context, your tools and the ' +
      'user’s permissions, that knows only the `brief` you write. It works on its own and returns its final ' +
      'message, or JSON that fits `answerShape`. Use it to do independent pieces of work at once (call it ' +
      'several times in one step: they run in parallel) or to keep a long search or a lot of reading out of ' +
      'this chat. Don’t use it for what you can do in a step or two yourself. The worker can’t see this chat or ' +
      'ask you anything, so write `brief` as everything it needs: the goal, what you know already, what to ' +
      'return and how long. It doesn’t see this chat’s attachments either: put what it needs from them in the ' +
      'brief. `task` is a few words for the row the user sees. It runs on a cheaper model unless ' +
      'the user named one for the work: put that in `model`, as they said it. A worker can’t hand off in turn.',
    forPeople: { title: 'Hand off', about: 'Hands work to a worker with a context of its own, and gets its answer' },
    inputSchema: z.object({
      task: z
        .string()
        .describe('What the worker does, in a few words, for the user to see: "Compare the three plans".'),
      brief: z.string().describe('Everything the worker needs to know and do, written to it. It sees nothing else.'),
      model: z
        .string()
        .optional()
        .describe('The model the user named for the work, e.g. "Sonnet". Left out, a cheaper one.'),
      answerShape: z
        .string()
        .optional()
        .describe(
          'A JSON Schema, written as JSON, that the answer must fit: {"type": "object", …}. Left out, the answer is text.',
        ),
    }),
    needsApproval: false,
    // A worker on a model the call names could cost more than the cheap default: after outside
    // text, which could have asked for twenty of them, it asks first (the worker's own calls ask
    // anyway, as it starts having read what the reply read).
    asksAfterOutside: (input: HandOffInput) => !!input.model?.trim(),
    asksFor: async (input: HandOffInput) => (await workers.asksFor?.(input)) ?? false,
    alongside: true,
    describe: ({ task }: HandOffInput) => `Hand off: ${oneLine(task) || 'a task'}`,
    execute: async (input: HandOffInput, context) => {
      if (!input.brief?.trim()) throw new Error('Write the worker a brief: it knows nothing else.')
      let schema: JsonSchema | undefined
      if (input.answerShape?.trim()) {
        const read = readSchema(input.answerShape)
        if ('error' in read) throw new Error(`answerShape: ${read.error}`)
        schema = read.schema
      }
      // Its model and the spending limit, before it takes a place, and the limit again once it has
      // one: others may have spent while it waited.
      await workers.pickModel(input)
      await workers.mayStart(input)
      const release = await gate.enter(lane, context.signal, () => {
        if (context.toolCallId) workers.queued(context.toolCallId)
      })
      let end: WorkerEnd
      try {
        await workers.mayStart(input)
        end = await workers.run(input, schema, context)
      } catch (error) {
        if (context.toolCallId) workers.ended(context.toolCallId, context.signal.aborted ? 'stopped' : 'failed')
        release()
        throw error
      }
      try {
        return answerOf(end, schema)
      } finally {
        release()
      }
    },
  })
}

const oneLine = (text: string | undefined): string => {
  const line = (text ?? '').replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 59)}…` : line
}
