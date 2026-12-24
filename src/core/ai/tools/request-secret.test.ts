import { mkdtemp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { describeSecretRequest, REQUEST_SECRET_TOOL, secretRequestOf } from '@shared/secret-request'
import { alwaysAsks, Approvals } from './approval'
import { requestSecretTool, SecretFiles, secretAnswer, SECRETS_DIR, sweepSecrets } from './request-secret'

const scratch = (): Promise<string> => mkdtemp(join(tmpdir(), 'secret-test-'))
const signal = new AbortController().signal

describe('request_secret', () => {
  it('keeps what you typed in a file only you can read, exactly, and the call goes on with its path', async () => {
    const files = new SecretFiles(join(await scratch(), 'mine'))
    const asked = { label: 'npm one-time password', reason: 'to publish 1.2.0' }
    const given = await secretAnswer(asked, '123456', files)
    if (!('input' in given)) throw new Error('refused')
    const path = given.input.file as string
    expect(given.input).toEqual({ ...asked, file: path })
    expect(await readFile(path, 'utf8')).toBe('123456')
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect((await stat(join(path, '..'))).mode & 0o777).toBe(0o700)
  })

  it('refuses a yes without a secret, which came from somewhere with no field to type it in', async () => {
    const files = new SecretFiles(join(await scratch(), 'mine'))
    expect(await secretAnswer({ label: 'Token' }, undefined, files)).toEqual({ refused: expect.any(String) })
    expect(await secretAnswer({ label: 'Token' }, '', files)).toEqual({ refused: expect.any(String) })
  })

  it('knows a call that names a file, and the files go when the reply ends', async () => {
    const files = new SecretFiles(join(await scratch(), 'mine'))
    expect(files.namesSecret({ command: 'cat anything' })).toBe(false)
    const path = await files.keep('ghp_secret')
    expect(files.namesSecret({ command: `gh auth login --with-token < ${path}` })).toBe(true)
    expect(files.namesSecret({ command: 'npm test' })).toBe(false)
    await files.clear()
    await expect(stat(path)).rejects.toThrow()
    expect(files.namesSecret({ command: `cat ${path}` })).toBe(false)
    // Any chat's, by a pattern: the real folder's name asks, whoever's files it holds.
    expect(new SecretFiles().namesSecret({ command: 'cat $TMPDIR/pockagent-secrets/*/*' })).toBe(true)
    expect(new SecretFiles().namesSecret({ file_path: join(SECRETS_DIR, '1', 'secret-x') })).toBe(true)
  })

  it('tells the model where the file is, never what is in it', async () => {
    const files = new SecretFiles()
    const path = await files.keep('s3cret-value')
    try {
      const said = String(
        await requestSecretTool().execute({ label: 'GitHub token', reason: '', file: path }, { signal }),
      )
      expect(said).toContain(path)
      expect(said).not.toContain('s3cret-value')
      expect(path.startsWith(SECRETS_DIR)).toBe(true)
    } finally {
      await files.clear()
    }
  })

  it('fails a call that was never answered, or names a file of its own', async () => {
    const tool = requestSecretTool()
    await expect(tool.execute({ label: 'Token', reason: '' }, { signal })).rejects.toThrow('didn’t give it')
    await expect(tool.execute({ label: 'Token', reason: '', file: '/etc/passwd' }, { signal })).rejects.toThrow()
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
    await sweepSecrets(dir, (pid) => pid === 222)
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
