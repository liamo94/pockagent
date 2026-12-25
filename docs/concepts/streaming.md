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
2. Main sends it as a `message-delta` event, with `seq`: 1 for the reply's first update, 2 for
   the next.
3. The UI applies it with `applyDelta` from the same file, so both sides always agree on what
   the reply looks like.

### Drawing it

A model can send a hundred small updates a second, and a reply is Markdown, which has to be parsed
before it can be shown. Redoing the whole reply for every update gets slower as the reply grows:
by the end of a 10,000-character reply, the window was busy 99% of the time just keeping up. Two
things keep the work small and the same size all the way through:

- **Parse only what changed.** A Markdown document is a list of top-level blocks: paragraphs,
  headings, lists, code blocks, tables. Once the next block has started, the ones before it can't
  change, so `MarkdownBlocks` (`shared/markdown-blocks.ts`) remembers where the last block starts
  and only parses from there. The UI renders each finished block once and keeps it. Two things
  reach across blocks, link definitions and footnotes, so a reply with either renders whole.
  A code block is one block however long it gets, so while one is open the UI cuts its code into
  runs of lines and highlights each run once, redoing only the last (`shared/streaming-code.ts`).
- **Draw at most once a frame.** The screen redraws 60 to 120 times a second. Updates that arrive
  between two frames are applied together in one store update (`Batcher` in `shared/batcher.ts`),
  so React renders once for all of them.

Chat apps that render Markdown as it streams all meet this, and solve it the same two ways. A
half-written reply is also briefly invalid Markdown (a code block without its closing fence, a
table without its divider row); rendering it anyway, and letting the next update fix it, is the
usual choice.

The parts are only saved to the database when the reply finishes. So a chat you open partway
through a reply can't be loaded from the database alone: the updates that follow would add to
parts the UI never got. `ChatService.listMessages` fills the reply in from `ChatRunner`, which
keeps the `PartsBuilder` for each run in progress.

That reply is a snapshot, while updates keep arriving. Some may already be in the snapshot, and
some may have been sent while it was on its way. So the snapshot carries `seq`, the number of
updates it includes. The UI skips an update whose number it already has. A number further ahead
than the next one means some went missing, and the UI fetches the chat again. It's the same idea
as TCP's sequence numbers, on a much smaller scale.

## What a running chat is doing

The same stream parts say what a reply is doing, so a chat you aren't looking at can say more than
a spinner. `ChatRunner` turns them into the chat's status (`activity` in
`shared/chat-status.ts`): reasoning is **Thinking…**, text is **Writing…**, a tool call is what
its card says ("Read package.json", "Searching the web"), and once every tool is back it's
Thinking again while the next model call reads the results. A wait to retry and a tool waiting for
you come first ("Needs you: Run rm -rf dist"). The chat list shows it as the row's second line,
⌘K and the menu bar's Active list as its label. Each change is sent only when the activity
changes, not with every token.

## Stopping

Every run gets an `AbortController`. Pressing ⌘. aborts it, the AI SDK closes the HTTP stream, and
the provider stops writing, so you stop paying for tokens too. Whatever arrived so far is saved
with status `stopped`.

## When a request fails

A request can fail in two places. Before the stream starts, the provider answers with an HTTP
error (429 rate limited, 529 overloaded, 400 for a prompt that's too long), and the AI SDK throws
an `APICallError` with the status code and the provider's response body. After it starts, the
connection can drop, and an `error` part arrives after some text already has.

`classifyError` (`core/ai/errors.ts`) sorts all of this into a few kinds, by what would fix it:
a bad key, no credit, a chat too long for the model, rate limits, an overloaded provider, a dropped
connection, and so on. Status codes alone aren't enough. OpenAI sends "out of credit" as a 429, the
same as a rate limit, though waiting won't help. Anthropic sends "prompt is too long" as a 400, the
same as any other bad request. So it also reads the `code`, `type` and `message` from the
provider's error body (`{ error: { type, message } }` from both). An error event partway through a
stream reaches us as a `StreamProviderError`, with the status it stands for filled in by the
provider. A harness like Claude Code has no status codes to give. When it names the problem
("overloaded", "model_not_found"), the harness throws a `KnownError` with that kind. Otherwise its
error is plain text, and the same rules read that text on its own.

Each kind gets one sentence, and some get an action (`errorAction`), which is saved with the
failed reply and shown as a button: Open Settings, the billing page, New chat or Switch model. The
mock provider in dev builds can make each of these happen on demand; see
[models and providers](models-and-providers.md).

## Retrying

Some failures clear up by themselves: a rate limit resets, a busy server catches up, a dropped
connection comes back. So `runAgent` tries those again before showing you an error.

The usual way is **exponential backoff**: wait, and double the wait after each failure (1s, 2s,
4s). If everyone hitting a struggling server retried at once and at a steady pace, it would never
recover; backing off gives it room. Providers can also say exactly how long to wait, in a
`retry-after` header (seconds, or a date) or OpenAI's `retry-after-ms`. When they do, we wait that
long instead. `planRetry` (`core/ai/retry.ts`) makes the call: which errors are worth retrying, how
long to wait, and when to give up (after three retries, or when the wait would be over 30s).

There's one catch with streaming. Once words have arrived, retrying would send them again, so the
reply would repeat itself. The loop only retries a model call that failed before saying anything.
A connection that drops halfway shows the error, and Retry starts the reply over. In a reply that
uses tools, each model call counts on its own, so the second call can be retried even though the
first one already wrote text.

The AI SDK can retry too (`maxRetries`, two retries by default), but it does it silently: you see
the typing dots and nothing else. We turn it off for replies (`maxRetries: 0`) and retry
ourselves, so the loop can send a `retrying` event and the UI can show "Rate limited. Retrying in
4s". Titles still use the SDK's retries; when those all fail, the SDK throws a `RetryError` that
wraps them.

## When the connection goes quiet

A connection can die without either end hearing it close: the Wi-Fi changes, a router drops it, a
proxy times it out. A dropped connection that closes says so (`terminated`), and is handled above.
One that just stops gives nothing to react to. Before the watchdog, the only thing that ended it
was undici's (Node's HTTP client's) 300 s body timeout: five minutes of "replying", then "Failed to
process successful response". If nothing came back at all, the same five minutes and then
"Couldn't reach the provider".

The obvious fix, a timer that resets on every word, would cut off healthy replies. A model that
thinks can go minutes without a word, and shows nothing while it does unless the provider sends
its thinking. So providers keep the connection busy with **keep-alives**, sent only so that
nothing in between decides it's dead:

- Anthropic sends `ping` events through the whole stream. Claude 4.7 and later hide their
  thinking by default (`display: "omitted"`): a thinking block arrives as one empty delta and its
  signature, with pings between.
- OpenAI's Responses API sends a `keepalive` event every 30 s, for reasoning that shows no
  summary (said by OpenAI on its forum, February 2026; not in its API reference). With a summary,
  its pieces arrive as reasoning deltas.
- OpenRouter sends SSE comments, `: OPENROUTER PROCESSING`, while it waits for the model.
- Gemini and xAI document none. Gemini sends nothing until its first thought summary or word.

The AI SDK hides all of these: a ping makes no stream part, OpenAI's `keepalive` is an event it
doesn't know, and the SSE parser drops comments before anything sees them. The SDK has its own
timeouts (`timeout: { firstChunkMs, chunkMs }`), but they count only output (text, thinking with
words in it, tool input), so they'd cut off a model thinking in silence too.

So the watchdog (`core/ai/stream-watchdog.ts`) counts **anything at all** that arrives: every
byte of the response, which it hears from undici's diagnostics channels (`undici:request:headers`
and `undici:request:bodyChunkReceived`, as [latency](latency.md) times connections), and every
stream part, for a model that isn't fetched. Every provider's request goes through Node's fetch and
so through undici, so the bytes see every keep-alive: Anthropic's pings, even the ones before
`message_start` that the provider holds back, OpenAI's events, OpenRouter's comments. The call's
request is matched to its watchdog the same way latency's are: the call runs inside an
`AsyncLocalStorage` context, and undici announces each request inside it. Only a connection that
sends nothing at all, not even a comment, goes quiet. (The SDK can also pass on each event as a
"raw chunk", which sees pings but not comments; the bytes see both, and cost nothing per word.)

The wait starts once the request is sent. A big one (a PDF goes with every turn) can take minutes to
upload on a slow connection, and nothing can come back until it has. undici reports the socket each
request is sent on (`undici:client:sendHeaders`), and while that socket still has bytes waiting to
go (`writableLength`), the watchdog looks again every second instead of giving up. (Node hands
the last few MB to the system before they've gone, so the system's send buffer still drains after
that; the limits are long enough to cover it.)

How long it waits depends on what's known about the provider (`silenceFor`):

- **Until the model begins writing**, 290 s for every provider. "Begins writing" means the first
  text, reasoning or tool-input part (`began()`); headers, `message_start` and pings don't count.
  A provider can send its 200 and `message_start` before the request has even been queued or its
  prompt read, then nothing but pings, or nothing at all, until the model starts. No provider
  documents how long that can take, so nothing gets a shorter wait than undici's 300 s gave it. A
  connection that never answers ends 10 s sooner, with a message that says what happened.
- **Once it has begun**, 120 s for a provider whose keep-alives are documented and seen arriving
  (`keepsAlive`: Anthropic's pings), 290 s for the rest. OpenAI's keepalive is only in a forum post,
  and OpenRouter's docs say its comments come "occasionally", not when.

Every byte resets the timer in both phases (`heard()`); only the model's own parts switch it from
the first limit to the second.

When the limit passes, it aborts the call and throws a `SilenceError`, a `dropped` kind of error. A
call that had said nothing is tried again only if two quiet tries would still end sooner than
undici's 300 s did (after a 120 s limit, not a 290 s one), on a new connection (undici closes one
aborted mid-answer), and only once, with whatever is left of 299 s since the first try began (if
that's at least a minute; a 503 or rate-limit wait after it comes out of the same 299 s). A reply
that had said something keeps it, and says "The provider stopped sending for 2 minutes, so the
connection was probably lost". The reasoning is in DECISIONS.md (Errors and retries).

The watchdog runs around one model call, so a tool running between calls, or a card waiting for
your answer, is never silence. A harness (Claude Code, Codex) has none: its model call is the whole
run, tools and all, and it has no connection of ours to watch. Nor does a local app: Ollama and LM
Studio send nothing while they load a model or read a long prompt.

The same work found that a connection closing mid-stream didn't read as a dropped connection. The
AI SDK wraps whatever breaks a 200's body in an `APICallError` ("Failed to process successful
response") with the status the answer began with, and the 200 sent it down the "what did the
provider say" path. `classifyError` now reads it as `dropped` when something in its chain of
causes says the connection closed (Node's `terminated`, undici's socket error or body timeout). It
goes by the causes, not the wrapper's wording, which an SDK update could change, and that wrapper
also covers failures that aren't drops, like a 200 with an empty body.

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

## Continuing a cut-off reply

A cut-off reply gets a Continue button. The model has no memory of writing it, so continuing is
just another request: the conversation so far, ending with the half-finished reply, then one more
user message, `continue.md`, asking it to carry on from exactly where it stopped. That message is
never saved or shown. It goes to the model that wrote the reply, which may not be the chat's (a
rerun on another model), and the conversation is built for that model: its images, PDFs and
window. The new text streams onto the end of the same reply, joining its last text part, so a
sentence or code block that was cut in half reads as one piece. Its tokens are added to the
reply's usage, and if it gets cut off again, Continue appears again.

A Continue that you stop, or that fails, never makes the reply worse. The reply keeps the text it
had plus whatever arrived, and stays cut off, so you can press Continue again; an error shows as a
toast instead of in the reply. The alternative, marking the reply as failed, would leave the model
out of it from then on (a failed reply's text isn't sent, only its finished tool calls, 9.2) and
make Retry start its text over.

Some providers offer another way, called **prefill**: end the request with the half-finished
assistant message itself, and the model carries on writing it, with no extra user message.
Anthropic supports it on some models, but not with extended thinking; OpenAI's APIs don't. Asking
in words works everywhere, at the cost of trusting the model to pick up the thread cleanly.

## When the Mac sleeps (12.26)

A streamed reply is one long HTTP response, and sleep cuts it: the Wi-Fi goes, the connection
drops, and the provider doesn't keep the rest for you. Left alone, the reply would fail with a
network error halfway. So pockagent listens for macOS saying it's about to sleep (Electron's
`powerMonitor` `suspend`) and stops each streaming reply first, the way Stop does: it keeps what it
wrote and its finished tool calls, and saves it as stopped by sleep (`finishReason: 'slept'`). A
reply waiting for your yes on a tool's card is left waiting, since nothing is on the wire.

When the Mac wakes (`resume`) and is back online (`net.isOnline()`, then a moment more), each one
carries on by itself (`ChatService.wake`): from its finished tool calls, as Retry does (9.2), so none
runs twice; from its text, as Continue does, with `carry-on.md`, which says the connection broke
rather than that the output limit was hit; or, if it had written nothing, from the start. Going on is
a new request that reads the whole chat again, so it's billed again; the prompt cache usually makes
the repeated start cheap. A message queued behind it waits for the carried-on reply.
