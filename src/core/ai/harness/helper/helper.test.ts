import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyError } from '../../errors'
import { helperAt, type HelperLine } from './helper'

/** A stand-in helper: a shell script that echoes its request back, then writes `then`. */
function script(then: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'pockagent-helper-')), 'pockagent-helper')
  writeFileSync(
    path,
    `#!/bin/sh\necho "{\\"type\\":\\"asked\\",\\"command\\":\\"$1\\",\\"request\\":$(cat)}"\n${then}\n`,
  )
  chmodSync(path, 0o755)
  return path
}

const all = async (lines: AsyncIterable<HelperLine>): Promise<HelperLine[]> => {
  const seen: HelperLine[] = []
  for await (const line of lines) seen.push(line)
  return seen
}

describe('helperAt', () => {
  it('sends the request on stdin and reads each line back', async () => {
    const run = helperAt(script(`echo '{"type":"delta","text":"Hi"}'; echo; echo '{"type":"done"}'`))
    expect(await all(run('respond', { turns: [] }))).toEqual([
      { type: 'asked', command: 'respond', request: { turns: [] } },
      { type: 'delta', text: 'Hi' },
      { type: 'done' },
    ])
  })

  it('throws what an error line says, as its kind', async () => {
    const run = helperAt(script(`echo '{"type":"error","kind":"too-long","message":"Too long."}'; exit 1`))
    const error = await all(run('respond', {})).catch((e: unknown) => e)
    expect(classifyError(error)).toEqual({ kind: 'too-long', message: 'Too long.' })
  })

  it('says when it stops without a word, or isn’t there', async () => {
    await expect(all(helperAt(script('echo oops >&2; exit 3'))('status', {}))).rejects.toThrow('oops')
    await expect(all(helperAt('/nowhere/pockagent-helper')('status', {}))).rejects.toThrow('helper is missing')
  })

  it('stops the helper when the call is stopped', async () => {
    const run = helperAt(script(`echo '{"type":"start"}'; exec sleep 5`))
    const controller = new AbortController()
    const started = Date.now()
    const lines = run('respond', {}, controller.signal)[Symbol.asyncIterator]()
    await lines.next()
    await lines.next()
    controller.abort()
    await expect(lines.next()).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
