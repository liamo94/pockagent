import type { TranscriptionModelV4, TranscriptionModelV4CallOptions } from '@ai-sdk/provider'
import type { TranscriptionLanguages } from '@shared/types'
import { withAudioFile } from '../../../lib/audio-files'
import type { TranscriptionChoice } from '../../transcription'
import type { RunHelper } from './helper'

/**
 * Transcription on this Mac (7.7): the helper's `transcribe`, which runs Apple's SpeechAnalyzer on
 * the device. Free, private and fast, but it has to be told the language: Settings → Audio's, or
 * the Mac's own. A language used for the first time downloads from Apple, once. It reads the
 * audio from a file, so the audio is written to the temp folder while it works, and deleted after
 * (core/lib/audio-files.ts).
 * See docs/concepts/transcription.md.
 */

/** File extensions by media type, for the temp copy: macOS reads a file by its extension. */
const EXTENSIONS: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
}

export class MacTranscription implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4'
  readonly provider = 'apple'
  readonly modelId = 'speech-analyzer'

  constructor(
    private run: RunHelper,
    /** An identifier like `en_GB`, or null for the Mac's language. */
    private language: string | null,
    /** Whether a language this Mac hasn't got may download from Apple: not in local-only mode (7.6). */
    private download = true,
    /** Hears when it does, and null once it has it, for the chip to say so (7.22). */
    private downloading?: (language: string | null) => void,
  ) {}

  async doGenerate(options: TranscriptionModelV4CallOptions) {
    const name = `audio.${EXTENSIONS[options.mediaType] ?? 'm4a'}`
    const audio = typeof options.audio === 'string' ? Buffer.from(options.audio, 'base64') : options.audio
    return withAudioFile(name, audio, async (path) => {
      const segments: { text: string; startSecond: number; endSecond: number }[] = []
      let language: string | undefined
      let seconds: number | undefined
      let downloaded = false
      for await (const line of this.run(
        'transcribe',
        { path, language: this.language, download: this.download },
        options.abortSignal,
      )) {
        if (line.type === 'downloading' && typeof line.language === 'string') {
          downloaded = true
          this.downloading?.(line.language)
        } else if (line.type === 'start' && downloaded) {
          this.downloading?.(null)
        } else if (line.type === 'segment' && typeof line.text === 'string') {
          segments.push({ text: line.text.trim(), startSecond: Number(line.start), endSecond: Number(line.end) })
        } else if (line.type === 'done') {
          if (typeof line.language === 'string') language = line.language
          if (typeof line.seconds === 'number') seconds = line.seconds
        }
      }
      return {
        text: segments.map((s) => s.text).join(' '),
        segments,
        language,
        durationInSeconds: seconds,
        warnings: [],
        response: { timestamp: new Date(), modelId: this.modelId },
      }
    })
  }
}

/**
 * This Mac's transcription, in `language` (null for the Mac's own), downloading it if it may, and
 * telling `downloading` when it does. Free, so Usage shows $0.
 */
export const macTranscription = (
  run: RunHelper,
  language: string | null,
  download = true,
  downloading?: (language: string | null) => void,
): TranscriptionChoice => ({
  model: new MacTranscription(run, language, download, downloading),
  ref: { providerId: 'apple', modelId: 'speech-analyzer' },
  price: { input: 0, output: 0, audioMinute: 0 },
})

/** What this Mac can transcribe, from the helper, named in the Mac's language and sorted by name. */
export async function macLanguages(run: RunHelper): Promise<TranscriptionLanguages> {
  for await (const line of run('languages', {})) {
    if (line.type !== 'languages' || !Array.isArray(line.languages)) continue
    const languages = (line.languages as TranscriptionLanguages['languages']).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    )
    return { current: typeof line.current === 'string' ? line.current : null, languages }
  }
  return { current: null, languages: [] }
}
