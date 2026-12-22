import { openSync } from 'node:fs'
import { createInterface, type Interface } from 'node:readline'
import { ReadStream } from 'node:tty'
import { readAnswer } from '@core/cli/args'
import type { CliLine } from '@shared/cli'
import type { ToolAnswer } from '@shared/types'

type Waiting = Extract<CliLine, { type: 'waiting' }>

/**
 * Asks you in the terminal when a tool waits (CLI review), as its card in the app would: once,
 * always in this chat, or no and why. It reads the terminal itself (/dev/tty), so it works with
 * something piped in too. Without a terminal (Raycast, a script) it says to answer in the app.
 * One question at a time; one answered in the app meanwhile is taken off the screen.
 */
export class TerminalApprovals {
  private queue: Waiting[] = []
  private open: { toolCallId: string; prompt: Interface; input: ReadStream } | null = null

  constructor(
    private send: (toolCallId: string, answer: ToolAnswer) => void,
    /** ⌃C while asking: as ⌃C anywhere else, it stops the reply. */
    private interrupt: () => void,
    /** Called before a question shows, so nothing else is drawn on its line. */
    private beforeAsking: () => void,
  ) {}

  waiting(line: Waiting): void {
    if (!line.canAnswer || !this.canAsk()) {
      this.beforeAsking()
      process.stderr.write(`\nWaiting for you in pockagent: ${line.summary}…\n`)
      return
    }
    this.queue.push(line)
    this.next()
  }

  /** Answered, here or in the app: off the screen, or out of the queue. */
  settled(toolCallId: string): void {
    this.queue = this.queue.filter((w) => w.toolCallId !== toolCallId)
    if (this.open?.toolCallId !== toolCallId) return
    this.close()
    process.stderr.write('\nAnswered in pockagent.\n')
    this.next()
  }

  close(): void {
    if (!this.open) return
    const { prompt, input } = this.open
    this.open = null
    prompt.close()
    input.destroy()
  }

  private canAsk(): boolean {
    return !!process.stderr.isTTY
  }

  private next(): void {
    if (this.open) return
    const line = this.queue.shift()
    if (!line) return
    let input: ReadStream
    try {
      input = new ReadStream(openSync('/dev/tty', 'r'))
    } catch {
      process.stderr.write(`\nWaiting for you in pockagent: ${line.summary}…\n`)
      return this.next()
    }
    this.beforeAsking()
    const prompt = createInterface({ input, output: process.stderr, terminal: true })
    this.open = { toolCallId: line.toolCallId, prompt, input }
    prompt.on('SIGINT', () => {
      this.close()
      this.interrupt()
    })
    const always = line.scope ? `always for ${line.scope}` : 'always'
    const question = `\nAllow ${line.summary}?\n  y once · a ${always} in this chat · n no, or say why: `
    const ask = (): void =>
      prompt.question(question, (typed) => {
        const answer = readAnswer(typed)
        if (!answer) return ask()
        this.close()
        this.send(line.toolCallId, answer)
        this.next()
      })
    ask()
  }
}
