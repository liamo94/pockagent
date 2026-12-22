import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CliConnection } from '@core/cli/cli-requests'
import type { CliLine, CliRequest } from '@shared/cli'
import { CommandLine, lastCliChat } from './cli-server'

let dir: string
let handle: ReturnType<typeof vi.fn<(request: CliRequest, connection: CliConnection) => Promise<void>>>

const commandLine = (name = 'pockagent') =>
  new CommandLine({
    socket: join(dir, 's.sock'),
    install: { dir: join(dir, 'bin'), name, node: '/node', script: '/cli.js' },
    requests: { handle },
  })

/** Sends a request and collects the lines back until the app ends the connection. */
function ask(request: CliRequest | string): Promise<CliLine[]> {
  return new Promise((resolve, reject) => {
    const socket = connect(join(dir, 's.sock'))
    let read = ''
    socket.on('connect', () => socket.write(`${typeof request === 'string' ? request : JSON.stringify(request)}\n`))
    socket.on('data', (chunk) => (read += chunk.toString()))
    socket.on('error', reject)
    socket.on('close', () =>
      resolve(
        read
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as CliLine),
      ),
    )
  })
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pockagent-cli-'))
  handle = vi.fn(async (_request, connection) => {
    connection.write({ type: 'text', text: 'Hi.' })
    connection.finish({ type: 'done', usage: null })
  })
})
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('the command-line tool’s socket (10.8)', () => {
  it('installs the command under its name, and only starts once for two quick changes (CLI review)', async () => {
    const cli = commandLine('pockagent-dev')
    await Promise.all([cli.apply(true), cli.apply(true)])
    expect(await readFile(join(dir, 'bin', 'pockagent-dev'), 'utf8')).toContain("exec '/node' '/cli.js'")
    expect((await stat(join(dir, 's.sock'))).mode & 0o777).toBe(0o600)
    await cli.apply(false)
    await expect(stat(join(dir, 'bin', 'pockagent-dev'))).rejects.toThrow()
    await expect(stat(join(dir, 's.sock'))).rejects.toThrow()
  })

  it('leaves your own command alone and closes the socket, once (CLI review)', async () => {
    await mkdir(join(dir, 'bin'))
    await writeFile(join(dir, 'bin', 'pockagent'), '#!/bin/sh\necho mine\n')
    const cli = commandLine()
    await expect(cli.apply(true)).rejects.toThrow('isn’t pockagent’s')
    await expect(stat(join(dir, 's.sock'))).rejects.toThrow()
    // Asked again with no change, it doesn't try (and say so) again.
    await expect(cli.apply(true)).resolves.toBeUndefined()
    expect(await readFile(join(dir, 'bin', 'pockagent'), 'utf8')).toContain('mine')
  })

  it('hands each request to the requests, and their lines back', async () => {
    const cli = commandLine()
    await cli.apply(true)
    expect(await ask({ command: 'models' })).toEqual([
      { type: 'text', text: 'Hi.' },
      { type: 'done', usage: null },
    ])
    expect(handle.mock.calls[0]![0]).toEqual({ command: 'models' })
    await cli.close()
  })

  it('says so when a request can’t be read, or fails', async () => {
    const cli = commandLine()
    await cli.apply(true)
    expect(await ask('not json')).toEqual([
      { type: 'error', message: 'The command line sent something pockagent couldn’t read.' },
    ])
    handle.mockRejectedValueOnce(new Error('No.'))
    expect(await ask({ command: 'models' })).toEqual([{ type: 'error', message: 'No.' }])
    await cli.close()
  })

  it('passes on what the terminal sends after the request, even sent with it (CLI review)', async () => {
    const cli = commandLine()
    await cli.apply(true)
    const heard: unknown[] = []
    handle.mockImplementationOnce(async (_request, connection) => {
      connection.onMessage((message) => {
        heard.push(message)
        if (heard.length === 2) connection.finish({ type: 'done', usage: null })
      })
    })
    const answer = { type: 'answer', toolCallId: 't1', answer: { allow: 'once' } }
    const socket = connect(join(dir, 's.sock'))
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ command: 'ask', text: 'hi' })}\n${JSON.stringify(answer)}\nnot json\n`),
    )
    await vi.waitFor(() => expect(heard).toEqual([answer]))
    socket.write(`${JSON.stringify(answer)}\n`)
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    socket.destroy()
    await cli.close()
  })

  it('reads a character split between two chunks whole (CLI review)', async () => {
    const cli = commandLine()
    await cli.apply(true)
    const bytes = Buffer.from(`${JSON.stringify({ command: 'ask', text: 'costs €5' })}\n`)
    const at = bytes.indexOf(Buffer.from('€')) + 1
    const socket = connect(join(dir, 's.sock'))
    socket.on('connect', () => {
      socket.write(bytes.subarray(0, at))
      setTimeout(() => socket.write(bytes.subarray(at)), 50)
    })
    await vi.waitFor(() => expect(handle).toHaveBeenCalled())
    expect(handle.mock.calls[0]![0]).toEqual({ command: 'ask', text: 'costs €5' })
    socket.destroy()
    await cli.close()
  })

  it('tells the requests when the terminal closes', async () => {
    const cli = commandLine()
    await cli.apply(true)
    const closed = vi.fn()
    handle.mockImplementationOnce(async (_request, connection) => connection.onClose(closed))
    const socket = connect(join(dir, 's.sock'))
    socket.on('connect', () => socket.write(`${JSON.stringify({ command: 'ask', text: 'hi' })}\n`))
    await vi.waitFor(() => expect(handle).toHaveBeenCalled())
    socket.destroy()
    await vi.waitFor(() => expect(closed).toHaveBeenCalled())
    await cli.close()
  })

  it('adds its folder to your login profile once, and says the line for a shell it doesn’t know (CLI review)', async () => {
    const was = { home: process.env.HOME, shell: process.env.SHELL }
    process.env.HOME = dir
    try {
      process.env.SHELL = '/bin/zsh'
      await writeFile(join(dir, '.zprofile'), 'eval "$(/opt/homebrew/bin/brew shellenv)"\n')
      const cli = new CommandLine({
        socket: join(dir, 's.sock'),
        install: { dir: join(dir, '.local', 'bin'), name: 'pockagent', node: '/node', script: '/cli.js' },
        requests: { handle },
      })
      expect(await cli.addToPath()).toEqual({ file: '~/.zprofile', line: 'export PATH="$HOME/.local/bin:$PATH"' })
      await cli.addToPath()
      const profile = await readFile(join(dir, '.zprofile'), 'utf8')
      expect(profile.startsWith('eval "$(/opt/homebrew/bin/brew shellenv)"\n\n# Added by pockagent')).toBe(true)
      expect(profile.match(/export PATH/g)).toHaveLength(1)
      process.env.SHELL = '/usr/local/bin/fish'
      expect(await cli.addToPath()).toEqual({ file: null, line: 'export PATH="$HOME/.local/bin:$PATH"' })
    } finally {
      process.env.HOME = was.home
      process.env.SHELL = was.shell
    }
  })

  it('keeps the last chat the command line used, for -c', async () => {
    const last = lastCliChat(join(dir, 'cli.json'))
    expect(await last.get()).toBeNull()
    await last.set('abc')
    expect(await last.get()).toBe('abc')
    expect((await stat(join(dir, 'cli.json'))).mode & 0o777).toBe(0o600)
    await writeFile(join(dir, 'cli.json'), 'garbled')
    expect(await last.get()).toBeNull()
  })
})
