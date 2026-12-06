# Tokens and cost

Models don't read characters or words. They read **tokens**: chunks of text, roughly four
characters of English each. "pockagent" might be three tokens. Images become tokens too, a few
hundred to a few thousand depending on size. Providers shrink big images before the model sees
them (Anthropic to about 1568 pixels on the longest side), so the composer does that first
(`renderer/src/lib/attachments.ts`, `shrinkImage`): same answer, smaller upload.

Everything is counted in tokens:

- **Input tokens** are everything you send: the system prompt, the whole conversation so far, any
  attachments, and tool definitions. See [Context](context.md) for why that's the whole conversation.
- **Output tokens** are what the model writes, including its thinking when reasoning is on.

Providers price these per million tokens, and output costs several times more than input. That's
why the model picker labels models by output price (`shared/pricing.ts`).

## The context window

A model can only handle so many tokens in one request: its **context window**. The window holds
everything: the system prompt, the whole chat, attachments, and the reply being written. A long
chat with big attachments can outgrow it, and the provider will refuse the request ("prompt is too
long"). Before that happens, pockagent replaces the older messages with a summary: see
[compaction](compaction.md).

Each model's limits come from models.dev and are stored as `ModelInfo.limits`:

- `context`: the whole window, e.g. 200K tokens for Claude Haiku 4.5, 1M for newer Claude models.
- `output`: the longest reply it can write, e.g. 64K. A reply that hits it is cut off.
- `input`: for some models, a separate cap on what you send. OpenAI's GPT-5.2 has a 400K window
  but reads at most 272K, keeping 128K for the reply. When there's no `input`, the reply still has
  to fit in the window alongside what you sent.

Roughly speaking, a token is about four characters of English, so 200K tokens is a long novel.

## Estimating

To warn before a chat outgrows the window, we need its size before sending it. There are three
ways to count:

- **Ask the provider afterwards.** Every reply's `usage` says exactly how many input tokens the
  request took. It's exact, but only for a request that's already been sent.
- **Ask the provider first.** Anthropic has a free token-counting endpoint, and OpenAI publishes
  its tokenizer. Exact, but it's a network call, or a large table of tokens to ship in the app,
  for each provider.
- **Estimate.** About four characters a token for English, plus a fixed amount per image. Free,
  instant and the same for every provider, but rough: code and other languages use more tokens
  per character.

`estimateTokens` (`core/ai/context/estimate-tokens.ts`) estimates. It takes the context
`buildContext` makes, so it counts exactly what would be sent: the system prompt, each message plus
a few tokens of wrapping, tool calls and results as the JSON the model sees, and text files as
their contents. Every image counts as a full-size one (`IMAGE_TOKENS`, about 1,600), because a
warning that comes a little early is better than one that comes too late. Close enough to say "this
chat is about 80% full", which is all it's for.

`estimateBreakdown` makes the same estimate split by kind: the system prompt, your messages,
replies, tool calls and their results, and attachments (images, and text files inlined as
`<file name="…">` blocks). `estimateTokens` is its sum. ⌘K → Chat info… shows it for the open
chat, as `ChatService.info` works it out. It's a breakdown of the next request, not of what the
chat has cost, but every request sends all of it again, so the biggest part of it is what makes
each reply expensive. Often that's one pasted file or screenshot.

## How full a chat is

The estimate is compared with the room the model has for what you send (`roomToSend` in
`core/ai/context/context-window.ts`). That's not the whole window, because the reply has to fit in
it too. When models.dev gives an `input` limit we use that. Otherwise we keep the longest reply's
worth free: the AI SDK asks Anthropic for that much (`max_tokens`) by default, and Anthropic refuses
a request whose input plus `max_tokens` won't fit. So a 200K model with 64K replies has room for
136K of chat.

From 80% of that room, a bar above the composer says how full the chat is and offers Compact and a
new chat. From 90%, the next request compacts the chat first. `ChatService.contextSize` does the
measuring. Main measures the open chat when you open it and whenever it's saved, and sends the
UI a `context-size` event.

## Caching

A long chat resends the same beginning on every turn. Providers can cache that shared beginning
and charge much less to read it again. OpenAI does this automatically. Anthropic needs the request
to mark where the cached part ends, which pockagent does at the end of the system prompt and of
the latest message. Cached tokens show up in `TokenUsage.cachedInputTokens`, and tokens written to
the cache in `cacheWriteTokens`. See [prompt caching](prompt-caching.md).

## What we record

Every reply saves its `usage` (`shared/types.ts`, `TokenUsage`), added up over every step of the
[agent loop](agent-loop.md) by `core/ai/usage.ts`. Each reply shows its cost, and the header the
chat's total (`shared/usage-display.ts` words them). Claude Code replies record usage too, though
your plan covers the cost.

- **Input tokens include the cache.** `cachedInputTokens` were read from the prompt cache and
  `cacheWriteTokens` were written to it, and both are part of `inputTokens`. They're priced
  differently: on Anthropic a cache read costs a tenth of normal input and a write about 1.25×.
- **The price is saved with the usage.** Each reply keeps the model's price per million tokens
  (`TokenUsage.price`, from models.dev) at the time, so its cost stays what you were charged when
  prices change later. `costOf` (`shared/pricing.ts`) works out the cost from the two. A reply on
  your plan has no price, so no cost. Summaries save theirs the same way.
- **A plan's replies say what they'd have cost.** Claude Code reports a run's cost at API prices
  (`total_cost_usd`). The harness passes it through the AI SDK's `providerMetadata`, the place
  for anything a provider wants to add to a call, and it's saved as `TokenUsage.apiCost`. It's
  only shown as a note, since your plan, not your API account, pays for it.
- **A chat's input adds up fast.** Every reply is sent the whole chat again, so a chat's tokens in
  are roughly the chat's length times the number of replies. That's why a long chat gets
  expensive, and what prompt caching makes cheaper.
- **So `inputTokens` isn't the chat's size.** A reply's `inputTokens` adds up every model call it
  made: each step of the agent loop, and both goes of a reply you continued. The last call's
  count, which is how long the chat was, is saved separately as `contextTokens`. An estimate has
  none.
- **A continued reply is priced once.** Its usage is one total, so a Continue saves today's price
  for all of it. A Continue that adds nothing keeps the price it had.
- **A chat's total is what's on screen.** It adds up the replies and summaries in the chat, so a
  reply you regenerated or edited away leaves it, though you paid for it. The usage dashboard
  (roadmap 3.10) will keep every call.
- **A reply that breaks off is estimated.** Providers count a reply's tokens when it finishes, in
  its last stream event. A reply you stopped, or whose connection dropped, never gets there, but
  the provider still charged for what it read and wrote. So `estimateUsage` guesses from what was
  sent and the text that arrived, and marks the usage `estimated`. It runs low when the model
  thought in a way the provider hides. Only the model call that broke off is estimated: earlier
  steps of the same run keep the provider's counts. A reply that fails before any words gets no
  usage: a refused request isn't charged.
