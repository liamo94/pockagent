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
  run
    .split('/')
    .some((piece) => piece.length >= 20 && /[A-Z]/.test(piece) && /[a-z]/.test(piece) && /\d/.test(piece)) ||
  // Letters and digits run together with nothing between, as a key of small letters and digits is
  // (Review 1): a model's or a file's name breaks its words with - _ . or /.
  run.split(/[-_./+=]/).some((piece) => piece.length >= 20 && /[a-z]/i.test(piece) && /\d/.test(piece))

/**
 * Takes out of a line what could be private: your Mac's user name in paths, email addresses, a
 * link's user name and password, and anything shaped like a key or a token (an API key's prefix, a
 * Bearer or Basic header, a value after `api_key=` or `password:`, a long run of letters and
 * digits). Lines become one line, cut to 300 characters.
 */
export function scrub(text: string): string {
  const scrubbed = text
    .replace(/\s+/g, ' ')
    .replace(/(\/|%2F)Users(\/|%2F)[^/\s'"%]+/gi, '~')
    .replace(/\/\/[^/\s:@]+:[^/\s@]+@/g, '//[login]@')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [key]')
    .replace(/\b(api[-_ ]?key|token|secret|password|passwd)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1$2[key]')
    .replace(/\b(sk|pk|rk|xai|gsk|sess)[-_][\w-]{12,}/gi, '[key]')
    .replace(/\bAIza[\w-]{20,}/g, '[key]')
    .replace(/[\w+/=-]{20,}/g, (run) => (looksRandom(run) ? '[key]' : run))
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

/** Errors whose message is someone else's words (Review 1): only their name goes in the log. */
const QUOTING = new WeakSet<Error>()

/**
 * Marks an error whose message is what a harness or a process said, which can quote the chat:
 * Claude Code's reply when it ends in an error, or the last line Codex printed. The log keeps its
 * name only; the chat still shows the message.
 */
export function quoting<E extends Error>(error: E): E {
  QUOTING.add(error)
  return error
}

/** Whether an error's message could quote what you or the model wrote, so the log leaves it out. */
const mayQuote = (error: Error): boolean =>
  QUOTING.has(error) ||
  // JSON.parse's says the start of what it couldn't read: `Unexpected token 'D', "Dear diary" is…`.
  error.name === 'SyntaxError' ||
  (error.name.startsWith('AI_') && !SAYS_NO_CONTENT.has(error.name))

/**
 * What an error says, for the log: its name, a provider's HTTP status, and its message when that
 * can't quote content. With `where`, also the line it was thrown from, for a failure nothing caught.
 */
export function errorSummary(error: unknown, where = false): string {
  if (!(error instanceof Error)) return `a ${typeof error} thrown, not an Error`
  const status = (error as { statusCode?: unknown }).statusCode
  const name = `${error.name}${typeof status === 'number' ? ` ${status}` : ''}`
  const said = mayQuote(error) ? name : `${name}: ${error.message}`
  const from = where
    ? error.stack
        ?.split('\n')
        .find((line) => line.trim().startsWith('at '))
        ?.trim()
    : undefined
  return from ? `${said} (${from})` : said
}

/**
 * A line the window printed for an error nothing caught ("Uncaught TypeError: …"), for the log. Only
 * the engine's own errors keep their message, which names code, not content: an error from main (a
 * chat's title, a file's name) or JSON.parse's (the text it couldn't read) keeps only its name.
 */
export function windowError(message: string): string {
  const first = message.split('\n')[0] ?? ''
  const match = /^(Uncaught(?: \(in promise\))?) (\w*(?:Error|Exception))\b/.exec(first)
  if (!match) return first.startsWith('Uncaught (in promise)') ? 'Uncaught (in promise), not an Error' : 'Uncaught'
  const [, uncaught, name] = match
  return ['TypeError', 'ReferenceError', 'RangeError'].includes(name!) ? first : `${uncaught} ${name}`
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
