# Prompt caching

Every request resends the whole chat (see [context](context.md)). By the twentieth reply, nineteen
turns of each request are the same as last time. The model still has to read them, and you pay
for every token it reads.

**Prompt caching** lets the provider skip most of that. When a model reads a prompt, it works out
an internal state for each token, and it can keep that state for a few minutes. If the next
request starts with exactly the same tokens, the provider loads the saved state and only reads the
new part at full price. The answer is the same. It costs less, and the first words arrive sooner
(see "time to first token" in [requests](requests.md#inspecting-them)).

## A prefix, nothing else

Only the start of a request can be cached, up to the first token that differs. Change one
character in the system prompt and everything after it has to be read again. That's why the
order matters: Anthropic reads tools first, then the system prompt, then the messages. The parts
that change least go first.

In pockagent, these change the start of a chat's request and so start the cache over:

- Editing your custom instructions, or the chat's own system prompt (a persona sets it too).
- Adding or editing a fact in your [memory](memory.md), which changes every chat's system prompt
  at once, or a pin, which changes its chat's (see [context](context.md#pinned-context)).
- [Compaction](compaction.md), which puts a new summary in the system prompt.
- Editing an earlier message. Everything before it still matches; everything after doesn't.
- Switching a PDF already in the chat to its text, or back (see [context](context.md#pdfs)). Like
  an edit, the cache still matches up to that message. So can a new PDF, when an older one has to
  go as text to make room.
- Switching model. Each model has its own cache, so a rerun on another model, or the second
  model side by side, starts its own.
- Changing the thinking level. Anthropic keeps the system prompt's cache but not the messages'.

Regenerate is the cheap case. It sends the same chat as the reply it replaces, so the whole thing
can be read from the cache.

## Breakpoints

OpenAI caches the longest start it has seen before, without being asked. Anthropic only caches up to a
**breakpoint**: a `cache_control` marker on a block of the request, saying "save the state up to
here". A request can have up to four. The next request reads from the cache when it has the same
tokens up to a breakpoint an earlier request wrote. Anthropic looks back up to 20 blocks from each
of this request's breakpoints for one, so a breakpoint at the end of the chat finds the one the
last reply left a turn earlier.

pockagent marks two (`core/ai/prompt-caching.ts`):

1. **The end of the system prompt.** The part that changes least. It still matches after you edit
   an earlier message, when the end of the chat doesn't.
2. **The end of the latest message.** Next turn, everything up to here is the start of the request,
   so it's what the next request reads back. In the [agent loop](agent-loop.md) each step gets its
   own, so after a round of tools the breakpoint moves to the tool results.

Each is `{ type: 'ephemeral', ttl: '5m' }`. The AI SDK's way to say it is `providerOptions`: we
add `anthropic: { cacheControl }` to the system message and the last message, and
`@ai-sdk/anthropic` turns it into `cache_control` on the last block of each. The system prompt can
carry it because the AI SDK turns `instructions` into a system message. (`instructions` can also be
a system message you write yourself, with its own `providerOptions`.)

It's [middleware](requests.md#inspecting-them), like the request recorder, and it wraps the
recorded model rather than sitting inside it. Middleware between the recorder and the provider
would add the markers after the recorder had seen the call, and the inspector wouldn't show them.

Only Anthropic gets breakpoints. A provider definition says it needs them with `cacheBreakpoints`
(`core/ai/models/definition.ts`), and `ProviderRegistry.languageModel` adds them. OpenAI caches
without them, and Claude Code manages its own cache inside the CLI. Titles and summaries get none
either: nothing sends their prompt again, so writing it to the cache would only make them dearer.

## What it costs

Anthropic prices the cache against the model's normal input price:

| Tokens                          | Price           |
| ------------------------------- | --------------- |
| Read from the cache             | 0.1×, see below |
| Written to the cache, 5 minutes | 1.25×           |
| Written to the cache, 1 hour    | 2×              |
| Neither                         | 1×              |

Reads are cheaper still on the newest models: 0.05× on Opus 5.5 and Sonnet 5.5, 0.025× on Fable
5.1. Writing costs a quarter more, so a breakpoint is a bet that another request will read it back
in time. With the 5-minute cache, one read pays for the write. In a chat you answer within five
minutes that's every turn but the last.

We use the 5-minute cache. Its write price is the one models.dev lists (`ModelPrice.cacheWrite`),
which `costOf` uses for every write. A 1-hour write would cost more than we'd show.

## How long it lasts

Five minutes from the start of the last request that wrote or read it. Every read resets the
clock for free, so a chat you keep answering stays cached however long it runs. Stop for six
minutes, and the next reply writes it all again.

## Too short to cache

Anthropic caches nothing shorter than a minimum, which depends on the model:

| Model                                              | Minimum |
| -------------------------------------------------- | ------- |
| Fable 5.1, Opus 5.5, Opus 5, Sonnet 5.5, Haiku 5.5 | 512     |
| Opus 4.8, Sonnet 5, Sonnet 4.6                     | 1,024   |
| Opus 4.7                                           | 2,048   |
| Opus 4.6, Haiku 4.5                                | 4,096   |

A breakpoint before that many tokens is ignored, with no error: the usage just says nothing was
read or written. So a short chat shows no caching at all. The system prompt's breakpoint only
counts when the system prompt reaches the minimum on its own: the no-tools note is about 80
tokens, so it takes your custom instructions, memory, pins or a summary. Until then, the chat's breakpoint does
the work.

## Seeing it

Every reply's usage says what came from the cache. Anthropic counts it in three numbers:
`input_tokens` (read at full price), `cache_read_input_tokens` and `cache_creation_input_tokens`.
The AI SDK adds them up as the input, and we save the last two as `TokenUsage.cachedInputTokens`
and `cacheWriteTokens` (see [tokens and cost](tokens-and-cost.md#what-we-record)).

To watch it work, open the inspector (⌘K → Open inspector) and send a few messages in a chat that's
past the minimum. Paste in a long file if you need to.

- **The list** says "10K from cache" on each request that read from it.
- **Prompt cache**, above the tabs, says how many tokens in were read and written. The first reply
  writes the whole chat ("11,000 written"). The next reads that back and writes only the new turn
  ("11,000 read · 1,200 written"). "None" means nothing was cached: too short, a provider that
  didn't cache, or more than five minutes since the last request.
- **Diff** compares the request with the last one in the chat. A divider says how far the start
  matches and where the last request's breakpoint was: that's as far as this one can read from
  the cache. Each message that ends with a breakpoint says so.
- **Sent** shows the markers as `providerOptions` on the system and last messages.
- **Wire** shows them as `cache_control` in the body Anthropic got.
- **Used** is the cost, with the cache's prices. Compare it with a reply from before caching, or
  one from an OpenAI model: tokens in keep growing, and the cost grows much more slowly.

A reply's hover and the chat's total say how much was read from the cache too.

`prompt-caching.test.ts` shows where the breakpoints go, that the recorder sees them, and the
`cache_control` they become in Anthropic's body, without a network.
