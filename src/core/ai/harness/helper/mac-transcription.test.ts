import { existsSync, readFileSync } from 'node:fs'
import { transcribe } from 'ai'
import { describe, expect, it } from 'vitest'
import type { HelperLine, RunHelper } from './helper'
import { macLanguages, MacTranscription } from './mac-transcription'

describe('MacTranscription', () => {
  it('hands the helper the audio as a file, in the language asked for, and deletes it after', async () => {
    let asked: { path: string; language: string | null; download: boolean } | null = null
    let heard: number[] = []
    const run: RunHelper = async function* (command, request) {
      expect(command).toBe('transcribe')
      asked = request as typeof asked
      heard = [...readFileSync(asked!.path)]
      yield { type: 'start', language: 'fr_FR', seconds: 4 } as HelperLine
      yield { type: 'segment', text: 'Bonjour.', start: 0, end: 1.2 } as HelperLine
      yield { type: 'segment', text: ' Ça va ?', start: 1.2, end: 2.5 } as HelperLine
      yield { type: 'done', language: 'fr_FR', seconds: 4 } as HelperLine
    }
    const result = await transcribe({ model: new MacTranscription(run, 'fr_FR'), audio: new Uint8Array([1, 2, 3]) })
    expect(result.text).toBe('Bonjour. Ça va ?')
    expect(result.segments).toEqual([
      { text: 'Bonjour.', startSecond: 0, endSecond: 1.2 },
      { text: 'Ça va ?', startSecond: 1.2, endSecond: 2.5 },
    ])
    expect(result.language).toBe('fr_FR')
    expect(result.durationInSeconds).toBe(4)
    expect(heard).toEqual([1, 2, 3])
    expect(asked!.language).toBe('fr_FR')
    expect(asked!.download).toBe(true)
    expect(existsSync(asked!.path)).toBe(false)
  })

  it('says when it downloads a language first, and when that’s done (7.22)', async () => {
    const heard: (string | null)[] = []
    const run: RunHelper = async function* () {
      yield { type: 'downloading', language: 'fr_FR' } as HelperLine
      yield { type: 'start', language: 'fr_FR', seconds: 1 } as HelperLine
      yield { type: 'done', language: 'fr_FR', seconds: 1 } as HelperLine
    }
    const model = new MacTranscription(run, 'fr_FR', true, (language) => heard.push(language))
    await transcribe({ model, audio: new Uint8Array([1]) })
    expect(heard).toEqual(['fr_FR', null])
  })

  it('stops the helper when the transcription is stopped (7.22)', async () => {
    let signal: AbortSignal | undefined
    // Stopped once the helper runs: a fixed wait could stop it before, on a busy machine.
    let started!: () => void
    const running = new Promise<void>((r) => (started = r))
    const run: RunHelper = async function* (_command, _request, s) {
      signal = s
      yield { type: 'start' } as HelperLine
      await new Promise((_, failed) => {
        s!.addEventListener('abort', () => failed(s!.reason))
        started()
      })
    }
    const stop = new AbortController()
    const done = transcribe({
      model: new MacTranscription(run, null),
      audio: new Uint8Array([1]),
      abortSignal: stop.signal,
    })
    await running
    stop.abort()
    await expect(done).rejects.toThrow()
    expect(signal?.aborted).toBe(true)
  })

  it('tells the helper not to download a language in local-only mode', async () => {
    let download: unknown
    const run: RunHelper = async function* (_command, request) {
      download = (request as { download: boolean }).download
      yield { type: 'done' } as HelperLine
    }
    await transcribe({ model: new MacTranscription(run, 'de_DE', false), audio: new Uint8Array([1]) })
    expect(download).toBe(false)
  })

  it('deletes the audio when the helper fails too', async () => {
    let path = ''
    const run: RunHelper = async function* (_command, request) {
      path = (request as { path: string }).path
      yield* []
      throw new Error('This Mac can’t transcribe Klingon.')
    }
    await expect(transcribe({ model: new MacTranscription(run, null), audio: new Uint8Array([1]) })).rejects.toThrow(
      'Klingon',
    )
    expect(existsSync(path)).toBe(false)
  })
})

describe('macLanguages', () => {
  it('lists what this Mac can transcribe by name, and its own', async () => {
    const run: RunHelper = async function* () {
      yield {
        type: 'languages',
        current: 'en_GB',
        languages: [
          { id: 'fr_FR', name: 'French (France)', installed: false },
          { id: 'en_GB', name: 'English (United Kingdom)', installed: true },
        ],
      } as HelperLine
    }
    expect(await macLanguages(run)).toEqual({
      current: 'en_GB',
      languages: [
        { id: 'en_GB', name: 'English (United Kingdom)', installed: true },
        { id: 'fr_FR', name: 'French (France)', installed: false },
      ],
    })
  })
})
