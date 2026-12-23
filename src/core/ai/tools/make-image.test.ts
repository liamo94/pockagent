import type { ImageModelV4, ImageModelV4CallOptions } from '@ai-sdk/provider'
import { APICallError } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { madeImageName, madeImageOf, pictureCost } from '@shared/made-images'
import { costOf } from '@shared/pricing'
import type { AttachmentInput, UsageEntry } from '@shared/types'
import { makePicture, pictureUsage, type ImageChoice } from '../image-generation'
import { MockImageModel } from '../models/mock-model'
import { makeImageTool, type MakeImageDeps } from './make-image'

const signal = new AbortController().signal
const reply = { chatId: 'chat', messageId: 'reply' }

/** An image model that draws `bytes`, or throws `error`, and keeps what it was asked. */
function imageModel(options: { error?: unknown; mediaType?: string; revisedPrompt?: string } = {}) {
  const calls: ImageModelV4CallOptions[] = []
  const model: ImageModelV4 = {
    specificationVersion: 'v4',
    provider: 'test',
    modelId: 'test-image',
    maxImagesPerCall: 1,
    doGenerate: async (call) => {
      calls.push(call)
      if (options.error) throw options.error
      return {
        images: [new Uint8Array([1, 2, 3])],
        ...(options.mediaType && { mediaTypes: [options.mediaType] }),
        warnings: [],
        response: { timestamp: new Date(), modelId: 'test-image', headers: undefined },
        usage: { inputTokens: 40, outputTokens: 1200, totalTokens: 1240 },
        ...(options.revisedPrompt && {
          providerMetadata: { test: { images: [{ revisedPrompt: options.revisedPrompt }] } },
        }),
      }
    },
  }
  return { model, calls }
}

function choiceOf(model: ImageModelV4, extra: Partial<ImageChoice> = {}): ImageChoice {
  return { model, ref: { providerId: 'openai', modelId: 'test-image' }, name: 'Test Image', ...extra }
}

describe('making a picture (14.6)', () => {
  it('sends the prompt and shape, and logs what the picture cost by its tokens', async () => {
    const { model, calls } = imageModel({ mediaType: 'image/png' })
    const logged: UsageEntry[] = []
    const price = { input: 5, output: 30 }
    const made = await makePicture(
      {
        choice: choiceOf(model, { price, options: { test: { quality: 'medium' } } }),
        prompt: 'A fox',
        shape: 'portrait',
        chatId: 'chat',
      },
      (entry) => logged.push(entry),
      () => 99,
    )
    expect(calls[0]).toMatchObject({
      prompt: 'A fox',
      aspectRatio: '2:3',
      n: 1,
      providerOptions: { test: { quality: 'medium' } },
    })
    expect(made).toMatchObject({ data: new Uint8Array([1, 2, 3]), mediaType: 'image/png' })
    expect(logged).toEqual([
      {
        at: 99,
        chatId: 'chat',
        kind: 'image',
        model: { providerId: 'openai', modelId: 'test-image' },
        usage: { inputTokens: 40, outputTokens: 1200, images: 1, price },
      },
    ])
    // 40 × $5/M + 1200 × $30/M.
    expect(costOf(logged[0]!.usage)).toBeCloseTo(0.0362, 6)
  })

  it('prices a picture by the picture when that’s how the model is sold', () => {
    const usage = pictureUsage(undefined, { input: 0, output: 0, image: 0.04 })
    expect(usage).toEqual({ inputTokens: 0, outputTokens: 0, images: 1, price: { input: 0, output: 0, image: 0.04 } })
    expect(costOf(usage)).toBeCloseTo(0.04, 6)
    expect(pictureCost({ input: 0, output: 0, image: 0.04 })).toBe('4 cents a picture')
    expect(pictureCost({ input: 5, output: 30 })).toBe('a few cents a picture')
    expect(pictureCost(undefined)).toBe('free')
  })

  it('reads the prompt as the model rewrote it, when it says', async () => {
    const { model } = imageModel({ revisedPrompt: '  A red fox in deep snow, soft light. ' })
    const made = await makePicture({ choice: choiceOf(model), prompt: 'A fox', chatId: 'chat' }, () => {})
    expect(made.revisedPrompt).toBe('A red fox in deep snow, soft light.')
  })

  it('says which model turned a prompt down, and doesn’t try again or log it', async () => {
    const refusal = new APICallError({
      message: 'Your request was rejected by the safety system.',
      url: 'https://example.com',
      requestBodyValues: {},
      statusCode: 400,
      isRetryable: false,
    })
    const { model, calls } = imageModel({ error: refusal })
    const log = vi.fn()
    await expect(makePicture({ choice: choiceOf(model), prompt: 'x', chatId: 'chat' }, log)).rejects.toThrow(
      /^Test Image couldn’t make it\. .*safety system/,
    )
    expect(calls).toHaveLength(1)
    expect(log).not.toHaveBeenCalled()
  })

  it('says it stopped when you stop the reply', async () => {
    const stop = new AbortController()
    const { model } = imageModel({ error: Object.assign(new Error('aborted'), { name: 'AbortError' }) })
    stop.abort()
    await expect(
      makePicture({ choice: choiceOf(model), prompt: 'x', chatId: 'chat', signal: stop.signal }, () => {}),
    ).rejects.toThrow('Stopped before the picture was made.')
  })

  it('draws Mock’s picture as a real PNG, a colour from the prompt, and refuses “fail”', async () => {
    const choice = choiceOf(new MockImageModel())
    const one = await makePicture({ choice, prompt: 'a lighthouse', chatId: 'chat' }, () => {})
    const two = await makePicture({ choice, prompt: 'a fox', chatId: 'chat' }, () => {})
    expect(one.mediaType).toBe('image/png')
    expect([...one.data.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(one.data).not.toEqual(two.data)
    await expect(makePicture({ choice, prompt: 'please fail', chatId: 'chat' }, () => {})).rejects.toThrow(
      /safety system/,
    )
  })
})

describe('the make_image tool (14.6)', () => {
  function setup(choice: ImageChoice | null, stops?: MakeImageDeps['stops']) {
    const saved: { messageId: string; picture: AttachmentInput }[] = []
    const tool = makeImageTool({
      ...(stops && { stops }),
      choose: async () => choice,
      save: async (messageId, picture) => {
        saved.push({ messageId, picture })
        return 'att-1'
      },
      log: () => {},
      picture: async (id) =>
        ({
          'fox-1': { chatId: 'chat', kind: 'image', mediaType: 'image/png', data: new Uint8Array([9, 9]) },
          'elsewhere-1': { chatId: 'other', kind: 'image', mediaType: 'image/png', data: new Uint8Array([9]) },
          'notes-1': { chatId: 'chat', kind: 'text', mediaType: 'text/plain', data: new Uint8Array([9]) },
        })[id] ?? null,
    })
    return { tool, saved }
  }

  it('changes a picture in the chat, sending it with the prompt and keeping its shape (14.7)', async () => {
    const { model, calls } = imageModel({ mediaType: 'image/png' })
    const { tool } = setup(choiceOf(model))
    const output = await tool.execute({ prompt: 'Make the fox blue', edit: ' fox-1 ' }, { signal, reply })
    expect(calls[0]).toMatchObject({ prompt: 'Make the fox blue', aspectRatio: undefined })
    expect(calls[0]!.files).toEqual([{ type: 'file', mediaType: 'image/png', data: new Uint8Array([9, 9]) }])
    expect(output).toMatchObject({ attachmentId: 'att-1', editedFrom: 'fox-1' })
    expect(madeImageOf(JSON.stringify(output))).toMatchObject({ editedFrom: 'fox-1' })
    expect(tool.describe!({ prompt: 'Make the fox blue', edit: 'fox-1' })).toBe('Change a picture: Make the fox blue')
    // Asked for another shape, it gets it.
    await tool.execute({ prompt: 'Wider', edit: 'fox-1', shape: 'landscape' }, { signal, reply })
    expect(calls[1]).toMatchObject({ aspectRatio: '3:2' })
  })

  it('changes only a picture from this chat', async () => {
    const { model, calls } = imageModel()
    const { tool } = setup(choiceOf(model))
    for (const edit of ['nope', 'elsewhere-1', 'notes-1'])
      await expect(tool.execute({ prompt: 'Bluer', edit }, { signal, reply })).rejects.toThrow(
        `There’s no picture with the ID ${edit} in this chat.`,
      )
    expect(calls).toEqual([])
  })

  it('keeps the picture with the reply and tells the model only how it was made', async () => {
    const { model } = imageModel({ mediaType: 'image/jpeg', revisedPrompt: 'A red fox, rewritten.' })
    const { tool, saved } = setup(choiceOf(model))
    expect(tool.needsApproval).toBe(false)
    expect(tool.asksAfterOutside).toBe(true)
    const output = await tool.execute({ prompt: '  A red fox: in the snow?  ' }, { signal, reply })
    expect(saved).toEqual([
      {
        messageId: 'reply',
        picture: {
          kind: 'image',
          name: 'A red fox in the snow.jpg',
          mediaType: 'image/jpeg',
          data: new Uint8Array([1, 2, 3]),
        },
      },
    ])
    expect(output).toEqual({
      attachmentId: 'att-1',
      prompt: 'A red fox: in the snow?',
      revisedPrompt: 'A red fox, rewritten.',
      model: 'Test Image',
    })
    // As the harness passes it back, as JSON text, the reply still reads it.
    expect(madeImageOf(JSON.stringify(output))).toEqual(output)
    expect(madeImageOf('Made it.')).toBeNull()
  })

  it('says what’s missing: a prompt, a chat, an image model, or a picture back', async () => {
    const { model } = imageModel()
    const { tool, saved } = setup(choiceOf(model))
    await expect(tool.execute({ prompt: '  ' }, { signal, reply })).rejects.toThrow('Describe the picture first.')
    await expect(tool.execute({ prompt: 'A fox' }, { signal })).rejects.toThrow('only be made in a chat')
    await expect(setup(null).tool.execute({ prompt: 'A fox' }, { signal, reply })).rejects.toThrow(
      'Add an OpenAI, Gemini or SpaceXSI key in Settings → Keys to make pictures.',
    )
    const text = imageModel({ mediaType: 'text/html' })
    await expect(setup(choiceOf(text.model)).tool.execute({ prompt: 'A fox' }, { signal, reply })).rejects.toThrow(
      'isn’t a picture',
    )
    expect(saved).toEqual([])
  })

  it('doesn’t draw past a spending limit on the image model’s provider (Review 2)', async () => {
    const { model, calls } = imageModel()
    const asked: string[] = []
    const past = { limit: { amount: 5, per: 'day' as const }, spent: 5.2, share: 1.04, level: 'over' as const }
    const { tool, saved } = setup(choiceOf(model), async (providerId) => {
      asked.push(providerId)
      return { ...past, key: 'OpenAI · Work' }
    })
    await expect(tool.execute({ prompt: 'A fox' }, { signal, reply })).rejects.toThrow(
      'OpenAI · Work is past its $5.00 daily limit ($5.20 so far), so the picture wasn’t made. Raise the limit in Settings → Usage to make it.',
    )
    expect(asked).toEqual(['openai'])
    expect(calls).toEqual([])
    expect(saved).toEqual([])
    // Kept going past it, or under it, it draws.
    await setup(choiceOf(model), async () => null).tool.execute({ prompt: 'A fox' }, { signal, reply })
    expect(calls).toHaveLength(1)
  })

  it('names a picture from its prompt’s first words', () => {
    expect(madeImageName('A watercolour of a lighthouse at dusk with gulls overhead')).toBe(
      'A watercolour of a lighthouse at dusk with',
    )
    expect(madeImageName('a/b\\c:d')).toBe('a b c d')
    expect(madeImageName('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`)
    expect(madeImageName('  ')).toBe('Picture')
  })
})
