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

## Stopping

Every run gets an `AbortController`. Pressing ⌘. aborts it, the AI SDK closes the HTTP stream, and
the provider stops writing, so you stop paying for tokens too. Whatever arrived so far is saved
with status `stopped`.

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
