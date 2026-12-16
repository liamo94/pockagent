import { describe, expect, it, vi } from 'vitest'
import { transcribe } from 'ai'
import { fileNameFor, serviceTranscription } from './transcription-services'

const wav = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0])
const answering = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }))

describe('transcription services you bring (12.25)', () => {
  it('sends Groq the audio as OpenAI would, with its key, and reads the text', async () => {
    const fetch = answering({ text: ' Hello there. ', language: 'en', duration: 1.5 })
    const choice = serviceTranscription('groq', { key: 'gsk_1' }, fetch)!
    const out = await transcribe({ model: choice.model, audio: wav })
    expect(out.text).toBe('Hello there.')
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer gsk_1')
    expect((init!.body as FormData).get('model')).toBe('whisper-large-v3-turbo')
    expect(choice.price?.audioMinute).toBeCloseTo(0.04 / 60)
  })

  it('names the file by its type, since OpenAI-style servers go by the extension', async () => {
    const fetch = answering({ text: 'Words.' })
    const choice = serviceTranscription('groq', { key: 'gsk_1' }, fetch)!
    await choice.model.doGenerate({ audio: wav, mediaType: 'audio/mp4' })
    expect(((fetch.mock.calls[0]![1]!.body as FormData).get('file') as File).name).toBe('audio.m4a')
    expect(['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/webm;codecs=opus', 'audio/flac'].map(fileNameFor)).toEqual([
      'audio.mp3',
      'audio.wav',
      'audio.wav',
      'audio.webm',
      'audio.flac',
    ])
  })

  it('reaches your own server at its address, with no key needed', async () => {
    const fetch = answering({ text: 'Local words.' })
    const choice = serviceTranscription(
      'custom',
      { key: null, url: 'http://localhost:8080/v1/', model: 'base.en' },
      fetch,
    )!
    expect((await transcribe({ model: choice.model, audio: wav })).text).toBe('Local words.')
    expect(fetch.mock.calls[0]![0]).toBe('http://localhost:8080/v1/audio/transcriptions')
    expect(choice.price).toBeUndefined()
    expect(serviceTranscription('custom', { key: null }, fetch)).toBeNull()
  })

  it('reads ElevenLabs’ and Deepgram’s own answers', async () => {
    const eleven = serviceTranscription(
      'elevenlabs',
      { key: 'xi' },
      answering({ text: 'From Scribe.', language_code: 'eng' }),
    )!
    expect((await transcribe({ model: eleven.model, audio: wav })).text).toBe('From Scribe.')
    const deepgram = serviceTranscription(
      'deepgram',
      { key: 'dg' },
      answering({ results: { channels: [{ alternatives: [{ transcript: 'From Nova.' }] }] } }),
    )!
    expect((await transcribe({ model: deepgram.model, audio: wav })).text).toBe('From Nova.')
  })

  it('says a key was refused in words, and needs a key for a service', async () => {
    const choice = serviceTranscription(
      'deepgram',
      { key: 'bad' },
      answering({ err_msg: 'Invalid credentials.' }, 401),
    )!
    await expect(transcribe({ model: choice.model, audio: wav })).rejects.toThrow('Deepgram didn’t accept the key')
    expect(serviceTranscription('elevenlabs', { key: null })).toBeNull()
  })
})
