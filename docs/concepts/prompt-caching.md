# Prompt caching

Every request resends the whole chat (see [context](context.md)). By the twentieth reply, nineteen
turns of each request are the same as last time. The model still has to read them, and you pay
for every token it reads.

**Prompt caching** lets the provider skip most of that. When a model reads a prompt, it works out
an internal state for each token (its keys and values, the
[KV cache](how-a-model-works.md#attention-and-the-kv-cache)), and it can keep that state for a few
minutes. If the next
request starts with exactly the same tokens, the provider loads the saved state and only reads the
new part at full price. The answer is the same. It costs less, and the first words arrive sooner
(see "time to first token" in [requests](requests.md#inspecting-them)).

## A prefix, nothing else

Only the start of a request can be cached, up to the first token that differs. Change one
character in the system prompt and everything after it has to be read again. That's not a rule a
provider chose: each token's state is worked out from every token before it, so after a change
the saved state for the rest is simply wrong, even where the text is the same. That's why the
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
- A [reply shape](structured-output.md) on Claude Code, which can't hold a model to a schema, so
  the schema goes at the end of the system prompt for that message. The message after it goes
  back to the old system prompt, which Claude Code's hour-long cache still has.
- A new file near the top of a chat's linked folder. The folder's files go in the system prompt
  (see [context](context.md)), listed again at most once a minute.
- Changing the thinking level, says Anthropic: it keeps the system prompt's cache but not the
  messages'. In group E, though, Haiku 5.5 changed from Low to High effort still read the whole
  chat, so it depends on the model.

Regenerate is the cheap case. It sends the same chat as the reply it replaces, so the whole thing
can be read from the cache.

## Breakpoints

OpenAI caches the longest start it has seen before, without being asked. Anthropic only caches up to a
**breakpoint**: a `cache_control` marker on a block of the request, saying "save the state up to
here". A request can have up to four. The next request reads from the cache when it has the same
tokens up to a breakpoint an earlier request wrote. Anthropic looks back up to 20 blocks from each
of this request's breakpoints for one, so a breakpoint at the end of the chat finds the one the
last reply left a turn earlier, as long as the chat comes back exactly as it went (see
[a reply goes back as it went](#a-reply-goes-back-as-it-went)).

pockagent marks two (`core/ai/prompt-caching.ts`):

1. **The end of the system prompt.** The part that changes least. It still matches after you edit
   an earlier message, when the end of the chat doesn't.
2. **The end of the latest message.** Next turn, everything up to here is the start of the request,
   so it's what the next request reads back. In the [agent loop](agent-loop.md) each step gets its
   own, so after a round of tools the breakpoint moves to the tool results: onto the last one,
   since a request can't have more than four (see [through a router](#through-a-router)).

Each is `{ type: 'ephemeral', ttl: '1h' }`, or `'5m'` (see [how long it lasts](#how-long-it-lasts)).
The AI SDK's way to say it is `providerOptions`: we add `anthropic: { cacheControl }` to the
system message and the last message, and
`@ai-sdk/anthropic` turns it into `cache_control` on the last block of each. The system prompt can
carry it because the AI SDK turns `instructions` into a system message. (`instructions` can also be
a system message you write yourself, with its own `providerOptions`.)

It's [middleware](requests.md#inspecting-them), like the request recorder, and it wraps the
recorded model rather than sitting inside it. Middleware between the recorder and the provider
would add the markers after the recorder had seen the call, and the inspector wouldn't show them.

Only Claude gets breakpoints: on an Anthropic key, and through OpenRouter (see
[through a router](#through-a-router)). A provider definition says it needs them with
`cacheBreakpoints` (`core/ai/models/definition.ts`): `true`, or for a provider with many makers'
models, a test of the model ID. `ProviderRegistry.languageModel` adds them. OpenAI caches without
them, and Claude Code manages its own cache inside the CLI (see [below](#claude-code)). Titles,
summaries and recaps get none either: nothing sends their prompt again, so writing it to the cache
would only make them dearer.

### Automatic caching, compared

Anthropic can also place the breakpoint itself: a top-level `cache_control` on the request (an
Anthropic provider option in the AI SDK) caches up to the last block and moves along as the chat
grows. It does what our last-message breakpoint does. Group E tried both on the same chats on
Haiku 5.5 (6.17), with a 2,000-word document in the first message or in the system prompt:

| Way                           | Growing chat, turns 2–4         | After editing the first message |
| ----------------------------- | ------------------------------- | ------------------------------- |
| Our two breakpoints           | 3,875–3,961 read, $0.0007 total | 3,855 read                      |
| System breakpoint + automatic | the same                        | 3,855 read                      |
| Automatic alone               | the same                        | 0 read                          |

On a growing chat all three match. Automatic alone loses the system prompt's cache when an
earlier message changes, so it needs the system breakpoint beside it, and then it's as good as
ours but no simpler. We kept ours: the inspector's Sent, Wire and Diff can show where its
breakpoints are, which they can't for one Anthropic places.

## Through a router

A router like OpenRouter takes your request and forwards it to whoever serves the model. Each
model then caches the way its maker's API does, as long as the router passes along what that
needs. OpenRouter's `@openrouter/ai-sdk-provider` reads the same `anthropic: { cacheControl }` on a
message that `@ai-sdk/anthropic` does, and sends it as `cache_control` on the message's last text
block. So its `anthropic/…` models get the same two breakpoints and the same TTL
(`isRouterClaude`, 7.9). One difference: a round of tool results is one message to the AI SDK,
but OpenRouter sends each result as a message of its own, and gave each the mark. After four
tool calls in one step that would be five breakpoints, one more than Anthropic allows, so the
mark goes on the last result itself (the checkpoint review after 7.9). Its other models don't need any: OpenAI, Gemini, DeepSeek and Grok cache
by themselves. (OpenRouter can also make Gemini an explicit cache from a mark, but it lasts 5
minutes without extending, charges for storage, and Gemini's own cache already reads at a quarter
of the price.)

There's a catch: **the cache lives on a host.** OpenRouter sends Claude to any of five (Anthropic,
Claude Platform on AWS, Bedrock, Vertex, Azure), and a turn that lands on a different host from
the last one finds nothing cached there. On its own, OpenRouter only sticks to a host once it has
seen a read from the cache. pockagent sends the chat's id as `session_id` on every OpenRouter reply
(`ProviderDefinition.sameHost`), which keeps the chat on one host from its first reply until it
has been quiet for an hour. It's a random UUID, so nothing about the chat goes with it. It isn't
`provider.order`, which would pin one host and turn sticky routing off.

**SpaceXSI does the same thing for its own servers** (12.9, as xAI). Grok caches a prompt by
itself, but each cache lives on one of SpaceXSI's servers, so a turn that lands on another finds nothing.
`prompt_cache_key` sends every request with the same key to the same server, and pockagent sends
the chat's id there (`ProviderDefinition.sameHost` again). Its usage gives the reads as
`input_tokens_details.cached_tokens`, at a quarter of the input price or less.

The cache follows the tokens, not the chat or the session: a new chat that starts with exactly
the same tokens reads what an earlier one wrote, while it lasts.

Tried on Haiku 5.5 through OpenRouter (7.9), with a list of about 1,900 tokens in the first
message:

| Turn |  Read | Written |    Billed | Host                   |
| ---- | ----: | ------: | --------: | ---------------------- |
| 1    |     0 |   1,881 |  $0.00038 | Claude Platform on AWS |
| 2    | 1,881 |      20 | $0.000026 | the same               |
| 3    | 1,901 |      19 | $0.000026 | the same               |

The first turn wrote for an hour at twice the input price ($0.20 a million, against $0.10), and
each turn after cost a fourteenth as much. With the 5-minute cache the first write cost 1.25×. A
control chat that sent no `session_id` also stayed on AWS for three turns, so on that day
OpenRouter kept Claude on one host anyway; the session makes sure of it.

OpenRouter's usage gives the reads and writes in OpenAI's shape
(`prompt_tokens_details.cached_tokens` and `cache_write_tokens`), but not how long a write lasts,
so the inspector says "1,881 written" rather than "written for an hour". The cost is right either
way: it's what OpenRouter says it billed (`TokenUsage.billed`), and its list has the 1-hour write
price (`input_cache_write_1h`) for the cold-chat note. Cache diagnostics are Anthropic's own beta,
so there's no "why it missed" through OpenRouter.

## What it costs

Anthropic prices the cache against the model's normal input price:

| Tokens                          | Price           |
| ------------------------------- | --------------- |
| Read from the cache             | 0.1×, see below |
| Written to the cache, 5 minutes | 1.25×           |
| Written to the cache, 1 hour    | 2×              |
| Neither                         | 1×              |

Reads are cheaper still on the newest models: 0.05× on Opus 5.5 and Sonnet 5.5, 0.025× on Fable
5.1. Writing costs more, so a breakpoint is a bet that another request will read it back in
time. With the 5-minute cache, one read pays for the write; with the hour's, two do. In a chat
you keep answering that's every turn but the last.

models.dev lists the 5-minute write price (`ModelPrice.cacheWrite`). A 1-hour write costs twice
the input price (`cacheWriteHour`, worked out when the catalogue doesn't say). Anthropic's usage
splits writes by how long they last (`cache_creation.ephemeral_1h_input_tokens`), which the AI SDK
passes on only in its raw usage, so we read it there (`TokenUsage.cacheWriteHourTokens`) and
`costOf` prices each part at its own rate. The inspector says "10,008 written for an hour".

## How long it lasts

Five minutes, or an hour, from the start of the last request that wrote or read it. Every read
resets the clock for free, so a chat you keep answering stays cached however long it runs. Stop
for longer than that, and the next reply writes it all again.

pockagent uses the hour (Settings → Chat → Prompt cache, `cacheTtl`; 5 minutes is the other
choice). Group E measured a 10K-token chat on Haiku 5.5 with a second reply after a pause (6.16):

| Way                                     | First reply | After the pause                | Chat     |
| --------------------------------------- | ----------- | ------------------------------ | -------- |
| 5 minutes, reply after 6 minutes        | $0.00128    | wrote all 10,064 again         | $0.00255 |
| 1 hour, reply after 6 minutes           | $0.00202    | read 10,008                    | $0.00214 |
| 5 minutes, keep-alive at 4½, reply at 9 | $0.00130    | $0.00010 keep-alive, then read | $0.00152 |

The hour's first write costs about 60% more, and one pause pays for it. The **keep-alive** is
cheaper still for a short pause: re-send the last request with `max_tokens: 0` just before the
five minutes run out, and Anthropic reads the cache (resetting its clock) without writing a reply.
It has to be sent without streaming, which `max_tokens: 0` refuses. But it costs a read every five
minutes for as long as you're away, so a pause of half an hour costs six of them, and the app
has to be running to send them. The hour needs nothing.

### Coming back to a chat

Opening a chat sends nothing, so it costs nothing. The first message after the cache has expired
is the expensive one: the whole chat goes again at full price, and for Anthropic it's written to
the cache again at more than that. So when a chat of 20,000 tokens or more has gone cold, a note
above the composer says so, with what the next message will cost and what it would while cached
(`shared/cache-warmth.ts`): "Welcome back. The cache has expired, so your next message writes about
35K tokens to it again: about $0.0069, where it'd be $0.00035 while cached."

The cache is cold once its time has passed since the last reply on the chat's model (each model
has its own, and so does each key: the cache belongs to the account behind a key, so moving a chat
to another key (8.16a) starts it cold, and pockagent can't tell whether two keys share an account). Claude's is the Prompt cache setting, on a key or through OpenRouter. OpenAI's we
take as 10 minutes, since it keeps a prompt for 5 to 10 minutes of quiet and doesn't say which.
OpenRouter's other models aren't followed. Compacting makes it cold at
once, since the summary goes in the system prompt and so changes the start. Claude Code is left
out: your plan pays, and it caches for an hour on its own. Chat info says "Warm for 42 more
minutes" or "Cold".

The note offers Compact and Move to a new chat, which make the next request smaller, and "where
you left off": the latest compaction summary when there is one, or a button that has the small
summary model write a recap (`recap.md`). The recap is shown, not saved or sent on, and it costs a
little too, since writing it reads the whole chat. While the chat is nearly too long for its model,
that warning shows instead: it offers Compact too, and two bars would crowd the composer. Once a
chat is too long to send as it is, the note stays away, since the next message compacts first.

## A reply goes back as it went

The cache only helps the next message if its request starts with exactly what the last one sent.
Inside a reply that's easy: the [agent loop](agent-loop.md) adds each call's reply to the
conversation as the provider sent it. The next message is different. Its request is built again
from the saved chat (`buildContext`), and a saved reply has to come out the same as it went.

Until 27 December 2026 it didn't, in two ways (both found by diffing the requests the inspector
recorded):

- **Its calls were merged.** A reply that looked something up, then looked up something else,
  then answered, was three model calls: words and a tool call, its result, another tool call, its
  result, the answer. Saved, it came back as one assistant turn with both calls and one turn with
  both results, as if the model had asked for them together.
- **What the provider added was lost.** Anthropic marks each tool call with who made it
  (`"caller": {"type": "direct"}`, there for programmatic tool calling, where code the model wrote
  calls a tool). The loop sent it back; the saved copy didn't have it.

Either one was enough to change the request after your previous message. That much was still
read from the cache, but the whole reply (every tool call and everything it read) was written to
the cache again, at twice the input price for the hour's cache, where reading it costs a twentieth.
Now each part says which call it came from (`step`), a reply goes back a call at a time, and a
tool call goes back with its `caller` when the model it goes to is the one that wrote it. Tried on
Haiku 5.5, a reply that read two web pages, then a one-line follow-up:

| The follow-up's request      | Read from the cache | Written again | Anthropic's diagnosis |
| ---------------------------- | ------------------: | ------------: | --------------------- |
| Before (merged, no `caller`) |               8,229 |        25,392 | `messages_changed`    |
| After                        |              33,510 |            74 | matched               |

On Opus 5.5 that's about 20 cents a follow-up after a reply that read 25K tokens, against under a
cent.

**Thinking still breaks it.** A model that thinks in a tool call (Sonnet and Opus 5.5 often
do) had its thinking block, signed, in the requests after that call. We don't send old thinking
back ([reasoning](reasoning.md#two-details-that-matter)), so the next message differs from that
block on. Sonnet 5.5 on the same test thought in its first call, and the follow-up read 8,222
tokens and wrote 27,870 again. Sending thinking back to the model that wrote it would fix it, and
it's what Anthropic recommends, but it makes every chat longer, and a block signed for one account
fails outright on another (ROADMAP: Send thinking back).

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
counts when the system prompt reaches the minimum on its own: the no-tools note and the
outside-content note (9.19) are about 220 tokens together, so it takes your custom instructions,
memory, pins or a summary. Until then, the chat's breakpoint does
the work.

## Why a request missed

Usage says _that_ the cache missed, as a zero, but not why. Anthropic's **cache diagnostics** say
why. A request sends the message id of the reply before it (`diagnostics.previous_message_id`, with
the `cache-diagnosis-2026-04-07` beta). Anthropic keeps a fingerprint of each request that opted in,
and compares: the response's `diagnostics` is null when nothing changed before the last
breakpoint, or names what changed first, with roughly how many tokens came after it:

```json
{ "cache_miss_reason": { "type": "system_changed", "cache_missed_input_tokens": 4404 } }
```

The types are `model_changed`, `system_changed`, `tools_changed`, `messages_changed`, and two that
compare nothing: `previous_message_not_found` (the last request didn't opt in, or it's too old)
and `unavailable` (a setting like thinking changed, or the chat is very long). In a stream it
arrives on the first event, `message_start`. It's a comparison of the requests, not of the
cache: a null diagnosis with nothing read means the cache had simply expired.

`@ai-sdk/anthropic` has no option for it, so `core/ai/cache-diagnosis.ts` is a `fetch` the provider
is made with. It adds the field and the beta header on the way out, and reads the id and diagnosis
from a clone of the response on the way back. The recorder keeps both with the request, and the
next reply in the chat sends that id. Only while requests are recorded, since only the inspector
shows it: a call the recorder isn't keeping goes as it would have. A replay is compared with the
chat's last reply, but never stands in for it, so the next reply isn't told "the system prompt
changed" just because a replay tried another one.

In group E on Haiku 5.5: the next turn came back null and read the chat; a changed system prompt
came back `system_changed` and read nothing; in the app, editing the first message came back
`messages_changed`.

## Claude Code

Claude Code caches on its own, and we can't place its breakpoints. What we can do is send it
something it can cache. It puts one at the end of the message it sends, and it uses the **1-hour**
cache (its usage splits writes by TTL: `cache_creation.ephemeral_1h_input_tokens`).

Each run is one message with the chat inside it as a transcript (see
[context](context.md#claude-code-is-different)). The transcript used to put the earlier turns in a
`<history>` block and then your message, all as one block of text. Each run's message then
started like the last one's but differed before its end, so there was nothing to read back. A
4-turn chat on Haiku 5.5 with a 2,000-word document, as measured in group E:

| Turn | Read, `<history>` | Written, `<history>` | Read, transcript | Written, transcript |
| ---- | ----------------: | -------------------: | ---------------: | ------------------: |
| 1    |                 0 |                4,714 |                0 |               4,762 |
| 2    |                 0 |                4,881 |            4,126 |                 728 |
| 3    |                 0 |                4,923 |            4,222 |                 672 |
| 4    |                 0 |                4,993 |            4,264 |                 709 |

Now each turn is its own block, nothing closes the transcript, and the note about it is always in
the system prompt, so a run's message is the last run's with blocks added at the end. From the
second turn on, about 85% is read from the cache, and each run costs about half as much at API
prices (Claude Code reports $0.0007 against $0.0015). On a plan you don't pay per token, but the
plan's limits count them.

The 1-hour cache shows: a fifth turn sent seven minutes after the fourth still read 4,338 tokens
from it, and a sixth sent twenty minutes after that read 4,377.

Working in a project, Claude Code carries its session on and is sent only your new message. Its
system prompt goes fresh each run (`snapshot: false`, see [harnesses](harnesses.md)), and its own
part of it stays the same between runs, so the cache is lost only when pockagent's part changes:
your instructions, a persona or memory, as in the list above. What a session started with (the
chat before a `/command`) is kept and sent the same way each run, so the second reply doesn't
change the start either.

## Where tokens go

An audit of every kind of call (6.19), with the usage log and a record of every request the app
made:

- **Opening the app, switching chats and reopening one send nothing.** Not even a token count:
  the chat's size comes from the last reply's usage and an estimate.
- **The second message reads the first from the cache.** On OpenAI, which caches by itself, a
  4-turn chat on gpt-5-mini with a 2,000-word document read 2,304 of 2,474 tokens on turn 2 and
  2,432 on turns 3 and 4 (93–97%). On Anthropic, through our two breakpoints, a 4-turn chat on
  Haiku 5.5 read 3,942 of 4,041 on turn 2 and 99% after. Claude Code: see above.
- **Titles and summaries are one-offs,** so they get no breakpoints and read nothing. A title
  sends about 460 tokens. They went to the provider's first small model by name, which on OpenAI
  was gpt-5.4-mini; since 6.38 they go to its cheapest, gpt-5-nano.
- **Claude Code made a call of its own each run:** about 1,200 tokens to Haiku 5.5, on top of
  the reply, whatever the chat's model. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` stops it, so
  chat runs set it. Listing models doesn't, because it also stops the CLI fetching its newest model
  list.
- **Claude Code adds about 850 tokens of its own** to every run, its system prompt beside ours.
  We can't remove that, but the cache covers it from the second turn.
- **Claude Code caches titles too.** A title run writes its whole request, about 1,400 tokens, to
  the 1-hour cache, and nothing reads it back. The CLI decides that, so it stays. In the app, the
  chat itself then read 4,200 of 4,669 tokens on turn 2 and 4,304 of 4,700 on turn 3.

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
  didn't cache, or longer than the cache lasts since the last request. For Anthropic it then says
  why, from cache diagnostics (above): "None · The system prompt changed".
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
