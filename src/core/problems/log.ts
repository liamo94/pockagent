import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * pockagent's log (14.5): what happened before a problem, for Report a problem to include. It
 * stays on your Mac, in the data folder's logs/, and holds events, never content: the app starting
 * and quitting, a window or process going away, a reply failing (which model, and why), an MCP
 * server or an update check failing. No chat text, prompts, file contents or keys go in, and each
 * line is scrubbed again on the way in (`scrub`), in case an error's message quotes one.
 *
 * It's short: past 256 KB the file becomes pockagent.old.log, replacing the one before, so at most
 * about half a megabyte is kept.
 */

export type LogLevel = 'info' | 'warn' | 'error'

/** How big the file gets before it's set aside and a new one started. */
const MOST_BYTES = 256 * 1024

/** The longest a line's text gets: an event is one line, not a dump. */
const MOST_CHARS = 300

/**
 * Whether a long run of characters is a key or a token rather than a path or a model's name
 * ("claude-sonnet-5-6-20261201"): long hex (some services' keys), or capitals, small letters and
 * digits all mixed in one piece between slashes, as random base64 is.
 */
const looksRandom = (run: string): boolean =>
  /^[0-9a-f]{32,}$/i.test(run) ||
  run.split('/').some((piece) => piece.length >= 20 && /[A-Z]/.test(piece) && /[a-z]/.test(piece) && /\d/.test(piece))

/**
 * Takes out of a line what could be private: your Mac's user name in paths, email addresses, and
 * anything shaped like a key or a token (an API key's prefix, a Bearer header, a long run of
 * letters and digits). Lines become one line, cut to 300 characters.
 */
export function scrub(text: string): string {
  const scrubbed = text
    .replace(/\s+/g, ' ')
    .replace(/\/Users\/[^/\s'"]+/g, '~')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [key]')
    .replace(/\b(sk|pk|rk|xai|gsk|sess)[-_][\w-]{12,}/gi, '[key]')
    .replace(/\bAIza[\w-]{20,}/g, '[key]')
    .replace(/[\w+/=-]{32,}/g, (run) => (looksRandom(run) ? '[key]' : run))
    .trim()
  return scrubbed.length > MOST_CHARS ? `${scrubbed.slice(0, MOST_CHARS - 1)}…` : scrubbed
}

/**
 * The AI SDK's errors whose message is safe to log: the provider's answer to a call, and failing
 * to find a key or a model. The rest (a tool's input that didn't parse, a reply that didn't fit a
 * schema, a message it couldn't convert) quote what the model or you wrote, so only their names go in.
 */
const SAYS_NO_CONTENT = new Set([
  'AI_APICallError',
  'AI_RetryError',
  'AI_LoadAPIKeyError',
  'AI_NoSuchModelError',
  'AI_EmptyResponseBodyError',
])

/**
 * What an error says, for the log: its name, a provider's HTTP status, and its message when that
 * can't quote content. With `where`, also the line it was thrown from, for a failure nothing caught.
 */
export function errorSummary(error: unknown, where = false): string {
  if (!(error instanceof Error)) return `a ${typeof error} thrown, not an Error`
  const status = (error as { statusCode?: unknown }).statusCode
  const name = `${error.name}${typeof status === 'number' ? ` ${status}` : ''}`
  const said = error.name.startsWith('AI_') && !SAYS_NO_CONTENT.has(error.name) ? name : `${name}: ${error.message}`
  const from = where
    ? error.stack
        ?.split('\n')
        .find((line) => line.trim().startsWith('at '))
        ?.trim()
    : undefined
  return from ? `${said} (${from})` : said
}

/** A day and time on your Mac's clock, "2026-12-23 14:02:11". */
const stamp = (at: Date): string => {
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
}

/** The log file: one line per event, written as it happens, so the lines before a crash are kept. */
export class EventLog {
  private readonly old: string

  constructor(
    readonly file: string,
    private now: () => Date = () => new Date(),
    private mostBytes = MOST_BYTES,
  ) {
    this.old = file.replace(/\.log$/, '.old.log')
  }

  write(level: LogLevel, text: string): void {
    const line = `${stamp(this.now())} ${level.padEnd(5)} ${scrub(text)}\n`
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const size = statSync(this.file, { throwIfNoEntry: false })?.size ?? 0
      if (size + line.length > this.mostBytes) renameSync(this.file, this.old)
      appendFileSync(this.file, line, { mode: 0o600 })
    } catch {
      // A log that can't be written mustn't break what it's logging.
    }
  }

  /** The last `count` lines, oldest first, from the file before too when this one is new. */
  lastLines(count: number): string[] {
    const read = (path: string): string[] => {
      try {
        return readFileSync(path, 'utf8').split('\n').filter(Boolean)
      } catch {
        return []
      }
    }
    const lines = read(this.file)
    return (lines.length < count ? [...read(this.old), ...lines] : lines).slice(-count)
  }
}

let current: EventLog | null = null

/** Main opens the log as the app starts; until then (and in tests) lines go nowhere. */
export function openLog(log: EventLog | null): void {
  current = log
}

/** Writes to the app's log, from anywhere in core/ or main/. */
export const log = {
  info: (text: string): void => current?.write('info', text),
  warn: (text: string): void => current?.write('warn', text),
  error: (text: string): void => current?.write('error', text),
  /** The last lines, for Report a problem. */
  lastLines: (count: number): string[] => current?.lastLines(count) ?? [],
}
