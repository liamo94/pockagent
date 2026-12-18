# Speech

Reading a reply aloud is **text to speech**: text in, audio out, the opposite of
[transcription](transcription.md). It's a model of its own, separate from the chat model that wrote
the reply. pockagent has two (12.25), picked in Settings → Audio → Read aloud with:

- **This Mac's voices.** macOS's text to speech, reached from the window through the browser's
  speech synthesis (`renderer/src/lib/speech.ts`). Free and offline, in any voice you've installed:
  System Settings → Accessibility → Spoken Content → System voice → Manage voices adds more,
  including the larger, more natural "Premium" ones. It reads a line at a time, since a long
  utterance can stall.
- **OpenAI's voices** (`core/ai/speech.ts`). `gpt-4o-mini-tts` on your OpenAI key, through the AI
  SDK's `experimental_generateSpeech`, in one of its voices (Coral, Alloy, Ash…), each of which
  speaks every language. It's a neural model that sounds much more like a person, and costs about
  1.5 cents a minute. OpenAI's usage policies ask apps to say a voice like this is AI-generated,
  so Settings does. It shuts down on 6 January 2027: its replacement only speaks through the
  Realtime API, a WebSocket session rather than one request per passage (ROADMAP).

## Why a cloud voice goes in pieces

A speech model makes the whole of what it's sent before it sends any audio back, so a long reply
sent whole would mean a long wait before the first word. pockagent sends it a few lines at a time
(`speechChunks` in `shared/speech.ts`): a short first piece, so reading starts in a second or two,
then pieces of about 600 characters, each one asked for while the one before it plays. The
pieces break between paragraphs, so the voice's tone doesn't reset mid-sentence.

What's read is what a person would say (`shared/spoken.ts`): links as their words, a code block,
a table or a formula named in a few words, and Markdown's marks left out.

## What it costs

OpenAI prices speech by the minute of audio it makes. The provider doesn't say how long the audio
was, so pockagent estimates it from the words (150 a minute, at your speed) and logs it as "Read
aloud" in the usage dashboard, marked as estimated.

## Stopping it

While a reply is read, a "Reading aloud · Stop" pill sits over the composer, wherever the reply has
scrolled to, and Esc stops it, unless something open (⌘K, a menu, a dialog) has Esc first.
