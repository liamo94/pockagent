import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { CliAnswer, CliLine, CliRequest } from '@shared/cli'
import type { AppEvent, AttachmentInput, Message } from '@shared/types'
import { CliRequests, type CliDeps } from './cli-requests'

const PNG_1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function setup() {
  const listeners = new Set<(event: AppEvent) => void>()
  const emit = (event: AppEvent) => [...listeners].forEach((l) => l(event))
  let last: string | null = null
  const deps = {
    chats: {
      send: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
      stop: vi.fn(),
      isRunning: vi.fn(() => false),
    },
    quick: {
      forCommandLine: vi.fn<(...args: unknown[]) => Promise<string>>(async () => 'new'),
      commandLinePrompt: vi.fn(async (prompt: { name: string; shape: unknown }, words: string) => ({
        message: `${prompt.name}: ${words}`,
        files: [],
        format: prompt.shape ? { name: prompt.name, schema: { type: 'object' } } : null,
        model: null,
      })),
    },
    store: {
      getChat: vi.fn(async (id: string) =>
        id === 'gone' ? null : { id, title: 'Tax', deletedAt: null, temporary: id.startsWith('temp') },
      ),
      search: vi.fn(async () => [
        { chatId: 'c1', title: 'Tax', snippet: 'the [[deadline]]', messageId: 'm', lastActiveAt: 5, archived: false },
      ]),
      listChats: vi.fn(async () => [
        { id: 'old', title: 'Old', deletedAt: null, temporary: false, archivedAt: null, lastActiveAt: 1 },
        { id: 'new', title: 'New', deletedAt: null, temporary: false, archivedAt: null, lastActiveAt: 9 },
        { id: 'temp1', title: 'Secret', deletedAt: null, temporary: true, archivedAt: null, lastActiveAt: 10 },
        { id: 'done', title: 'Done', deletedAt: null, temporary: false, archivedAt: 3, lastActiveAt: 11 },
      ]),
      listMessages: vi.fn(async () => [
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'When is it due?' }], attachments: [], createdAt: 1 },
      ]),
      listPersonas: vi.fn(async () => []),
      deleteChat: vi.fn(async () => {}),
      listPrompts: vi.fn(async () => [
        { name: 'Summarise', shape: null, systemPrompt: null },
        { name: 'Triage', shape: { fields: [], schema: { type: 'object' } }, systemPrompt: 'Be brief.' },
        { name: 'Translate', shape: null, systemPrompt: null },
      ]),
    },
    providers: {
      models: vi.fn(async () => [
        { providerId: 'openai', modelId: 'gpt-5', name: 'GPT-5' },
        { providerId: 'anthropic', modelId: 'claude-opus-5-5', name: 'Opus 5.5' },
      ]),
      defaultModel: vi.fn(async () => ({ providerId: 'anthropic', modelId: 'claude-opus-5-5' })),
    },
    subscribe: (listener: (event: AppEvent) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    openChat: vi.fn(),
    checkAttachments: vi.fn((files: AttachmentInput[]) => {
      for (const f of files) if (f.data.byteLength > 100) throw new Error(`${f.name} is too large to attach.`)
    }),
    shrink: null,
    lastChat: { get: vi.fn(async () => last), set: vi.fn(async (id: string) => void (last = id)) },
    answer: vi.fn(async () => true),
  }
  const requests = new CliRequests(deps as unknown as CliDeps)
  /** Runs a request, as the socket would: its lines, whether it ended, and a ⌃C to close it. */
  const run = async (request: CliRequest) => {
    const lines: CliLine[] = []
    let ended = false
    const closers: (() => void)[] = []
    const close = () => closers.forEach((c) => c())
    let said: (message: CliAnswer) => void = () => {}
    await requests.handle(request, {
      write: (line) => lines.push(line),
      finish: (line) => {
        if (line) lines.push(line)
        ended = true
        close()
      },
      onClose: (listener) => closers.push(listener),
      onMessage: (listener) => (said = listener),
    })
    return { lines, ended: () => ended, close, say: (message: CliAnswer) => said(message) }
  }
  const finishReply = (chatId: string) =>
    emit({
      type: 'message-updated',
      message: {
        id: 'r',
        chatId,
        role: 'assistant',
        parts: [{ type: 'text', text: 'Hi.' }],
        status: 'complete',
        createdAt: Date.now() + 1,
        usage: null,
      } as unknown as Message,
    })
  return { deps, run, emit, finishReply, listeners, setLast: (id: string) => (last = id) }
}

describe('what the command line asks the app (10.8)', () => {
  it('streams the reply in a new chat, then ends', async () => {
    const { run, finishReply, deps } = setup()
    const asked = await run({ command: 'ask', text: 'hello' })
    finishReply('new')
    expect(asked.lines).toEqual([
      { type: 'chat', id: 'new' },
      { type: 'text', text: 'Hi.' },
      { type: 'done', usage: null },
    ])
    expect(deps.chats.stop).not.toHaveBeenCalled()
    expect(deps.lastChat.set).toHaveBeenCalledWith('new')
  })

  it('lists the models --model takes, the default marked (CLI review)', async () => {
    const { run } = setup()
    expect((await run({ command: 'models' })).lines).toEqual([
      { type: 'model', id: 'openai/gpt-5', name: 'GPT-5', isDefault: false },
      { type: 'model', id: 'anthropic/claude-opus-5-5', name: 'Opus 5.5', isDefault: true },
      { type: 'done', usage: null },
    ])
  })

  it('names the models command when a model isn’t there', async () => {
    const { run } = setup()
    expect((await run({ command: 'ask', text: 'hi', model: 'openai/gpt-9' })).lines).toEqual([
      { type: 'error', message: 'There’s no model openai/gpt-9 connected. pockagent models lists them.' },
    ])
  })

  it('carries on the last chat with -c, or says there isn’t one (CLI review)', async () => {
    const { run, deps, setLast } = setup()
    expect((await run({ command: 'ask', text: 'more', continue: true })).lines).toEqual([
      { type: 'error', message: 'There’s no chat to carry on yet. Ask without -c first.' },
    ])
    setLast('gone')
    expect((await run({ command: 'ask', text: 'more', continue: true })).lines[0]).toMatchObject({ type: 'error' })
    setLast('c1')
    const asked = await run({ command: 'ask', text: 'more', continue: true })
    expect(asked.lines).toEqual([{ type: 'chat', id: 'c1' }])
    expect(deps.quick.forCommandLine).not.toHaveBeenCalled()
    expect(deps.chats.send).toHaveBeenCalledWith('c1', 'more', [], { format: null })
  })

  it('makes a temporary chat, forgets it when the reply ends, and never as the last chat (CLI review)', async () => {
    const { run, deps, finishReply } = setup()
    await run({ command: 'ask', text: 'secret', temporary: true })
    expect(deps.quick.forCommandLine).toHaveBeenCalledWith({ model: null, temporary: true, folder: null }, [])
    expect(deps.lastChat.set).not.toHaveBeenCalled()
    finishReply('new')
    await vi.waitFor(() => expect(deps.store.deleteChat).toHaveBeenCalledWith('new'))
  })

  it('forgets a temporary chat after ⌃C, once its reply has stopped', async () => {
    const { run, deps } = setup()
    deps.chats.isRunning.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false)
    const asked = await run({ command: 'ask', text: 'secret', temporary: true })
    asked.close()
    expect(deps.chats.stop).toHaveBeenCalledWith('new')
    await vi.waitFor(() => expect(deps.store.deleteChat).toHaveBeenCalledWith('new'))
  })

  it('attaches files given with -f by what they are, and refuses audio and binaries (CLI review)', async () => {
    const { run, deps } = setup()
    const b64 = (text: string) => Buffer.from(text).toString('base64')
    await run({
      command: 'ask',
      text: 'look',
      files: [
        { name: 'notes.md', data: b64('# Notes') },
        { name: 'dot.png', data: PNG_1x1 },
        { name: 'paper.pdf', data: b64('%PDF-1.7') },
        { name: 'deck.pptx', data: b64('PK') },
      ],
    })
    const sent = deps.chats.send.mock.calls[0]![2] as AttachmentInput[]
    expect(sent.map((a) => [a.kind, a.name, a.mediaType])).toEqual([
      ['text', 'notes.md', 'text/plain'],
      ['image', 'dot.png', 'image/png'],
      ['pdf', 'paper.pdf', 'application/pdf'],
      ['document', 'deck.pptx', expect.stringContaining('presentation')],
    ])
    await expect(run({ command: 'ask', text: 'hear', files: [{ name: 'a.m4a', data: b64('x') }] })).rejects.toThrow(
      'attach audio and video in pockagent',
    )
    await expect(
      run({
        command: 'ask',
        text: 'what',
        files: [{ name: 'a.bin', data: Buffer.from([0, 1, 2]).toString('base64') }],
      }),
    ).rejects.toThrow('only images, PDFs')
  })

  it('shrinks an image that’s too big on this Mac, or says it can’t (CLI review)', async () => {
    const { run, deps } = setup()
    const big = { name: 'photo.heic', data: Buffer.from('heic bytes').toString('base64') }
    await expect(run({ command: 'ask', text: 'see', files: [big] })).rejects.toThrow('couldn’t be made small enough')
    ;(deps as { shrink: unknown }).shrink = vi.fn(async () => [{ mediaType: 'image/jpeg', data: new Uint8Array([1]) }])
    await run({ command: 'ask', text: 'see', files: [big] })
    expect((deps.chats.send.mock.calls[0]![2] as AttachmentInput[])[0]).toMatchObject({
      kind: 'image',
      name: 'photo.jpg',
      mediaType: 'image/jpeg',
    })
  })

  it('checks what was piped in before making a chat for it (CLI review)', async () => {
    const { run, deps } = setup()
    await expect(run({ command: 'ask', text: 'review', piped: 'x'.repeat(200) })).rejects.toThrow(
      'Piped in.txt is too large',
    )
    expect(deps.quick.forCommandLine).not.toHaveBeenCalled()
  })

  it('won’t follow a chat that’s already replying (CLI review)', async () => {
    const { run, deps } = setup()
    deps.chats.isRunning.mockReturnValue(true)
    expect((await run({ command: 'ask', text: 'more', chat: 'c1' })).lines).toEqual([
      { type: 'error', message: 'That chat is still replying. Wait for it, or stop it first.' },
    ])
    expect(deps.chats.send).not.toHaveBeenCalled()
  })

  it('doesn’t send, or keep the chat, when ⌃C came while it was being made (CLI review)', async () => {
    const { deps } = setup()
    let made: (id: string) => void = () => {}
    deps.quick.forCommandLine.mockImplementation(() => new Promise((resolve) => (made = resolve)))
    const requests = new CliRequests(deps as unknown as CliDeps)
    let close = () => {}
    const handled = requests.handle(
      { command: 'ask', text: 'hi' },
      { write: () => {}, finish: () => {}, onClose: (listener) => (close = listener), onMessage: () => {} },
    )
    await vi.waitFor(() => expect(deps.quick.forCommandLine).toHaveBeenCalled())
    close()
    made('new')
    await handled
    expect(deps.chats.send).not.toHaveBeenCalled()
    expect(deps.store.deleteChat).toHaveBeenCalledWith('new')
  })

  it('stops the reply when the terminal closes mid-reply', async () => {
    const { run, deps, listeners } = setup()
    const asked = await run({ command: 'ask', text: 'hi' })
    asked.close()
    expect(deps.chats.stop).toHaveBeenCalledWith('new')
    expect(listeners.size).toBe(0)
  })

  it('sends a JSON Schema or a shape by name with the message (CLI review)', async () => {
    const { run, deps } = setup()
    const asked = await run({
      command: 'ask',
      text: 'tea',
      schema: { text: '{"type":"object","properties":{"n":{"type":"number"}}}', name: 'count' },
    })
    expect(asked.lines[0]).toEqual({ type: 'chat', id: 'new', shaped: true })
    expect(deps.chats.send.mock.calls[0]![3]).toEqual({
      format: { name: 'count', schema: { type: 'object', properties: { n: { type: 'number' } } } },
    })
    await run({ command: 'ask', text: 'lunch friday', schema: { shape: 'event' } })
    expect((deps.chats.send.mock.calls[1]![3] as { format: { name: string } }).format.name).toBe('Event')
    await run({ command: 'ask', text: 'x', schema: { shape: 'triage' } })
    expect((deps.chats.send.mock.calls[2]![3] as { format: { name: string } }).format.name).toBe('Triage')
    await expect(run({ command: 'ask', text: 'x', schema: { text: '[1]', name: 'S' } })).rejects.toThrow(
      '--schema: A schema is a JSON object',
    )
    await expect(run({ command: 'ask', text: 'x', schema: { shape: 'Nope' } })).rejects.toThrow(
      '--schema takes a JSON Schema, its file, or a shape: Event, Contact, Reminder, Triage.',
    )
  })

  it('links a new chat to a folder, if it is one (CLI review)', async () => {
    const { run, deps } = setup()
    const folder = mkdtempSync(join(tmpdir(), 'pockagent-here-'))
    await run({ command: 'ask', text: 'fix it', folder })
    expect(deps.quick.forCommandLine).toHaveBeenCalledWith({ model: null, temporary: false, folder }, [])
    expect((await run({ command: 'ask', text: 'fix it', folder: join(folder, 'missing') })).lines).toEqual([
      { type: 'error', message: `${join(folder, 'missing')} isn’t a folder.` },
    ])
  })

  it('runs a saved prompt by name or the start of one, with its instructions and shape (CLI review)', async () => {
    const { run, deps } = setup()
    await run({ command: 'ask', text: 'the logs', prompt: 'tri' })
    expect(deps.quick.forCommandLine).toHaveBeenCalledWith(
      { model: null, temporary: false, folder: null, systemPrompt: 'Be brief.' },
      [],
    )
    expect(deps.chats.send.mock.calls[0]!.slice(1)).toEqual([
      'Triage: the logs',
      [],
      { format: { name: 'Triage', schema: { type: 'object' } } },
    ])
    // A prompt needs no words of yours.
    await run({ command: 'ask', text: '', prompt: 'summarise' })
    expect(deps.chats.send.mock.calls[1]![1]).toBe('Summarise: ')
    await expect(run({ command: 'ask', text: 'x', prompt: 't' })).rejects.toThrow(
      '“t” could be “Triage” or “Translate”. Say which.',
    )
    await expect(run({ command: 'ask', text: 'x', prompt: 'nope' })).rejects.toThrow(
      'There’s no saved prompt “nope”. pockagent prompts lists them.',
    )
  })

  it('lists saved prompts by name (CLI review)', async () => {
    const { run } = setup()
    expect((await run({ command: 'prompts' })).lines).toEqual([
      { type: 'saved-prompt', name: 'Summarise', shaped: false },
      { type: 'saved-prompt', name: 'Translate', shaped: false },
      { type: 'saved-prompt', name: 'Triage', shaped: true },
      { type: 'done', usage: null },
    ])
  })

  it('passes your answer to a tool that waits in its chat, until the reply ends (CLI review)', async () => {
    const { run, deps, finishReply } = setup()
    const asked = await run({ command: 'ask', text: 'tool' })
    asked.say({ type: 'answer', toolCallId: 't1', answer: { allow: 'once' } })
    expect(deps.answer).toHaveBeenCalledWith('new', 't1', { allow: 'once' })
    finishReply('new')
    asked.say({ type: 'answer', toolCallId: 't2', answer: { deny: true } })
    expect(deps.answer).toHaveBeenCalledTimes(1)
  })

  it('finds chats by what was said, or lists the latest you’ve used (CLI review)', async () => {
    const { run } = setup()
    expect((await run({ command: 'search', query: ' deadline ' })).lines).toEqual([
      { type: 'found', id: 'c1', title: 'Tax', snippet: 'the [[deadline]]', lastActiveAt: 5, done: false },
      { type: 'done', usage: null },
    ])
    expect((await run({ command: 'search', query: '' })).lines.map((l) => ('id' in l ? l.id : l.type))).toEqual([
      'new',
      'old',
      'done',
    ])
  })

  it('shows a chat as Markdown, the last one by default (CLI review)', async () => {
    const { run, setLast } = setup()
    expect((await run({ command: 'show' })).lines).toEqual([
      { type: 'error', message: 'Say which chat: pockagent show ID (pockagent search finds one).' },
    ])
    setLast('c1')
    const shown = (await run({ command: 'show' })).lines
    expect(shown[0]).toEqual({ type: 'chat', id: 'c1' })
    expect(shown[1]).toMatchObject({ type: 'text', text: expect.stringContaining('When is it due?') })
    expect((await run({ command: 'show', chat: 'gone' })).lines).toEqual([
      { type: 'error', message: 'There’s no chat gone.' },
    ])
  })

  it('keeps a temporary chat for pockagent chat, never as -c’s, and forgets only temporary ones (CLI review)', async () => {
    const { run, deps, finishReply } = setup()
    deps.quick.forCommandLine.mockResolvedValueOnce('temp1')
    await run({ command: 'ask', text: 'secret', temporary: true, keep: true })
    finishReply('temp1')
    await run({ command: 'ask', text: 'more', chat: 'temp1' })
    expect(deps.store.deleteChat).not.toHaveBeenCalled()
    expect(deps.lastChat.set).not.toHaveBeenCalled()
    await run({ command: 'forget', chat: 'c1' })
    expect(deps.store.deleteChat).not.toHaveBeenCalled()
    await run({ command: 'forget', chat: 'temp1' })
    await vi.waitFor(() => expect(deps.store.deleteChat).toHaveBeenCalledWith('temp1'))
  })

  it('opens the app or a chat', async () => {
    const { run, deps } = setup()
    await run({ command: 'open', chat: 'c1' })
    expect(deps.openChat).toHaveBeenCalledWith('c1')
  })
})
