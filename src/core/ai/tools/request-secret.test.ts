import { mkdtemp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { describeSecretRequest, REQUEST_SECRET_TOOL, secretRequestOf } from '@shared/secret-request'
import { alwaysAsks, Approvals } from './approval'
import { ReplySecrets, requestSecretTool, secretAnswer, SECRETS_DIR, sweepSecrets } from './request-secret'

const scratch = (): Promise<string> => mkdtemp(join(tmpdir(), 'secret-test-'))
const signal = new AbortController().signal

describe('request_secret', () => {
  it('keeps what you typed in memory: no file until a call you allowed reads it', async () => {
    const dir = join(await scratch(), 'mine')
    const secrets = new ReplySecrets(dir)
    const asked = { label: 'npm one-time password', reason: 'to publish 1.2.0' }
    const given = secretAnswer(asked, '123456', secrets)
    if (!('input' in given)) throw new Error('refused')
    const path = given.input.file as string
    expect(given.input).toEqual({ ...asked, file: path })
    expect(path.startsWith(dir)).toBe(true)
    await expect(stat(path)).rejects.toThrow()

    const command = { command: `npm publish --otp "$(cat ${path})"` }
    expect(secrets.namedBy(command)).toEqual([path])
    await secrets.show('call-1', secrets.namedBy(command))
    expect(await readFile(path, 'utf8')).toBe('123456')
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect((await stat(dir)).mode & 0o777).toBe(0o700)
    // While it's there, any other call asks: it could read it.
    expect(secrets.mustAsk({ command: 'ls' })).toBe(true)
    await secrets.hide('call-1')
    await expect(stat(path)).rejects.toThrow()
    expect(secrets.mustAsk({ command: 'ls' })).toBe(false)
  })

  it('refuses a yes without a secret, which came from somewhere with no field to type it in', () => {
    const secrets = new ReplySecrets()
    expect(secretAnswer({ label: 'Token' }, undefined, secrets)).toEqual({ refused: expect.any(String) })
    expect(secretAnswer({ label: 'Token' }, '', secrets)).toEqual({ refused: expect.any(String) })
  })

  it('asks about a call that names a path or the folder, not one that only mentions its name', () => {
    const secrets = new ReplySecrets()
    expect(secrets.mustAsk({ command: 'npm test' })).toBe(false)
    const path = secrets.give('ghp_secret')
    expect(secrets.mustAsk({ command: `gh auth login --with-token < ${path}` })).toBe(true)
    expect(secrets.mustAsk({ file_path: join(SECRETS_DIR, '1', 'secret-x') })).toBe(true)
    expect(secrets.mustAsk({ pattern: 'secret-*', path: SECRETS_DIR })).toBe(true)
    // Working on pockagent's own code says the folder's name, and that's fine.
    expect(secrets.mustAsk({ old_string: "join(tmpdir(), 'pockagent-secrets')" })).toBe(false)
  })

  it('a file two calls read stays until both end', async () => {
    const secrets = new ReplySecrets(join(await scratch(), 'mine'))
    const path = secrets.give('x')
    await secrets.show('a', [path])
    await secrets.show('b', [path])
    await secrets.hide('a')
    expect(await readFile(path, 'utf8')).toBe('x')
    await secrets.hide('b')
    await expect(stat(path)).rejects.toThrow()
  })

  it('once the reply ends, it forgets them, its files go, and none is written after', async () => {
    const secrets = new ReplySecrets(join(await scratch(), 'mine'))
    const path = secrets.give('x')
    await secrets.show('a', [path])
    await secrets.clear()
    await expect(stat(path)).rejects.toThrow()
    expect(secrets.has(path)).toBe(false)
    // Stop pressed as a call was allowed: nothing is written.
    await secrets.show('b', [path])
    await expect(stat(path)).rejects.toThrow()
    // Nor kept, given after the end.
    expect(secrets.has(secrets.give('y'))).toBe(false)
  })

  it('a file being written as the reply ends goes too', async () => {
    const secrets = new ReplySecrets(join(await scratch(), 'mine'))
    const path = secrets.give('x')
    const showing = secrets.show('a', [path])
    await secrets.clear()
    await showing
    await expect(stat(path)).rejects.toThrow()
  })

  it('tells the model where it will be, never what it is', async () => {
    const secrets = new ReplySecrets()
    const path = secrets.give('s3cret-value')
    const said = String(
      await requestSecretTool(secrets).execute({ label: 'GitHub token', reason: '', file: path }, { signal }),
    )
    expect(said).toContain(path)
    expect(said).not.toContain('s3cret-value')
    expect(path.startsWith(SECRETS_DIR)).toBe(true)
  })

  it('fails a call that was never answered, or names a file of its own', async () => {
    const secrets = new ReplySecrets()
    const tool = requestSecretTool(secrets)
    await expect(tool.execute({ label: 'Token', reason: '' }, { signal })).rejects.toThrow('didn’t give it')
    const own = join(SECRETS_DIR, '..', '..', 'etc', 'passwd')
    await expect(tool.execute({ label: 'Token', reason: '', file: own }, { signal })).rejects.toThrow()
    await expect(
      tool.execute({ label: 'Token', reason: '', file: join(SECRETS_DIR, '1', 'secret-a') }, { signal }),
    ).rejects.toThrow()
  })

  it('always asks: no allowance covers it', async () => {
    expect(alwaysAsks(REQUEST_SECRET_TOOL)).toBe(true)
    const approvals = new Approvals({ allowed: () => 'everywhere', allowInChat: () => {} })
    const call = { chatId: 'c', toolCallId: 't', toolName: REQUEST_SECRET_TOOL, input: {} }
    const waiting = approvals.approve(call, signal)
    expect(await approvals.answer('c', 't', { answers: { secret: ['x'] } })).toBe(true)
    expect(await waiting).toEqual({ allow: true, by: 'asked', answers: { secret: ['x'] } })
  })

  it('a command that reads a secret asks though you allowed its program, and Allow in this chat keeps nothing', async () => {
    const kept: string[] = []
    const approvals = new Approvals({
      allowed: () => 'chat',
      allowInChat: (_chat, tool, scope) => void kept.push(`${tool}:${scope}`),
    })
    const call = { chatId: 'c', toolCallId: 't', toolName: 'Bash', input: {}, scope: 'npm', always: true }
    const waiting = approvals.approve(call, signal)
    expect(await approvals.answer('c', 't', { allow: 'chat' })).toBe(true)
    expect(await waiting).toEqual({ allow: true, by: 'asked' })
    expect(kept).toEqual([])
  })

  it('at launch, clears what a pockagent that ended left, not what a running one has', async () => {
    const dir = await scratch()
    for (const name of ['111', '222', 'stray']) {
      await mkdir(join(dir, name))
      await writeFile(join(dir, name, 'secret-a'), 'x')
    }
    await mkdir(join(dir, String(process.pid)))
    await sweepSecrets(dir, (pid) => pid === 222 || pid === process.pid)
    // A folder with this copy's own ID is from one that crashed before it: this one has written nothing yet.
    expect(await readdir(dir)).toEqual(['222'])
    await sweepSecrets(join(dir, 'missing'))
  })

  it('reads a call for its card and row', () => {
    expect(secretRequestOf('Bash', {})).toBeNull()
    expect(secretRequestOf(REQUEST_SECRET_TOOL, { label: ' GitHub token ', reason: 'to push' })).toEqual({
      label: 'GitHub token',
      reason: 'to push',
    })
    expect(secretRequestOf(REQUEST_SECRET_TOOL, null)).toEqual({ label: 'A secret', reason: '' })
    expect(describeSecretRequest({ label: 'npm one-time password' })).toBe('Ask you for npm one-time password')
  })
})
