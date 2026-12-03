# Streaming

Models write one token at a time, and providers can send each token as soon as it exists. That's
**streaming**. Without it you'd stare at a spinner for the whole reply. With it, the first words
show up in under a second.

Providers stream over HTTP using server-sent events, and each provider names its events
differently. The AI SDK turns all of them into one set of **stream parts**: `text-delta`,
`reasoning-delta`, `tool-call`, `finish-step`, `error` and more. `runAgent` reads them in a
`for await` loop over `result.fullStream` (`core/ai/loop/agent-loop.ts`).

## Getting it to the screen

The model call runs in Electron's main process, but the reply shows in the UI process. So each
change crosses IPC as a small update, not the whole reply:

1. `PartsBuilder.append` adds the new text to the reply's last part and returns a `PartUpdate`
   such as `{ index: 0, append: "lo!" }` (`shared/message-parts.ts`).
2. Main sends it as a `message-delta` event.
3. The UI applies it with `applyPartUpdate` from the same file, so both sides always agree on
   what the reply looks like.

The parts are only saved to the database when the reply finishes. So a chat you open partway
through a reply can't be loaded from the database alone: the updates that follow would add to
parts the UI never got. `ChatService.listMessages` fills the reply in from `ChatRunner`, which
keeps the `PartsBuilder` for each run in progress.

## Stopping

Every run gets an `AbortController`. Pressing ⌘. aborts it, the AI SDK closes the HTTP stream, and
the provider stops writing, so you stop paying for tokens too. Whatever arrived so far is saved
with status `stopped`.

## When a request fails

A request can fail in two places. Before the stream starts, the provider answers with an HTTP
error (429 rate limited, 529 overloaded, 400 for a prompt that's too long), and the AI SDK throws
an `APICallError` with the status code and the provider's response body. After it starts, the
connection can drop, and an `error` part arrives after some text already has.

The AI SDK retries 429s and 5xx errors twice by itself, waiting longer each time and following the
`retry-after` header. If every try fails, it throws a `RetryError` that wraps them.

`classifyError` (`core/ai/errors.ts`) sorts all of this into a few kinds, by what would fix it:
a bad key, no credit, a chat too long for the model, rate limits, an overloaded provider, a dropped
connection, and so on. Status codes alone aren't enough. OpenAI sends "out of credit" as a 429, the
same as a rate limit, though waiting won't help. Anthropic sends "prompt is too long" as a 400, the
same as any other bad request. So it also reads the `code`, `type` and `message` from the
provider's error body (`{ error: { type, message } }` from both). An error event partway through a
stream reaches us as a `StreamProviderError`, with the status it stands for filled in by the
provider.

Each kind gets one sentence, and some get an action (`errorAction`), which is saved with the
failed reply and shown as a button: Open Settings, the billing page, New chat or Switch model. The
mock provider in dev builds can make each of these happen on demand; see
[models and providers](models-and-providers.md).

## Why a reply ends

The last part of every model call, `finish-step`, says why the model stopped: its **finish
reason**. The common ones:

- `stop`: it finished what it wanted to say.
- `tool-calls`: it stopped to ask for tools. The agent loop runs them and calls the model again.
- `length`: it hit its output token limit (`max_tokens`) partway through. The reply looks
  finished but isn't.
- `content-filter`: the provider's safety filter cut it off.

A cut-off reply still arrives as a normal stream, so without the finish reason you can't tell it
apart. `runAgent` returns the last one, `ChatRunner` saves it on the message, and the UI shows
"Cut off" or "Blocked" next to the model name.
