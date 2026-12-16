/**
 * Voice input (10.4): records from the microphone, then hands back the recording as a 16 kHz mono
 * WAV, which every transcriber reads (the Mac's own and OpenAI's), for the composer to transcribe
 * the way an attached audio file is. macOS asks about the microphone the first time (main's
 * `voice.allowMicrophone`, before this runs).
 */

/** The event the "Speak a message" command (⌘⇧D) sends the mic button that's showing. */
export const VOICE_EVENT = 'pockagent:voice'

export interface Recording {
  /** Stops and hands back the WAV, and how long it is. */
  stop(): Promise<{ wav: Uint8Array; seconds: number }>
  /** Stops and throws it away. */
  cancel(): void
}

const RATE = 16_000

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  const release = (): void => stream.getTracks().forEach((track) => track.stop())
  recorder.start()
  return {
    async stop() {
      recorder.stop()
      await stopped
      release()
      return wavOf(await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer())
    },
    cancel() {
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    },
  }
}

/** What MediaRecorder wrote (WebM with Opus), decoded and written again as 16 kHz mono WAV. */
async function wavOf(recorded: ArrayBuffer): Promise<{ wav: Uint8Array; seconds: number }> {
  const decoded = await new AudioContext().decodeAudioData(recorded)
  const frames = Math.max(1, Math.ceil(decoded.duration * RATE))
  const mono = new OfflineAudioContext(1, frames, RATE)
  const source = mono.createBufferSource()
  source.buffer = decoded
  source.connect(mono.destination)
  source.start()
  const samples = (await mono.startRendering()).getChannelData(0)
  return { wav: encodeWav(samples, RATE), seconds: decoded.duration }
}

/** 16-bit PCM WAV: a 44-byte header, then the samples. */
export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(bytes)
  const text = (at: number, s: string): void => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample))
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
  })
  return new Uint8Array(bytes)
}

/** Listening as you speak (12.25): the microphone's sound, sent on as it comes. */
export interface LiveCapture {
  stop(): void
}

/**
 * Sends the microphone's sound to `send` as it comes, as 16-bit mono PCM at `rate` (the browser
 * resamples it), about every tenth of a second, for a recogniser that writes as you speak.
 */
export async function captureLive(rate: number, send: (pcm: Uint8Array) => void): Promise<LiveCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const context = new AudioContext({ sampleRate: rate })
  const source = context.createMediaStreamSource(stream)
  // A ScriptProcessor is deprecated but needs no module file, and a tenth of a second is plenty.
  const frames = 2048
  const processor = context.createScriptProcessor(frames, 1, 1)
  processor.onaudioprocess = (e) => {
    const samples = e.inputBuffer.getChannelData(0)
    const pcm = new Int16Array(samples.length)
    for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, samples[i]!)) * 0x7fff
    send(new Uint8Array(pcm.buffer))
  }
  source.connect(processor)
  // It only runs while connected to the output; it writes nothing to it.
  processor.connect(context.destination)
  return {
    stop() {
      processor.disconnect()
      source.disconnect()
      stream.getTracks().forEach((track) => track.stop())
      void context.close()
    },
  }
}
