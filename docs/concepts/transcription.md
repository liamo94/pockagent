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
development. One that also tells who said what says `speakers`: Google's (below). Your Mac has one too (below). `chooseTranscription` picks which transcribes each
file, and `core/ai/transcription.ts` does the rest.

## On your Mac

macOS 26 has a speech model of its own, small enough to run on the Mac's chip: Apple's
**SpeechAnalyzer**. pockagent reaches it through its Swift helper (`native/helper/speech.swift`,
`core/ai/harness/helper/mac-transcription.ts`), which wraps it as a `TranscriptionModelV4` like
any other. It's free, nothing leaves the Mac, and it's fast: 9 seconds of speech in under half a
second. So it's the default; Settings → Audio can switch to OpenAI.

The catch is **language**. A hosted model like `gpt-transcribe` listens first and works out the
language itself. SpeechAnalyzer is a model per language, and has to be told which: given German
while expecting English, it heard "Guten Norden, Peuter is das wetter schön". So it uses your
Mac's language unless you pick another, and a language it hasn't used before downloads from
Apple once, like a dictionary for a spell checker. That download is the one time the Mac's
transcription goes online, so local-only mode waits for it.

Some newer models do hear audio directly (Gemini, OpenAI's audio models), and hear tone and
background sound a transcript loses. None of the providers pockagent has can take audio in a chat
yet, so for now everything goes through a transcript.

## When it happens

Transcribing costs money and takes a few seconds, so it happens once, when you attach the file.
The chip says "Transcribing…" until it's done, then the length and the words ("3:12 · 450 words").
Clicking it plays the audio; its ⋯ menu shows the transcript, which is exactly what the model
gets. The transcript is saved with the message and goes to the model on every request after, like
any text file, as `<file name="memo.m4a">…</file>`.

### Stopping one

Removing the chip while it says "Transcribing…" stops the transcription (7.22). The chip's
signal reaches the AI SDK's `transcribe` as `abortSignal`, the same way Stop reaches a streaming
reply: the request to OpenAI is cancelled, and the helper running the Mac's model is killed.

Cancelling a request stops your wait, but not necessarily the provider's work. OpenAI starts once
it has the audio, and may finish (and charge for) a transcription nobody is waiting for. Nothing
in the API says whether it did. So pockagent watches the upload (`watchUpload`, which sends the
request body as a stream and notes when the last of it is taken): a call stopped after the audio
had all gone is logged at its estimated cost, so spending limits don't run low, and one stopped
before that logs nothing, since OpenAI never had the whole file. "Taken" means Node's fetch has
read the last of the body to send, not that OpenAI has said it got it, so a stop in the instant
between counts as spent. On the Mac, stopping is free and immediate. Clearing the composer
(Clear the composer in ⌘K) stops a transcription too, as removing its chip does, and so does
Mock's, in development.

The first time the Mac transcribes a language, it downloads it from Apple, which can take a while.
The helper says so with a `downloading` line, and the chip says "Downloading French…" until it's
installed.

Audio in a saved prompt works the same way. It's transcribed once, when you add it in Settings →
Saved prompts, and its transcript is saved with the prompt. Each time the prompt runs, the message
gets the audio and that transcript, so running a prompt never pays to transcribe it again. Usage
logs that one transcription with no chat.

With Record requests on, each transcription shows in the [inspector](requests.md) like a chat
model's request: the audio it was sent, the transcript that came back, the language it heard and
each segment's timing. Real models return segments; Mock returns none.

## Size

Your Mac takes any size. OpenAI takes files up to 25 MB, about 25 minutes of audio at normal quality. Speech doesn't need
normal quality: a bigger file is shrunk first with macOS's `afconvert` to one channel at 16 kHz
and 24 kbps, which is how transcription models listen anyway, and fits about two hours. Ogg and
WebM, which macOS can't read, have to be under 25 MB to start with.

## Who said what

A transcript is just the words. In a meeting, who said them matters as much, and the chat model
can't tell from the text alone. Telling voices apart is a job of its own, **diarization**: the
model hears where one voice stops and another starts, and labels each stretch "Speaker 1",
"Speaker 2". It doesn't know who anyone is, only that these stretches sound like the same person,
so naming them is yours ("Name speakers…").

OpenAI's last model that did it shuts in February 2027, and its new one doesn't, so pockagent
asks Google's `gemini-transcribe-1`, with its diarization switch on (8.14,
`core/ai/diarization.ts`). Google labels each stretch of its reply with a speaker (`spk:0`), which
pockagent turns into a line per turn. Two things follow from how it works:

- **The labels only mean something within one request.** Google can label up to 15 minutes at a
  time, so a longer recording goes in parts, and "Speaker 1" in one part is just whoever spoke
  first there. Each part says so. Each part is also its own paid request: Google charges for
  one as soon as it's done, whatever happens to the next, so pockagent logs each part's cost as it
  comes back rather than once at the end.
- **The AI SDK's tidy result left the labels out.** `transcribe()` hands back text and segment
  times, the same for every provider, and Google's `speaker` isn't one of those fields. So for
  this pockagent goes one level down, to the model's own `doGenerate`, whose reply keeps the raw
  body. A common shape across providers is handy until you need what makes one different.

## Video

A transcription model only hears: OpenAI's takes an `.mp4`, but uses only its sound. So for a
video (8.13), pockagent takes the soundtrack out on your Mac first, with `avconvert`, which uses
the same AVFoundation that plays videos in QuickTime, and keeps that, shrunk to speech quality,
rather than the video. A two-hour film is gigabytes; its speech is about 20 MB. Main reads the
video from where it is on disk, so even a huge one never passes through the window.

## Cost

On your Mac it's free. Chat models are priced by the token. Transcription models are priced by the minute of audio:
`gpt-transcribe` is $0.0045 a minute, so an hour costs about 27 cents. models.dev doesn't list
transcription models, so the price is in `shared/audio.ts`, and a transcription's usage records
its seconds (`audioSeconds`) rather than tokens. It's logged like any other model call, so Usage
shows it as Transcriptions. The model doesn't say how long the audio was, so the UI reads that
from the file before sending it. A recording made in a browser (WebM) doesn't say either until
it's been read to the end, so the UI seeks past its end first. When the UI still can't tell, main
asks macOS's `afinfo`, which reads most formats and always reads the M4A a big file is shrunk to.
When nothing can tell (`afinfo` doesn't read Ogg), the call is counted as unpriced, not as free.

## Speaking to pockagent

Voice input (10.4) is transcription again: the mic records a WAV, the same transcriber turns it into
text, and the text goes in the composer. Going the other way, reading a reply aloud is
text-to-speech, a third kind of model ([speech](speech.md)): a Mac voice, offline, or OpenAI's.

### Words as you speak (12.25)

With this Mac, OpenAI or ElevenLabs as the transcriber, the words come into the composer while you talk. That's
**streaming speech recognition**: the microphone's sound goes to the recogniser a tenth of a second
at a time (`renderer/src/lib/voice.ts`, 16-bit PCM), and it says back its best guess at the words so
far. The newest words are rough and get revised as more sound arrives: a recogniser hears "I", then
"Ice", then "Ice cream" a beat later, once the next sound tells it which. Older words settle, and
punctuation usually comes only then, with the whole sentence in view. `core/ai/dictation.ts` keeps
the two apart, what's `said` and the `tentative` rest.

- **This Mac:** the helper's `listen` command takes the sound on stdin and runs Apple's
  SpeechAnalyzer with its `progressiveTranscription` preset, which reports volatile (partial)
  results and then final ones.
- **OpenAI:** `gpt-live-transcribe` over the Realtime API's WebSocket, through the AI SDK's
  `experimental_streamTranscribe`, which sends 24 kHz PCM and hands back deltas as the words come.
  It's a different model from `gpt-transcribe`, which only transcribes once the sound is committed
  (when you stop), even over the same WebSocket. Hearing as you speak costs more: $0.017 a minute
  against `gpt-transcribe`'s $0.0045.
- **ElevenLabs:** Scribe v2 Realtime (`scribe_v2_realtime`) over its own WebSocket, written by hand
  (`elevenLabsRecogniser`): 16 kHz PCM as base64 in JSON messages. Its `partial_transcript` is the
  whole of the words since the last settled run, not a delta, so each one replaces the tentative
  rest; a `committed_transcript` settles them. With **voice activity detection**
  (`commit_strategy=vad`) it settles a run each time you pause, so words firm up as you go; when
  you stop, a last `commit` settles what's left. A settle from a pause can cross with that one, so
  it waits a moment after each for more; and once you've stopped, a late error keeps what's on
  screen rather than throwing it away. Its key goes in a header, which a standard
  WebSocket can't send (only a Node library like `ws` can), so pockagent buys a **single-use
  token** with the key first and connects with that: good for one connection, the way a browser
  app would do it. $0.22 an hour, against $0.20 for the same Scribe on a recording.

A model that only hears the finished recording gets one go with all the context, so it can be a
little more accurate; a streaming one trades that for showing you something at once. Whatever
streamed, the final words replace it when you stop.

### Bringing your own (12.25)

Settings → Audio → Transcribe with also offers services you bring with their own key: ElevenLabs'
Scribe, Deepgram's Nova-3 and Groq's Whisper, and any server that speaks OpenAI's transcription
API, like whisper.cpp's server or faster-whisper on this Mac (`core/ai/transcription-services.ts`).
For a recording you attach, each is one HTTP request, written as an AI SDK transcription model, so
it's used, shrunk and logged like OpenAI's. ElevenLabs writes what you say as you speak (above);
the others write it when you stop. Their keys are kept apart from
chat providers', in `audio-keys.json`, encrypted the same way. Or you can use your own dictation
app (macOS Dictation, Superwhisper): pockagent's mic goes, ⌘⇧D starts macOS Dictation through the
Edit menu's own `startDictation:` action, and whatever your app types in the composer is just text.

So a spoken conversation with pockagent is three models in a row: speech to text, the chat model,
text to speech. The chat model never hears you; it reads a transcript and writes text. That's
why a misheard word can be fixed before sending, and why the reply's code blocks and links are
left out when it's spoken: they were written to be read. Apps with a "voice mode" either do the
same three steps quickly, or use a model trained on audio itself, which hears tone and can be
interrupted, but costs more and is a different model from the one you chat with.
