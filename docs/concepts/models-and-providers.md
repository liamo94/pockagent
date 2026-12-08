# Models and providers

A **model** is the thing that writes replies: Claude Sonnet, GPT-5.1, Haiku. You never run it
yourself. You send it text over HTTP and it sends text back.

A **provider** is who you send it to, and how you prove you may. pockagent has two kinds:

- **API key providers** (Anthropic, OpenAI). You paste a key, we send it with every request, and
  the provider bills you per token. See `core/ai/models/providers/anthropic.ts`.
- **CLI providers** (Claude Code). You've already signed in to a command-line app with your
  subscription. We run that app and it talks to the model, so we never see your login and usage
  counts against your plan. See `core/ai/models/providers/claude-code.ts`.

API keys are encrypted with the macOS Keychain (`main/keys.ts`), behind the `SecretStore`
interface so `core/` never touches Electron. Reading a key is async because the Keychain can be
slow to answer, and the app shouldn't freeze while it does. That's why
`ProviderRegistry.languageModel` returns a promise: it has to read the key before it can build the
model.

Each provider has its own API shape. The [Vercel AI SDK](https://ai-sdk.dev) hides that: every
provider becomes a `LanguageModel`, and `streamText` works the same way on all of them. Our Claude
Code wrapper implements the same `LanguageModel` interface by hand (`core/ai/harness/claude-code/model.ts`),
which is a good way to see what the interface asks for.

The smallest example is the mock model in dev builds (`core/ai/models/mock-model.ts`). It never
calls anyone. `doStream` returns a stream of parts, in the order a real provider sends them:
`stream-start`, then `reasoning-start`/`-delta`/`-end` if it thinks, `text-start`/`-delta`/`-end`
for the reply, and `finish` with token usage and why it stopped (`stop`, or `length` when it ran out
of room). A failed request throws an `APICallError` before the stream starts. A connection that drops
mid-reply sends an `error` part after some text has already arrived. Those are the two ways real
replies fail, and code that handles errors needs to deal with both.

## Model lists, prices and capabilities

Providers' `/models` endpoints tell you which models exist, and not much else. OpenAI's list also
mixes in audio, image and embedding models, so `providers/openai.ts` filters them out.

Prices, one-line descriptions, capabilities (can it reason, read images, call tools) and context
limits (see [tokens and cost](tokens-and-cost.md#the-context-window)) come from
[models.dev](https://models.dev), a community catalogue. `core/ai/models/catalogue.ts` downloads it
once a day. Treat it as a guide: it can lag behind a launch. The app checks a request against
them before sending it, so an image doesn't go to a model that can't see (see
[context](context.md#what-a-model-cant-take)). A capability models.dev doesn't list is unknown, not
missing.

Claude Code's models take only their limits from it: their descriptions come from Claude Code, and
a plan has no price per token. Claude Code names some models by an alias, like `opus`, and says
which model each one stands for today (`resolvesTo`), so that's the one we look up. It isn't
always the newest: `fable` stood for Fable 5.1 after Fable 5.2 came out. Claude Code reports the
same windows itself (`getContextUsage` in the Agent SDK, without sending anything), 1M tokens for
the 5.x models and 200K for Haiku 4.5.

## Picking a model

Bigger models are smarter, slower and cost more. Most chats don't need the biggest one. pockagent
defaults to a Sonnet-class model (`shared/default-model.ts`) and uses the smallest model from the
same provider to write chat titles (`pickSmallModel`), because naming a chat is easy. Summaries use
it too, reading a chat too long for it in chunks (see [context](context.md#summarising)).
