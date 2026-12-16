# Requests

Everything else on these pages comes down to one thing: a **request**. pockagent builds it, sends
it, and reads the reply as it streams back. A request has no memory of the last one. It carries
everything the model gets to see this time.

## What's in one

Three layers, from ours to the provider's:

1. **What we ask for.** `ChatRunner` hands `runAgent` a system prompt, the chat as messages, the
   tools and a few settings. That's the context [buildContext](context.md) makes.
2. **What the AI SDK hands the provider.** `streamText` turns that into one shape every provider
   understands: a `prompt` (a list of messages, the system prompt first, every message split into
   parts), the `tools` as JSON Schema, and settings such as `maxOutputTokens`, `temperature`,
   `reasoning` and `providerOptions`. This is `LanguageModelV4CallOptions` in `@ai-sdk/provider`.
3. **What goes over the wire.** The provider package turns that into its own JSON: Anthropic's
   `messages` and `system` with `max_tokens`, OpenAI's `input` and `instructions`. This is where
   provider details show up, like where the cache breakpoints fall.

What comes back is a stream of parts (see [streaming](streaming.md)), ending with `finish`, which
carries the usage the provider counted (see [tokens and cost](tokens-and-cost.md)).

## Recording them

With Record requests on (Settings → Developer; on by default in dev builds), pockagent keeps the
last 50 requests in memory: layers 2 and 3, every stream part with how many milliseconds after the
start it arrived, the usage, and any error. Each says what it was for (a reply, a Continue, a title,
a summary, a replay or a transcription) and which chat and reply it belongs to. Images and files are
left out, named by their size. Turning it off, or quitting, forgets them.

A chat model is recorded with AI SDK middleware (`wrapLanguageModel`). A
[transcription](transcription.md) model is a different kind of model with its own call, and the AI
SDK has no middleware for those, so `RequestRecorder.wrapTranscription` wraps its one method,
`doGenerate`, by hand: it records the audio it was sent (by its size), the transcript, the language
it heard and each segment's timing, and the seconds it's priced by.

## Inspecting them

⌘K → Open inspector, or a reply's ⋯ → Inspect the request, shows them (`InspectorView.tsx`, laid out by
`shared/requests.ts`). A transcription has its own three tabs: Sent (the audio file, its type and
size), Transcript (the text, the language and the segments with their times) and Wire, with its
time, the audio's length and its cost above them. A request's settings are in words, with the AI SDK's own
key on hover: `toolChoice: { type: 'auto' }` is "Tools: The model decides", the model choosing
whether to call one (12.24). A chat request has five tabs:

- **Sent.** The messages are the whole chat, every time, which is why a long chat costs more per
  reply.
- **Diff.** What changed since the last request in the same chat, or for a replay, since the
  request it replays (`shared/prompt-diff.ts`). Most
  of it is the same: usually one new reply and one new message at the end. A divider marks how far
  the start matches, which is as far as a [prompt cache](prompt-caching.md) can read. An edited
  message stops the match there; compaction swaps the system prompt and the old turns for a
  summary, so nothing matches. It lines the two requests up by their longest run of shared
  messages, so it shows that as just those messages removed and added, and the rest the same.
- **Wire.** The same request in the provider's own words. Compare it with Sent to see what the AI
  SDK does for you: renaming fields, moving the system prompt, adding `max_tokens`. For Claude
  Code it's what we hand the CLI instead: a system prompt and one message, with the chat inside it
  as a transcript of `<user>` and `<assistant>` turns (see [harnesses](harnesses.md)). Sent still
  shows them as separate messages, because the wrapping happens inside the model, below the
  recorder.
- **Stream.** The reply as parts with their times. The wait before the first words is the model
  reading the request: **time to first token**, which grows with the request's size. After that,
  parts arrive at the model's writing speed, shown as tokens a second.
- **Compare.** Only on a replay: its reply beside the original's (see
  [replaying one](#replaying-one)).

The inspector stays on the request you chose while others arrive, so the title written after a
reply doesn't take its place. Its list only has each request's label, timings and usage
(`inspector.list`); the one you're looking at is fetched in full (`inspector.get`), and again
while it's still streaming. Everything else would be the whole chat, fifty times, four times a
second.

⌘K → Copy last request copies the latest reply's request as JSON.

## Replaying one

**Replay…** on a reply's request sends it again, changed: another model, another reasoning level,
or another system prompt. It's the quickest way to see what each one does to the same chat. The
replay is recorded like any request, labelled Replay, and opens once it starts on its **Compare**
tab: its reply beside the original's, with each one's thinking, time to first words, tokens and
cost (`replyOf` in `shared/requests.ts` puts a reply back together from its stream parts). Stop
ends a replay that's still running. The chat doesn't change unless you press **Keep as reply**,
which saves the replay's reply beside the original as another version of it (`keepReplay` in
`core/chats/chat-service.ts`): a branch, so you can flip between the two in the chat.

The record can't simply be sent again. It leaves attachments out, named by their size, so it isn't
the whole request any more. So `ChatService.replay` rebuilds it the way the reply's was built: the
messages before the reply, through `buildContext`, attachments and all. A summary saved after the
request is left out, though Compact may have put it above the reply. The system prompt is the
one you leave in the form, which starts as the one the reply sent. A continued reply's request
can't be rebuilt, because it was sent the reply's first part, which has since grown, so it has no
Replay.

**Reasoning** is the AI SDK's `reasoning` call option: one level, from off to max, that each
provider turns into its own setting. For Anthropic's newer models that's adaptive thinking with an
effort level. Older ones get a thinking budget in tokens, and OpenAI's get `reasoning.effort`.
The Wire tab shows what it became. Some models can't stop thinking: there, Off becomes their
lowest setting, and the SDK says so in a warning in the Stream tab's first part. A replay's Diff tab compares
it with the request it replays: a different model, the reasoning level under settings, and a
changed system prompt, which also means nothing could be read from the
[prompt cache](prompt-caching.md). On the same model with the same system prompt, a replay reads
back what the reply wrote, so Prompt cache shows a read.

It's done with **middleware**: a wrapper around a model that sees each call on its way in and
each part of the reply on its way out. `RequestRecorder.wrap` (`core/ai/recorder.ts`) wraps the
model `ProviderRegistry.languageModel` hands out, with the AI SDK's `wrapLanguageModel`. The code
making the call doesn't know it's there. While recording is off, the model isn't wrapped at all.

The usage meter is middleware too, inside the recorder: it logs every call's tokens and cost for
the usage dashboard, always, whether recording is on or not (see
[tokens and cost](tokens-and-cost.md#the-usage-log)).

[Prompt caching](prompt-caching.md) is middleware too. It adds Anthropic's cache breakpoints, and
wraps the recorded model rather than sitting inside it, so the recorder sees the breakpoints in
Sent and Wire. Middleware between the recorder and the provider would hide what it changed.

The same idea is how harnesses and observability tools work: logging, caching replies, adding
guardrails or swapping a model all wrap the model rather than change the code that calls it.
