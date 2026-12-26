# Models and providers

A **model** is the thing that writes replies: Claude Sonnet, GPT-5.1, Haiku. You never run it
yourself. You send it text over HTTP and it sends text back.

A **provider** is who you send it to, and how you prove you may. pockagent has three kinds:

- **API key providers** (Anthropic, OpenAI, Gemini, SpaceXSI, OpenRouter). You paste a key, we send it with
  every request, and the provider bills you per token. See `core/ai/models/providers/anthropic.ts`.
- **CLI providers** (Claude Code). You've already signed in to a command-line app with your
  subscription. We run that app and it talks to the model, so we never see your login and usage
  counts against your plan. See `core/ai/models/providers/claude-code.ts`. Apple Intelligence is
  one too, though free: the program is pockagent's own Swift helper (`providers/apple.ts`).
- **Local providers** (Ollama, LM Studio). An app on your Mac runs an open model itself and serves
  it over HTTP, like a provider's API but at `localhost`. No key and no bill. See
  `core/ai/models/providers/ollama.ts`.

API keys are encrypted with the macOS Keychain (`main/keys.ts`), behind the `SecretStore`
interface so `core/` never touches Electron. Reading a key is async because the Keychain can be
slow to answer, and the app shouldn't freeze while it does. That's why
`ProviderRegistry.languageModel` returns a promise: it has to read the key before it can build the
model.

## Several keys for one provider

A key belongs to an account, which pays for what it sends. A work and a personal key are usually
two accounts, each with its own bill, rate limits,
prompt cache and, on Gemini's free tier, its own models. So pockagent treats each extra key as a
provider of its own (8.16a, `shared/accounts.ts`): "Anthropic · Work", with an ID like
`anthropic~work`, made by `ProviderRegistry` from Anthropic's definition with its own ID, name and
key. Everything kept by provider (model lists, refused models, the models you chose, usage, the
prompt cache's warmth) is then kept per key without knowing keys exist. The first key keeps the
provider's own ID, so older chats stay on it. Code that means "any Anthropic key", like whether a
model caches the way Anthropic's do or which model to default to, asks `providerKind`, never the
ID. A model list comes back from the provider under its own ID (`anthropic`), so the registry
renames each model's provider to the key's before saving it.

Nothing moves between keys by itself: a key that hits its limit fails as it would alone, since
falling over to another key would bill an account you didn't choose. Removing a key that has chats
asks where they go when you have another key of the same provider (12.8, `core/chats/move-chats.ts`):
moved, each on the same model, or left on it, where sending says it was removed, with Switch
model. A moved chat's next message starts cold, since the prompt cache belongs to the old
account. Adding a key with the same name gets its ID back, and with it any chats left there.

A Claude Code login works the same way (8.16b). A subscription isn't a key you can paste: Claude
Code signs in to your Claude account in the browser (OAuth) and keeps the token in the keychain,
one login per config folder. So a second account is a second folder, `CLAUDE_CONFIG_DIR=~/.claude-work`,
which pockagent sets whenever it runs `claude` for "Claude Code · Work" (`ClaudeCodeConnection.folder`
in `harness/claude-code/cli.ts`). To add one, pockagent runs `claude auth login` with that folder
set: Claude Code prints the sign-in page, opens the browser, waits for the browser to hand it the
token, and exits saying "Login successful." (`signIn`). `claude auth status --json` says which
account a folder is signed in to, so the same account isn't added twice. pockagent still never
sees the token.

## The SDK hides each API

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

It pauses between words as a real reply does, about 30 ms each. Those pauses are made up, so they
can be scaled, along with the wait before a slow scenario starts: unit tests make them 0, and `POCKAGENT_MOCK_SPEED=0.05` makes the dev app's Mock 20 times
quicker, which `scripts/screenshots/seed.mjs` uses to fill a data folder.

## Model lists, prices and capabilities

Providers' `/models` endpoints tell you which models exist, and not much else. OpenAI's list also
mixes in audio, image and embedding models, so `providers/openai.ts` filters them out. A provider's
image model is named on its definition instead (`images`), since it isn't one you chat with: see
[image generation](image-generation.md). So is its embedding model (`embeddings`), and Ollama and
LM Studio list theirs apart from their chat models: see [retrieval](retrieval.md#search-by-meaning-embeddings).

Prices, one-line descriptions, capabilities (can it reason, read images, call tools) and context
limits (see [tokens and cost](tokens-and-cost.md#the-context-window)) come from
[models.dev](https://models.dev), a community catalogue. `core/ai/models/catalogue.ts` downloads it
once a day. Treat it as a guide: it can lag behind a launch. The app checks a request against
them before sending it, so an image doesn't go to a model that can't see (see
[context](context.md#what-a-model-cant-take)). A capability models.dev doesn't list is unknown, not
missing.

**The SDK keeps its own table of models.** Each AI SDK provider knows, per model ID, what the API
will take: Anthropic's says which Claude models can't turn thinking off, which take `between_tools`,
and which refuse a forced tool choice, and turns a portable setting into what each one accepts.
A model newer than the table gets the defaults, which may be wrong. Claude Opus 5.6 and Sonnet 5.6
came out on 21 December 2026, and pockagent showed them straight away (Anthropic's list and
models.dev had them), but the SDK we had sent Thinking Off as `thinking: disabled`, which both
refuse, since they always think. A release the same day added them to the table, and Off became
the lowest effort, as it already was for Opus 5.5. So a new model means a new SDK, not only a new
row in a list (14.2, `@ai-sdk/anthropic` 4.0.127).

Claude Code's models take only their limits from it: their descriptions come from Claude Code, and
a plan has no price per token. Claude Code names some models by an alias, like `opus`, and says
which model each one stands for today (`resolvesTo`), so that's the one we look up. It isn't
always the newest: `fable` stood for Fable 5.1 after Fable 5.2 came out. Claude Code reports the
same windows itself (`getContextUsage` in the Agent SDK, without sending anything), 1M tokens for
the 5.x models and 200K for Haiku 4.5.

## Routers

Most providers sell their own models. A **router** like OpenRouter sells everyone's: one key and
one bill reach Claude, GPT, Gemini, DeepSeek, Llama and hundreds more. It forwards each request to
a company that hosts the model (sometimes one of several, at different prices), and passes the
reply back in one shape, OpenAI's. That's handy for trying a model without opening an account
with its maker, and for open models nobody in particular sells.

Three things work differently (`core/ai/models/providers/openrouter.ts`):

- **Its own list is the catalogue.** OpenRouter's `/models` already has each model's price, window,
  inputs and whether it reasons, so models.dev isn't needed. Prices come as dollars a token, as
  strings, and are turned into dollars a million tokens like the rest.
- **Too many models for a picker.** The pickers list a short list (each big maker's newest
  flagship and cheap model) until you choose your own in Settings. The rest are still known, so a
  chat on one you've since hidden keeps its limits and price. But only what's listed is picked for
  a side job, like a title: otherwise "the cheapest small model" is any of hundreds, from a maker
  you never chose, who then reads your chat (7.8 found titles going to one).
- **It says what each call cost.** Its usage accounting returns the real cost, since the host it
  picked may not charge the listed price. That's saved as `TokenUsage.billed`, which wins over
  working it out from the price (see [tokens and cost](tokens-and-cost.md#what-we-record)).

Gemini (`providers/gemini.ts`) is an ordinary provider, but its list has no dates, so the version
in each name sorts it, and its free tier lets Google use what you send to improve its products,
which the key form says, along with Google's rule that the UK, EEA and Switzerland use a billed
key. What each provider's terms allow is in [PROVIDER-TERMS.md](../PROVIDER-TERMS.md).

A provider's list isn't always what your key can use. Gemini still lists its 2.5 models after
retiring them for new keys, and a free-tier key can't use every model listed. The only way to
find out is to call one, so pockagent hides a model once its provider says your key can't use
it, until the key changes (`keyCantUse` in `core/ai/errors.ts`).

## Models on your Mac

Open models (Llama, Qwen, Gemma, DeepSeek and others) publish their weights, so anyone can run
them. Apps like Ollama and LM Studio download a model, usually **quantized** (its numbers stored
in 4 bits rather than 16, so an 8B model fits in about 5 GB of memory, a little less accurate),
and serve it at an address on your Mac. Nothing leaves the machine and nothing is billed, but even
a good one is well behind the big hosted models, and slower on a laptop.

The part that surprises people is the **window**. A model's window isn't free: the memory it needs
grows with it (the KV cache, the model's notes on every token so far). So Ollama runs a model with
a small window unless a request asks for more (`num_ctx`), and quietly drops the start of a prompt
that doesn't fit: the model just forgets the beginning of the chat, with no error. pockagent asks
for the model's own window, up to 32K, and treats that as its limit, so compaction summarises
before anything is dropped.

LM Studio picks the window when it **loads** a model, reading it into memory with room for that
many tokens, and a request can't change it. Its OpenAI-style API loads a model on demand with its
default window (8K), so pockagent loads the model itself first, through LM Studio's own API, with
the window it wants (`providers/lm-studio-loads.ts`). A loaded model holds its memory until it's
unloaded, so pockagent unloads what it loaded: when it loads another, after an hour unused, and
when you quit. Ollama does the same by itself, unloading a model five minutes after its last
request.

The reply needs a limit too. A hosted model stops at the provider's maximum, but Ollama has none
unless asked (`num_predict`): a small model that starts repeating itself writes on, dropping the
start of the window to make room, and the reply never ends. Trying it for real (7.10), SmolLM2
360M wrote 36,000 characters of one reply before we stopped it. pockagent asks Ollama to stop at
the share of the window it keeps for the reply.

Local-only mode (Settings → Privacy) leans on this: with it on, pockagent runs only these models
and sends nothing over the internet, so a chat can hold what you can't give a provider.

Apple Intelligence runs a small model (about 3B parameters, a 4K window at launch) built into
macOS, with nothing to download: an 8K window on macOS 27, where it also sees images (AFM 3). An
image costs it about 150 tokens however big it is, since the model scales every image to the same
size first; providers that cut an image into tiles charge more for a bigger one. pockagent reaches
it through a Swift helper of its own (see [harnesses](harnesses.md#a-helper-for-apples-model)).

Because the server is an app you open and close, "can't connect" usually means it isn't running,
not that you're offline, so the error says so and offers Start (`providers/local.ts`).

## Picking a model

Bigger models are smarter, slower and cost more. Most chats don't need the biggest one. pockagent
defaults to a Sonnet-class model (`shared/default-model.ts`) and uses the cheapest small model from
the same provider to write chat titles, because naming a chat is easy. `pickSmallModel`
(`shared/model-picks.ts`, so the UI can ask too) finds the small ones by name (Haiku, Flash-Lite,
mini, nano or Flash, and xAI's fast and non-reasoning models, as whole words: `gemini` has `mini`
in it), then takes the one with the lowest price, input and output added up, and the newest on a tie.
Any small model names a chat well, so price is all that tells them apart: on OpenAI that's
gpt-5-nano at $0.05 a million tokens in, not gpt-5.4-mini at $0.75. With no prices (Claude Code's
plan), it takes the first by name. Summaries, recaps and image descriptions use it too, reading a
chat too long for it in chunks (see [context](context.md#summarising)), and all of them ask it to
think as little as it can (see [reasoning](reasoning.md#side-jobs-think-as-little-as-they-can)). A
model on your Mac is the exception: a second one would have to load into memory beside it, so the
chat's own model names it. And it only picks from the models the pickers list, so a router's
hundreds aren't candidates.
