import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CliLine, CliRequest } from '@shared/cli'
import type { AppEvent } from '@shared/types'

// Attachments' checks live beside Electron's protocol; only their size check matters here.
vi.mock('./attachments', () => ({
  checkAttachments: (files: { name: string; data: Uint8Array }[]) => {
    for (const f of files) if (f.data.byteLength > 10) throw new Error(`${f.name} is too large to attach.`)
  },
}))

const { CommandLine } = await import('./cli-server')

let dir: string
let listeners: Set<(event: AppEvent) => void>
let deps: ReturnType<typeof makeDeps>

function makeDeps() {
  return {
    socket: join(dir, 's.sock'),
    install: { dir: join(dir, 'bin'), name: 'pockagent', node: '/node', script: '/cli.js' },
    chats: {
      send: vi.fn(async () => {}),
      stop: vi.fn(),
      isRunning: vi.fn(() => false),
    },
    quick: { forCommandLine: vi.fn(async () => 'new') },
    store: { getChat: vi.fn(async () => ({ id: 'c1' })), listPersonas: vi.fn(async () => []) },
    providers: { models: vi.fn(async () => []) },
    subscribe: (listener: (event: AppEvent) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    openChat: vi.fn(),
  }
}

const commandLine = () => new CommandLine(deps as never)

/** Sends a request and collects the lines back until the app ends the connection. */
function ask(request: CliRequest): Promise<CliLine[]> {
  return new Promise((resolve, reject) => {
    const socket = connect(deps.socket)
    let read = ''
    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`))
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
  listeners = new Set()
  deps = makeDeps()
})
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('the command-line tool’s socket (10.8)', () => {
  it('installs the command under its name, and only starts once for two quick changes (CLI review)', async () => {
    deps.install.name = 'pockagent-dev'
    const cli = commandLine()
    await Promise.all([cli.apply(true), cli.apply(true)])
    expect(await readFile(join(dir, 'bin', 'pockagent-dev'), 'utf8')).toContain("exec '/node' '/cli.js'")
    expect((await stat(deps.socket)).mode & 0o777).toBe(0o600)
    await cli.apply(false)
    await expect(stat(join(dir, 'bin', 'pockagent-dev'))).rejects.toThrow()
    await expect(stat(deps.socket)).rejects.toThrow()
  })

  it('leaves your own command alone and closes the socket, once (CLI review)', async () => {
    await mkdir(join(dir, 'bin'))
    await writeFile(join(dir, 'bin', 'pockagent'), '#!/bin/sh\necho mine\n')
    const cli = commandLine()
    await expect(cli.apply(true)).rejects.toThrow('isn’t pockagent’s')
    await expect(stat(deps.socket)).rejects.toThrow()
    // Asked again with no change, it doesn't try (and say so) again.
    await expect(cli.apply(true)).resolves.toBeUndefined()
    expect(await readFile(join(dir, 'bin', 'pockagent'), 'utf8')).toContain('mine')
  })

  it('streams the reply in a new chat, then ends', async () => {
    const cli = commandLine()
    await cli.apply(true)
    deps.chats.send.mockImplementation(async () => {
      for (const listener of listeners) {
        listener({
          type: 'message-updated',
          message: {
            id: 'r',
            chatId: 'new',
            role: 'assistant',
            parts: [{ type: 'text', text: 'Hi.' }],
            status: 'complete',
            createdAt: Date.now() + 1,
            usage: null,
          } as never,
        })
      }
    })
    expect(await ask({ command: 'ask', text: 'hello' })).toEqual([
      { type: 'chat', id: 'new' },
      { type: 'text', text: 'Hi.' },
      { type: 'done', usage: null },
    ])
    expect(deps.chats.stop).not.toHaveBeenCalled()
    await cli.close()
  })

  it('checks what was piped in before making a chat for it (CLI review)', async () => {
    const cli = commandLine()
    await cli.apply(true)
    expect(await ask({ command: 'ask', text: 'review', piped: 'x'.repeat(20) })).toEqual([
      { type: 'error', message: 'Piped in.txt is too large to attach.' },
    ])
    expect(deps.quick.forCommandLine).not.toHaveBeenCalled()
    await cli.close()
  })

  it('won’t follow a chat that’s already replying (CLI review)', async () => {
    const cli = commandLine()
    await cli.apply(true)
    deps.chats.isRunning.mockReturnValue(true)
    expect(await ask({ command: 'ask', text: 'more', chat: 'c1' })).toEqual([
      { type: 'error', message: 'That chat is still replying. Wait for it, or stop it first.' },
    ])
    expect(deps.chats.send).not.toHaveBeenCalled()
    await cli.close()
  })

  it('doesn’t send when ⌃C came while the chat was being made (CLI review)', async () => {
    const cli = commandLine()
    await cli.apply(true)
    let made: () => void = () => {}
    deps.quick.forCommandLine.mockImplementation(() => new Promise((resolve) => (made = () => resolve('new'))))
    const socket = connect(deps.socket)
    await new Promise<void>((resolve) => socket.on('connect', resolve))
    socket.write(`${JSON.stringify({ command: 'ask', text: 'hi' })}\n`)
    await vi.waitFor(() => expect(deps.quick.forCommandLine).toHaveBeenCalled())
    socket.destroy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    made()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(deps.chats.send).not.toHaveBeenCalled()
    await cli.close()
  })

  it('stops the reply when the terminal closes mid-reply', async () => {
    const cli = commandLine()
    await cli.apply(true)
    let sent: () => void = () => {}
    const sending = new Promise<void>((resolve) => (sent = resolve))
    deps.chats.send.mockImplementation(async () => sent())
    const socket = connect(deps.socket)
    socket.on('connect', () => socket.write(`${JSON.stringify({ command: 'ask', text: 'hi' })}\n`))
    await sending
    socket.destroy()
    await vi.waitFor(() => expect(deps.chats.stop).toHaveBeenCalledWith('new'))
    expect(listeners.size).toBe(0)
    await cli.close()
  })
})
