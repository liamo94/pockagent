import { describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { messageText } from '@shared/message-parts'
import type { AppEvent } from '@shared/types'
import { ChatService } from './chat-service'
import type { ProviderRegistry } from '../ai/models/registry'
import { SettingsStore } from '../settings/settings-store'
import { SqliteChatStore } from '../storage/sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

/** A stream that sends `chunks` as text, then finishes; `hang` keeps it open until aborted. */
function streamOf(chunks: string[], options: { error?: unknown; hang?: boolean } = {}) {
  return async ({ abortSignal }: { abortSignal?: AbortSignal }) => ({
    stream: new ReadableStream<LanguageModelV4StreamPart>({
      async start(controller) {
        controller.enqueue({ type: 'text-start', id: '1' })
        for (const delta of chunks) controller.enqueue({ type: 'text-delta', id: '1', delta })
        if (options.error) {
          controller.enqueue({ type: 'error', error: options.error })
        } else if (options.hang) {
          await new Promise((resolve) => abortSignal?.addEventListener('abort', resolve))
          controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          return
        }
        controller.enqueue({ type: 'text-end', id: '1' })
        controller.enqueue({ type: 'finish', usage, finishReason: { unified: 'stop', raw: 'stop' } })
        controller.close()
      },
    }),
  })
}

function setup(chat: MockLanguageModelV4, options: { visible?: boolean } = {}) {
  const store = new SqliteChatStore(':memory:')
  const events: AppEvent[] = []
  const unseen = vi.fn()
  const titler = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: '"Greeting the user."' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
  })
  const providers = {
    languageModel: (ref: { modelId: string }) => (ref.modelId === 'claude-haiku' ? titler : chat),
    models: () => [
      { ...model, name: 'Test' },
      { providerId: 'anthropic', modelId: 'claude-haiku', name: 'Haiku' },
    ],
  } as unknown as ProviderRegistry
  const settings = new SettingsStore(null)
  settings.update({ systemPrompt: 'Be brief.' })
  const service = new ChatService({
    store,
    providers,
    settings,
    emit: (event) => events.push(event),
    isWindowVisible: () => options.visible ?? false,
    onUnseenReply: unseen,
    onStatusesChanged: () => {},
  })
  return { store, service, events, unseen, titler }
}

/** The newest reply, once one exists (before that, your own message is the last one). */
const lastMessage = async (store: SqliteChatStore, chatId: string) => {
  const reply = (await store.listMessages(chatId)).findLast((m) => m.role === 'assistant')
  if (!reply) throw new Error('No reply yet')
  return reply
}

describe('ChatService', () => {
  it('streams a reply, saves it, and names the chat', async () => {
    const chatModel = new MockLanguageModelV4({ doStream: streamOf(['Hel', 'lo!']) })
    const { store, service, events, unseen } = setup(chatModel)
    const chat = await store.createChat(model)

    await service.send(chat.id, 'hi there', [])
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce())

    expect(await lastMessage(store, chat.id)).toMatchObject({ status: 'complete', finishReason: 'stop' })
    expect(messageText(await lastMessage(store, chat.id))).toBe('Hello!')
    expect(events.flatMap((e) => (e.type === 'message-delta' ? [e.update] : []))).toEqual([
      { index: 0, part: { type: 'text', text: 'Hel' } },
      { index: 0, append: 'lo!' },
    ])
    expect(chatModel.doStreamCalls[0]!.prompt[0]).toMatchObject({ role: 'system', content: 'Be brief.' })

    // Window hidden: the reply is unread and you get told about it.
    expect(service.getStatuses()).toEqual({ [chat.id]: 'unread' })
    expect(unseen).toHaveBeenCalledOnce()

    await vi.waitFor(async () => expect((await store.getChat(chat.id))!.title).toBe('Greeting the user'))
  })

  it('clears unread when you are looking at the chat', async () => {
    const { store, service, unseen } = setup(new MockLanguageModelV4({ doStream: streamOf(['ok']) }), { visible: true })
    const chat = await store.createChat(model)
    service.setViewing(chat.id)
    await service.send(chat.id, 'hi', [])
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(false))
    expect((await lastMessage(store, chat.id)).status).toBe('complete')
    expect(service.getStatuses()).toEqual({})
    expect(unseen).not.toHaveBeenCalled()
  })

  it('shows provider errors in the chat', async () => {
    const { store, service } = setup(new MockLanguageModelV4({ doStream: streamOf([], { error: new Error('boom') }) }))
    const chat = await store.createChat(model)
    await service.send(chat.id, 'hi', [])
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(false))
    expect((await lastMessage(store, chat.id)).status).toBe('error')
    expect((await lastMessage(store, chat.id)).error).toBe('boom')
    expect((await lastMessage(store, chat.id)).finishReason).toBeNull()
    expect(service.getStatuses()).toEqual({ [chat.id]: 'error' })
  })

  it('recovers when something fails before the reply starts', async () => {
    const { store, service, events } = setup(new MockLanguageModelV4({ doStream: streamOf(['ok']) }))
    const chat = await store.createChat(model)
    vi.spyOn(store, 'listMessages').mockRejectedValueOnce(new Error('disk full'))
    await service.send(chat.id, 'hi', [])
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(false))
    expect(service.getStatuses()).toEqual({})
    expect(events).toContainEqual({ type: 'toast', kind: 'error', message: 'disk full' })

    // And you can send again.
    await service.send(chat.id, 'hi again', [])
    await vi.waitFor(async () => expect(messageText(await lastMessage(store, chat.id))).toBe('ok'))
  })

  it('keeps partial text when stopped', async () => {
    const { store, service } = setup(new MockLanguageModelV4({ doStream: streamOf(['partial'], { hang: true }) }))
    const chat = await store.createChat(model)
    await service.send(chat.id, 'hi', [])
    await vi.waitFor(async () => expect(messageText(await lastMessage(store, chat.id))).toBe(''))
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(true))
    await new Promise((r) => setTimeout(r, 20))
    service.stop(chat.id)
    await vi.waitFor(async () => expect((await lastMessage(store, chat.id)).status).toBe('stopped'))
    expect(messageText(await lastMessage(store, chat.id))).toBe('partial')
    expect(service.getStatuses()).toEqual({})
  })

  it('edits your last message and asks again', async () => {
    const chatModel = new MockLanguageModelV4({ doStream: [await streamOf(['one'])({}), await streamOf(['two'])({})] })
    const { store, service } = setup(chatModel)
    const chat = await store.createChat(model)
    await service.send(chat.id, 'first', [])
    await vi.waitFor(async () => expect(messageText(await lastMessage(store, chat.id))).toBe('one'))

    await service.editLast(chat.id, 'second')
    await vi.waitFor(async () => expect(messageText(await lastMessage(store, chat.id))).toBe('two'))
    expect((await store.listMessages(chat.id)).map((m) => messageText(m))).toEqual(['second', 'two'])
  })

  it('sends attachments as image and text parts', async () => {
    const chatModel = new MockLanguageModelV4({ doStream: streamOf(['seen']) })
    const { store, service } = setup(chatModel)
    const chat = await store.createChat(model)
    await service.send(chat.id, 'what is this', [
      { kind: 'image', name: 'a.png', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) },
      { kind: 'text', name: 'notes.md', mediaType: 'text/markdown', data: new TextEncoder().encode('# hi') },
    ])
    await vi.waitFor(async () => expect((await lastMessage(store, chat.id)).status).toBe('complete'))
    const user = chatModel.doStreamCalls[0]!.prompt.find((m) => m.role === 'user')!
    expect(user.content).toMatchObject([
      { type: 'file', mediaType: 'image/png' },
      { type: 'text', text: '<file name="notes.md">\n# hi\n</file>' },
      { type: 'text', text: 'what is this' },
    ])
  })
})
