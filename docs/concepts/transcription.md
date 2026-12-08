# Transcription

Chat models read text and, often, images. Most don't hear audio: Claude doesn't, and neither do
the OpenAI chat models pockagent uses. So an audio file you attach is first turned into text by a
**transcription model**, a model that does only that: speech in, text out. The chat model then
reads the transcript like any text file.

## A different kind of model

A transcription model isn't a chat model with a different prompt. It has its own AI SDK type,
`TranscriptionModelV4`, and its own call, `transcribe`, next to `streamText` for chat:

```ts
const { text, durationInSeconds } = await transcribe({ model, audio: bytes })
```

There's no conversation, no system prompt and nothing streamed back: one file goes up, one
transcript comes down. Providers that have one say so on their definition (`transcription` in
`core/ai/models/definition.ts`); today that's OpenAI's `gpt-transcribe`, plus Mock's in
development. `ProviderRegistry.transcriptionModel()` hands out the first connected one, and
`core/ai/transcription.ts` does the rest.

Some newer models do hear audio directly (Gemini, OpenAI's audio models), and hear tone and
background sound a transcript loses. None of the providers pockagent has can take audio in a chat
yet, so for now everything goes through a transcript.

## When it happens

Transcribing costs money and takes a few seconds, so it happens once, when you attach the file.
The chip says "Transcribing…" until it's done, then the length and the words ("3:12 · 450 words").
Clicking it plays the audio; its ⋯ menu shows the transcript, which is exactly what the model
gets. The transcript is saved with the message and goes to the model on every request after, like
any text file, as `<file name="memo.m4a">…</file>`.

Audio in a saved prompt works the same way. It's transcribed once, when you add it in Settings →
Saved prompts, and its transcript is saved with the prompt. Each time the prompt runs, the message
gets the audio and that transcript, so running a prompt never pays to transcribe it again. Usage
logs that one transcription with no chat.

With Record requests on, each transcription shows in the [inspector](requests.md) like a chat
model's request: the audio it was sent, the transcript that came back, the language it heard and
each segment's timing. Real models return segments; Mock returns none.

## Size

OpenAI takes files up to 25 MB, about 25 minutes of audio at normal quality. Speech doesn't need
normal quality: a bigger file is shrunk first with macOS's `afconvert` to one channel at 16 kHz
and 24 kbps, which is how transcription models listen anyway, and fits about two hours. Ogg and
WebM, which macOS can't read, have to be under 25 MB to start with.

## Cost

Chat models are priced by the token. Transcription models are priced by the minute of audio:
`gpt-transcribe` is $0.0045 a minute, so an hour costs about 27 cents. models.dev doesn't list
transcription models, so the price is in `shared/audio.ts`, and a transcription's usage records
its seconds (`audioSeconds`) rather than tokens. It's logged like any other model call, so Usage
shows it as Transcriptions. The model doesn't say how long the audio was, so the UI reads that
from the file before sending it. A recording made in a browser (WebM) doesn't say either until
it's been read to the end, so the UI seeks past its end first. When the UI still can't tell, main
asks macOS's `afinfo`, which reads most formats and always reads the M4A a big file is shrunk to.
When nothing can tell (`afinfo` doesn't read Ogg), the call is counted as unpriced, not as free.
