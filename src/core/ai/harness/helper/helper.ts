import { spawn } from 'node:child_process'
import { KnownError, type ErrorKind } from '../../errors'

/**
 * pockagent's helper (native/helper): a small Swift program for the macOS frameworks JavaScript
 * can't reach, like Apple Intelligence's Foundation Models. One run per job: the request goes in
 * as JSON on stdin, and what it says comes back as JSON lines on stdout, as they're written.
 * See docs/concepts/harnesses.md.
 */

/** One line the helper wrote. An `error` line is thrown instead. */
export type HelperLine = { type: string } & Record<string, unknown>

/** Runs the helper's `command` on `request` and yields each line it writes. Swapped out in tests. */
export type RunHelper = (command: string, request: unknown, signal?: AbortSignal) => AsyncIterable<HelperLine>

/** The kinds the helper says, which are pockagent's own (core/ai/errors.ts). */
const KINDS = new Set<string>(['refused', 'model-unavailable', 'rate-limited', 'too-long', 'overloaded'])

/** What the helper's `error` line said, as an error pockagent knows. */
export function helperError(line: Record<string, unknown>): Error {
  const message =
    typeof line.message === 'string' && line.message ? line.message : 'The helper failed without saying why.'
  return typeof line.kind === 'string' && KINDS.has(line.kind)
    ? new KnownError(line.kind as ErrorKind, message)
    : new Error(message)
}

/** The real one, running the helper at `path`. */
export const helperAt =
  (path: string): RunHelper =>
  (command, request, signal) =>
    run(path, command, request, signal)

async function* run(path: string, command: string, request: unknown, signal?: AbortSignal): AsyncIterable<HelperLine> {
  const child = spawn(path, [command], { stdio: ['pipe', 'pipe', 'pipe'], ...(signal ? { signal } : {}) })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => void (stderr += chunk.toString()))
  const exited = new Promise<number | null>((done, failed) => {
    child.on('error', failed)
    child.on('close', done)
  })
  // A helper that's missing fails before it reads anything.
  exited.catch(() => {})
  child.stdin.on('error', () => {})
  child.stdin.end(JSON.stringify(request ?? {}))

  let buffered = ''
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      buffered += chunk.toString()
      let newline: number
      while ((newline = buffered.indexOf('\n')) >= 0) {
        const text = buffered.slice(0, newline).trim()
        buffered = buffered.slice(newline + 1)
        if (!text) continue
        const line = JSON.parse(text) as HelperLine
        if (line.type === 'error') throw helperError(line)
        yield line
      }
    }
    const code = await exited
    if (code !== 0) throw new Error(stderr.trim().split('\n')[0] || `The helper stopped (exit ${code}).`)
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('pockagent’s helper is missing. Reinstall pockagent, or run `pnpm build` in development.', {
        cause: error,
      })
    }
    throw error
  } finally {
    if (child.exitCode === null) child.kill()
  }
}

/**
 * Runs a helper command that takes sound as it comes (12.25's `listen`): the request as the first
 * line on stdin, then `audio`'s bytes as they arrive, and stdin closed when it ends. Reads its JSON
 * lines back as `run` does. `signal` stops it.
 */
export const streamingHelperAt =
  (path: string) => (command: string, request: unknown, audio: ReadableStream<Uint8Array>, signal: AbortSignal) =>
    stream(path, command, request, audio, signal)

async function* stream(
  path: string,
  command: string,
  request: unknown,
  audio: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncIterable<HelperLine> {
  const child = spawn(path, [command], { stdio: ['pipe', 'pipe', 'pipe'], signal })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => void (stderr += chunk.toString()))
  const exited = new Promise<number | null>((done, failed) => {
    child.on('error', failed)
    child.on('close', done)
  })
  exited.catch(() => {})
  child.stdin.on('error', () => {})
  child.stdin.write(`${JSON.stringify(request ?? {})}\n`)
  // The sound goes on its own, while the lines come back.
  void (async () => {
    const reader = audio.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!child.stdin.write(value)) await new Promise((resolve) => child.stdin.once('drain', resolve))
      }
    } catch {
      // Stopped: the helper is killed below.
    } finally {
      child.stdin.end()
    }
  })()
  let buffered = ''
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      buffered += chunk.toString()
      let newline: number
      while ((newline = buffered.indexOf('\n')) >= 0) {
        const text = buffered.slice(0, newline).trim()
        buffered = buffered.slice(newline + 1)
        if (!text) continue
        const line = JSON.parse(text) as HelperLine
        if (line.type === 'error') throw helperError(line)
        yield line
      }
    }
    const code = await exited
    if (code !== 0 && !signal.aborted)
      throw new Error(stderr.trim().split('\n')[0] || `The helper stopped (exit ${code}).`)
  } catch (error) {
    if (signal.aborted) throw signal.reason
    throw error
  } finally {
    if (child.exitCode === null) child.kill()
  }
}
