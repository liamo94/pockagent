import { describe, expect, it } from 'vitest'
import {
  openAIRealtimeSpeech,
  SAY_EXACTLY,
  wav,
  type ConnectRealtime,
  type RealtimeSocket,
} from './openai-realtime-speech'

/** A socket that records what's sent and answers with `script` once the response is asked for. */
function fakeSocket(script: object[] | ((sent: string[]) => object[])) {
  const sent: string[] = []
  const listeners: Record<string, ((event: { data: unknown }) => void)[]> = {}
  let closed = false
  let opened: { url: string; headers: Record<string, string> } | null = null
  const emit = (type: string, data?: unknown): void => listeners[type]?.forEach((l) => l({ data }))
  const socket: RealtimeSocket = {
    send(data) {
      sent.push(data)
      if (JSON.parse(data).type === 'response.create')
        queueMicrotask(() => {
          for (const event of typeof script === 'function' ? script(sent) : script)
            emit('message', JSON.stringify(event))
        })
    },
    close() {
      closed = true
    },
    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      ;(listeners[type] ??= []).push(listener)
    },
  }
  const connect: ConnectRealtime = (url, headers) => {
    opened = { url, headers }
    queueMicrotask(() => emit('open'))
    return socket
  }
  return { connect, sent, emit, isClosed: () => closed, opened: () => opened }
}

const audio = (bytes: number[]) => ({
  type: 'response.output_audio.delta',
  delta: Buffer.from(bytes).toString('base64'),
})
const done = (status = 'completed', extra: object = {}) => ({ type: 'response.done', response: { status, ...extra } })

describe('OpenAI’s Realtime voice', () => {
  it('asks for the voice and speed, then says the text exactly, outside any conversation', async () => {
    const fake = fakeSocket([audio([1, 2]), audio([3, 4]), done()])
    const model = openAIRealtimeSpeech('sk-test', fake.connect)
    const result = await model.doGenerate({ text: 'Otters hold hands.', voice: 'marin', speed: 1.25 })

    expect(fake.opened()).toEqual({
      url: 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini',
      headers: { Authorization: 'Bearer sk-test' },
    })
    const [session, response] = fake.sent.map((s) => JSON.parse(s))
    expect(session).toEqual({
      type: 'session.update',
      session: {
        type: 'realtime',
        output_modalities: ['audio'],
        audio: { output: { format: { type: 'audio/pcm', rate: 24000 }, voice: 'marin', speed: 1.25 } },
      },
    })
    expect(response).toEqual({
      type: 'response.create',
      response: {
        conversation: 'none',
        input: [],
        output_modalities: ['audio'],
        instructions: `${SAY_EXACTLY}\n\nOtters hold hands.`,
      },
    })
    expect(result.audio).toEqual(wav(new Uint8Array([1, 2, 3, 4])))
    expect(fake.isClosed()).toBe(true)
  })

  it('makes a WAV the Mac can play: 16-bit mono at 24 kHz', () => {
    const file = wav(new Uint8Array([9, 9, 9, 9]))
    const view = new DataView(file.buffer)
    expect(new TextDecoder().decode(file.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(file.slice(8, 12))).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(24000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(4)
    expect(file.byteLength).toBe(48)
  })

  it('says why when OpenAI refuses or the response fails', async () => {
    const refused = fakeSocket([{ type: 'error', error: { message: 'Incorrect API key provided' } }])
    await expect(openAIRealtimeSpeech('bad', refused.connect).doGenerate({ text: 'Hi' })).rejects.toThrow(
      'OpenAI’s voice failed: Incorrect API key provided',
    )
    const failed = fakeSocket([done('failed', { status_details: { error: { message: 'server_error' } } })])
    await expect(openAIRealtimeSpeech('sk', failed.connect).doGenerate({ text: 'Hi' })).rejects.toThrow(
      'OpenAI’s voice stopped (failed: server_error).',
    )
  })

  it('fails when the socket closes before the response is done', async () => {
    const fake = fakeSocket([audio([1])])
    const said = openAIRealtimeSpeech('sk', fake.connect).doGenerate({ text: 'Hi' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    fake.emit('close')
    await expect(said).rejects.toThrow('OpenAI’s voice hung up before it finished.')
  })

  it('stops and closes the socket when you stop it', async () => {
    const fake = fakeSocket([audio([1])])
    const stop = new AbortController()
    const said = openAIRealtimeSpeech('sk', fake.connect).doGenerate({ text: 'Hi', abortSignal: stop.signal })
    await new Promise((resolve) => setTimeout(resolve, 0))
    stop.abort(new Error('Stopped by you.'))
    await expect(said).rejects.toThrow('Stopped by you.')
    expect(fake.isClosed()).toBe(true)
  })
})
