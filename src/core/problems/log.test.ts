import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { APICallError, InvalidToolInputError } from 'ai'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { errorSummary, EventLog, log, openLog, scrub } from './log'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'log-'))
})
afterEach(() => {
  openLog(null)
  rmSync(dir, { recursive: true, force: true })
})

const at = (): Date => new Date(2026, 11, 23, 14, 2, 11)

describe('scrub', () => {
  it('takes out your user name, email addresses and anything shaped like a key', () => {
    expect(scrub('Couldn’t open /Users/liam/Documents/notes.md')).toBe('Couldn’t open ~/Documents/notes.md')
    expect(scrub('Signed in as someone@example.com')).toBe('Signed in as [email]')
    expect(scrub('401: invalid x-api-key sk-ant-api03-abcdefghijklmnop')).toBe('401: invalid x-api-key [key]')
    expect(scrub('Authorization: Bearer eyJhbGciOi.xyz')).toBe('Authorization: Bearer [key]')
    expect(scrub('key=AIzaSyA1b2C3d4E5f6G7h8I9j0KlMnOpQrStU')).toBe('key=[key]')
    expect(scrub('token 0123456789abcdef0123456789abcdef01234567')).toBe('token [key]')
    expect(scrub('session Zx9Qw3Er7Ty1Ui5Op2As8Df4Gh6Jk0Lm')).toBe('session [key]')
  })

  it('keeps model names and paths, which help a report', () => {
    const line = 'A reply failed on anthropic/claude-sonnet-5-6-20261201 in ~/Library/Caches/pockagent-updater/v0'
    expect(scrub(line)).toBe(line)
  })

  it('makes a line of one line, and a short one', () => {
    expect(scrub('first\n  second')).toBe('first second')
    const long = scrub('x '.repeat(400))
    expect(long).toHaveLength(300)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('errorSummary', () => {
  it('says a provider’s answer and its status', () => {
    const error = new APICallError({
      message: 'Overloaded',
      url: 'https://api.anthropic.com/v1/messages',
      requestBodyValues: { messages: [{ role: 'user', content: 'my secret plan' }] },
      statusCode: 529,
    })
    expect(errorSummary(error)).toBe('AI_APICallError 529: Overloaded')
  })

  it('leaves out the message of an error that quotes what the model wrote', () => {
    const error = new InvalidToolInputError({ toolName: 'read_file', toolInput: '{"path": "diary.txt"', cause: 'bad' })
    expect(errorSummary(error)).toBe('AI_InvalidToolInputError')
  })

  it('names where an uncaught one came from, when asked', () => {
    const error = new TypeError('x is undefined')
    expect(errorSummary(error)).toBe('TypeError: x is undefined')
    expect(errorSummary(error, true)).toMatch(/^TypeError: x is undefined \(at .+log\.test\.ts:\d+:\d+\)\)?$/)
    expect(errorSummary('oops')).toBe('a string thrown, not an Error')
  })
})

describe('EventLog', () => {
  it('writes a line per event with the time and level, readable only by you', () => {
    const file = join(dir, 'logs', 'pockagent.log')
    const events = new EventLog(file, at)
    events.write('info', 'Started pockagent 0.9.2')
    events.write('warn', 'The window went away\n(crashed)')
    expect(readFileSync(file, 'utf8')).toBe(
      '2026-12-23 14:02:11 info  Started pockagent 0.9.2\n2026-12-23 14:02:11 warn  The window went away (crashed)\n',
    )
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('sets the file aside when it gets big, keeping one before it', () => {
    const file = join(dir, 'pockagent.log')
    const events = new EventLog(file, at, 200)
    for (let i = 1; i <= 12; i++) events.write('info', `event ${i}`)
    const now = readFileSync(file, 'utf8').trim().split('\n')
    const old = readFileSync(join(dir, 'pockagent.old.log'), 'utf8').trim().split('\n')
    expect(statSync(file).size).toBeLessThanOrEqual(200)
    expect(now.at(-1)).toContain('event 12')
    expect(old.at(-1)).toContain(`event ${12 - now.length}`)
    // The last lines run on across the two files.
    expect(events.lastLines(6).map((l) => l.split(' ').pop())).toEqual(['7', '8', '9', '10', '11', '12'])
  })

  it('has no lines before anything happened', () => {
    expect(new EventLog(join(dir, 'pockagent.log')).lastLines(5)).toEqual([])
  })
})

describe('log', () => {
  it('goes nowhere until main opens the file, then to it', () => {
    log.warn('before')
    expect(log.lastLines(5)).toEqual([])
    openLog(new EventLog(join(dir, 'pockagent.log'), at))
    log.error('after')
    expect(log.lastLines(5)).toEqual(['2026-12-23 14:02:11 error after'])
  })
})
