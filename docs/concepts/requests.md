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
start it arrived, the usage, and any error. Each says what it was for (a reply, a Continue, a title
or a summary) and which chat and reply it belongs to. Images and files are left out, named by their
size. Turning it off, or quitting, forgets them.

## Inspecting them

⌘K → Open inspector, or the Inspect button on a reply, shows them (`InspectorView.tsx`, laid out by
`shared/requests.ts`). Four things are worth looking at:

- **Sent.** The messages are the whole chat, every time, which is why a long chat costs more per
  reply.
- **Diff.** What changed since the last request in the same chat (`shared/prompt-diff.ts`). Most
  of it is the same: usually one new reply and one new message at the end. A divider marks how far
  the start matches, which is as far as a [prompt cache](prompt-caching.md) can read. An edited
  message stops the match there; compaction swaps the system prompt and the old turns for a
  summary, so nothing matches. It lines the two requests up by their longest run of shared
  messages, so it shows that as just those messages removed and added, and the rest the same.
- **Wire.** The same request in the provider's own words. Compare it with Sent to see what the AI
  SDK does for you: renaming fields, moving the system prompt, adding `max_tokens`. For Claude
  Code it's what we hand the CLI instead: a system prompt and one message, with the earlier turns
  wrapped inside it in a `<history>` block (see [harnesses](harnesses.md)). Sent still shows them
  as separate messages, because the wrapping happens inside the model, below the recorder.
- **Stream.** The reply as parts with their times. The wait before the first words is the model
  reading the request: **time to first token**, which grows with the request's size. After that,
  parts arrive at the model's writing speed, shown as tokens a second.

The inspector stays on the request you chose while others arrive, so the title written after a
reply doesn't take its place. Its list only has each request's label, timings and usage
(`inspector.list`); the one you're looking at is fetched in full (`inspector.get`), and again
while it's still streaming. Everything else would be the whole chat, fifty times, four times a
second.

⌘K → Copy last request copies the latest reply's request as JSON.

It's done with **middleware**: a wrapper around a model that sees each call on its way in and
each part of the reply on its way out. `RequestRecorder.wrap` (`core/ai/recorder.ts`) wraps the
model `ProviderRegistry.languageModel` hands out, with the AI SDK's `wrapLanguageModel`. The code
making the call doesn't know it's there. While recording is off, the model isn't wrapped at all.

[Prompt caching](prompt-caching.md) is middleware too. It adds Anthropic's cache breakpoints, and
wraps the recorded model rather than sitting inside it, so the recorder sees the breakpoints in
Sent and Wire. Middleware between the recorder and the provider would hide what it changed.

The same idea is how harnesses and observability tools work: logging, caching replies, adding
guardrails or swapping a model all wrap the model rather than change the code that calls it.
