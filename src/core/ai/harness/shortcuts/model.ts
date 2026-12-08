import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import { KnownError } from '../../errors'

/**
 * A model reached through a shortcut in Apple's Shortcuts app: Apple Intelligence's on-device model,
 * through the shortcut's "Use Model" action. `shortcuts run` takes one file of text and gives one
 * back, so the chat goes as a single prompt (as Claude Code gets a transcript), and the reply comes all
 * at once: no streaming, no thinking, no images. See docs/concepts/harnesses.md.
 */

const SHORTCUTS = '/usr/bin/shortcuts'

/** Runs the shortcut on `input` and resolves to what it output. Swapped out in tests. */
export type RunShortcut = (shortcut: string, input: string, signal?: AbortSignal) => Promise<string>

/** The real one: the input and output go through files, the only way `shortcuts run` takes them. */
export const runShortcut: RunShortcut = async (shortcut, input, signal) => {
  const dir = await mkdtemp(join(tmpdir(), 'pockagent-shortcut-'))
  try {
    const inPath = join(dir, 'prompt.txt')
    const outPath = join(dir, 'reply.txt')
    await writeFile(inPath, input)
    await promisify(execFile)(
      SHORTCUTS,
      ['run', shortcut, '--input-path', inPath, '--output-path', outPath, '--output-type', 'public.plain-text'],
      { signal, timeout: 5 * 60_000 },
    )
    return await readFile(outPath, 'utf8').catch(() => '')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const HISTORY_NOTE = 'Earlier turns of this conversation are inside <history>. Reply to the latest message, after it.'

/** The chat as one piece of text: its instructions, earlier turns, then your latest message. */
export function shortcutPrompt(prompt: LanguageModelV4Prompt): string {
  const system = prompt.flatMap((m) => (m.role === 'system' ? [m.content] : []))
  const turns = prompt.filter((m) => m.role === 'user' || m.role === 'assistant')
  const latest = turns.at(-1)
  const sections: string[] = []
  if (turns.length > 1) system.push(HISTORY_NOTE)
  if (system.length) sections.push(`<instructions>\n${system.join('\n\n')}\n</instructions>`)
  if (turns.length > 1) {
    const history = turns.slice(0, -1).map((t) => `<${t.role}>\n${textOf(t.content)}\n</${t.role}>`)
    sections.push(`<history>\n${history.join('\n')}\n</history>`)
  }
  if (latest) sections.push(textOf(latest.content))
  return sections.join('\n\n')
}

/** A turn's text, with a text file inlined and anything else named, since a shortcut takes only text. */
const textOf = (parts: Extract<LanguageModelV4Prompt[number], { role: 'user' | 'assistant' }>['content']): string =>
  parts
    .flatMap((part) => {
      if (part.type === 'text') return part.text ? [part.text] : []
      if (part.type !== 'file') return []
      const name = part.filename ?? 'attachment'
      if (part.data.type === 'text') return [`<file name="${name}">\n${part.data.text}\n</file>`]
      return [`[${name} can’t be sent to Apple Intelligence]`]
    })
    .join('\n')

/** What went wrong, from what `shortcuts run` wrote to stderr, as a kind pockagent knows. */
export function shortcutError(shortcut: string, error: unknown): unknown {
  if (error instanceof Error && error.name === 'AbortError') return error
  const said = String((error as { stderr?: unknown })?.stderr ?? (error as Error)?.message ?? '').trim()
  if (/couldn.t (be )?found|couldn.t find|not found|no shortcut/i.test(said)) {
    return new KnownError(
      'model-unavailable',
      `There’s no shortcut called “${shortcut}”. Make it as Settings → Apple Intelligence says, then try again.`,
    )
  }
  if (/context|too long|too large|exceed/i.test(said)) {
    return new KnownError(
      'too-long',
      'This chat is too long for Apple Intelligence. Start a new chat, or switch model.',
    )
  }
  if (/apple intelligence|not available|unavailable/i.test(said)) {
    return new KnownError('refused', `Apple Intelligence couldn’t answer: ${said.split('\n')[0]}`)
  }
  return new Error(said.split('\n')[0] || 'The shortcut failed without saying why.')
}

const tokens = (text: string): number => Math.ceil(text.length / 4)

/** Shortcuts reports no counts, so they're estimated, at about four characters a token. */
const usageOf = (input: string, output: string): LanguageModelV4Usage => ({
  inputTokens: { total: tokens(input), noCache: tokens(input), cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: tokens(output), text: tokens(output), reasoning: undefined },
})

export class ShortcutModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'apple'
  readonly supportedUrls = {}

  constructor(
    readonly modelId: string,
    private shortcut: string,
    private run: RunShortcut = runShortcut,
  ) {}

  async doStream(options: LanguageModelV4CallOptions) {
    const input = shortcutPrompt(options.prompt)
    let reply: string
    try {
      reply = (await this.run(this.shortcut, input, options.abortSignal)).trim()
    } catch (error) {
      throw shortcutError(this.shortcut, error)
    }
    const finishReason: LanguageModelV4FinishReason = { unified: 'stop', raw: undefined }
    const parts: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: 'reply' },
      { type: 'text-delta', id: 'reply', delta: reply },
      { type: 'text-end', id: 'reply' },
      { type: 'finish', finishReason, usage: usageOf(input, reply) },
    ]
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      start(controller) {
        for (const part of parts) controller.enqueue(part)
        controller.close()
      },
    })
    // What the inspector shows as the request: the one text the shortcut was given.
    return { stream, request: { body: { shortcut: this.shortcut, input } } }
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const { stream, request } = await this.doStream(options)
    let text = ''
    let usage = usageOf('', '')
    for await (const part of stream) {
      if (part.type === 'text-delta') text += part.delta
      else if (part.type === 'finish') usage = part.usage
    }
    const content: LanguageModelV4Content[] = [{ type: 'text', text }]
    return { content, finishReason: { unified: 'stop' as const, raw: undefined }, usage, request, warnings: [] }
  }
}
