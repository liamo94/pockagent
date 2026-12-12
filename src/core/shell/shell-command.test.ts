import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { keepEnds, runShellCommand } from './shell-command'

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'pockagent-test-'))
// /bin/sh rather than your own shell, so a profile can't change what the tests see.
const sh = { shell: '/bin/sh' }

describe('runShellCommand', () => {
  it('runs in the folder and returns stdout and stderr together, without colours', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.txt'), '')
    // Pauses between, since stdout and stderr are two pipes that can arrive in either order.
    const result = await runShellCommand(
      "ls; sleep 0.1; echo oops >&2; sleep 0.1; printf '\\033[31mred\\033[0m\\n'",
      dir,
      sh,
    )
    expect(result).toEqual({ output: 'a.txt\noops\nred', exitCode: 0, timedOut: false, truncated: false })
  })

  it('says how it ended', async () => {
    expect((await runShellCommand('exit 3', tempDir(), sh)).exitCode).toBe(3)
    const slow = await runShellCommand('echo started; sleep 5', tempDir(), { ...sh, timeoutMs: 200 })
    expect(slow).toMatchObject({ output: 'started', exitCode: null, timedOut: true })
  })

  it('stops when asked, as removing its chip does', async () => {
    const stop = new AbortController()
    const running = runShellCommand('sleep 5', tempDir(), { ...sh, signal: stop.signal })
    setTimeout(() => stop.abort(), 100)
    expect(await running).toMatchObject({ exitCode: null, timedOut: false })
  })

  it('stops what it left running in the background, which keeps its output open', async () => {
    const started = Date.now()
    const result = await runShellCommand('sleep 30 & echo started', tempDir(), { ...sh, timeoutMs: 200 })
    expect(result).toMatchObject({ output: 'started', timedOut: true })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('stops at once when it was stopped before it started', async () => {
    const stop = new AbortController()
    stop.abort()
    expect(await runShellCommand('sleep 5', tempDir(), { ...sh, signal: stop.signal })).toMatchObject({
      exitCode: null,
    })
  })

  it('keeps characters whole, and strips other escape codes', async () => {
    const result = await runShellCommand(
      "printf 'caf\\303'; sleep 0.1; printf '\\251 \\033]0;title\\007\\033(Bdone\\n'",
      tempDir(),
      sh,
    )
    expect(result.output).toBe('café done')
  })

  it('keeps the start and the end of long output', async () => {
    const result = await runShellCommand('seq 1 5000', tempDir(), { ...sh, maxChars: 300 })
    expect(result.truncated).toBe(true)
    expect(result.output.startsWith('1\n2\n')).toBe(true)
    expect(result.output.endsWith('4999\n5000')).toBe(true)
  })
})

describe('keepEnds', () => {
  it('leaves short output alone, and says how much it left out of long output', () => {
    expect(keepEnds('short', 10)).toEqual({ output: 'short', truncated: false })
    expect(keepEnds('a'.repeat(30) + 'b'.repeat(30), 30).output).toBe(
      `${'a'.repeat(20)}\n\n[… 30 characters left out …]\n\n${'b'.repeat(10)}`,
    )
  })
})
