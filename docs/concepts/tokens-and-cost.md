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

Providers price these per million tokens, and output costs several times more than input, because
a model reads a prompt all at once but writes its reply one token at a time (see
[how a model works](how-a-model-works.md#reading-and-writing)). That's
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

A model on your Mac has no catalogue entry, and its window is whatever the app runs it with, so
its provider sets `limits` itself: see [models on your Mac](models-and-providers.md#models-on-your-mac).

## Estimating

To warn before a chat outgrows the window, we need its size before sending it. There are three
ways to count:

- **Ask the provider afterwards.** Every reply's `usage` says exactly how many input tokens the
  request took. It's exact, but only for a request that's already been sent.
- **Ask the provider first.** Anthropic and OpenAI each have a free endpoint that counts a request
  without running it. Close to exact, but it's a network call each time, and Claude Code has none.
- **Estimate.** About four characters a token for English, plus a fixed amount per image. Free,
  instant and the same for every provider, but rough: code and other languages use more tokens
  per character.

pockagent uses all three. It estimates as you go, starts from the provider's count where it has
one (below), and asks the provider first when you choose Count exactly in Chat info.

`estimateTokens` (`core/ai/context/estimate-tokens.ts`) estimates. It takes the context
`buildContext` makes, so it counts exactly what would be sent: the system prompt, each message plus
a few tokens of wrapping, tool calls and results as the JSON the model sees, and text files as
their contents. Every image counts as a full-size one (`IMAGE_TOKENS`, about 1,600), because a
warning that comes a little early is better than one that comes too late. A PDF sent as a file
counts 2,500 tokens a page (`PDF_PAGE_TOKENS`), near the top of Anthropic's range, and one sent as
text counts as its text (see [context](context.md#pdfs)). Close enough to say "this
chat is about 80% full", which is all it's for. The four characters and the image's 1,600 live in
`shared/token-estimate.ts`, so the composer can use them too: its counter ("113K / 136K", left of
Send, once the chat is 80% full) adds an estimate of what you're typing to the chat's size as you
type. Nothing is sent to count a draft.

To see how close it is, the request recorder estimates every request too (`estimateRequest`, from
the prompt and tool definitions as the provider gets them), and the inspector shows it as **Our
estimate** beside the provider's **Tokens in**: "9,600 · 4% low". Prose comes out close. Code, JSON
and other languages come out low, because a tokenizer is a vocabulary of pieces learned mostly
from English text, and they split into more, shorter pieces. Claude Code's requests come out far
higher than the guess, because what it counts includes its own prompt.

`estimateBreakdown` makes the same estimate split by kind: the system prompt, your messages,
replies, tool calls and their results, and attachments (images, and text files inlined as
`<file name="…">` blocks). `estimateTokens` is its sum. ⌘K → Chat info… shows it for the open
chat, as `ChatService.info` works it out. It's a breakdown of the next request, not of what the
chat has cost, but every request sends all of it again, so the biggest part of it is what makes
each reply expensive. Often that's one pasted file or screenshot, so Chat info also lists the
three biggest messages, and picking one takes you to it. Each is measured inside the whole request,
not on its own: `buildContext` returns which saved message each model message came from
(`messageIds`), and its share is added up from those. On its own, a message can be sent
differently. PDFs share one page limit across the chat, so an older PDF that goes as text would
count as the whole file. A PDF that goes as the file gets a row to send its text instead (see
[context](context.md#pdfs)).

## How full a chat is

The chat's size is compared with the room the model has for what you send (`roomToSend` in
`core/ai/context/context-window.ts`). That's not the whole window, because the reply has to fit in
it too. When models.dev gives an `input` limit we use that. Otherwise we keep the longest reply's
worth free: the AI SDK asks Anthropic for that much (`max_tokens`) by default, and Anthropic refuses
a request whose input plus `max_tokens` won't fit. So a 200K model with 64K replies has room for
136K of chat.

From 80% of that room, a bar above the composer says how full the chat is and offers Compact and a
new chat. From 90%, the next request compacts the chat first. `ChatService.contextSize` does the
measuring. Main measures the open chat when you open it and whenever it's saved, and sends the
UI a `context-size` event.

### Starting from the provider's count

The estimate is furthest off on long chats: every turn adds its error, and code runs well over
four characters a token. But every reply already has an exact number. The provider counted
what its last model call was sent, and we save that as `TokenUsage.contextTokens`. (Not
`inputTokens`, which adds up every call a reply made.) That call was sent everything up to the
reply and its earlier steps. So `chatSize` (`core/ai/context/chat-size.ts`) starts from that count
and estimates only what's been added since: the reply's own words and anything after it. The
bar, the composer's counter and compaction all use it.

It only uses a reply written after the latest summary, since a summary changes what's sent.
Written after, not just placed after: Compact saves its summary above your latest message, so the
reply below that is older than the summary, and its count is of the whole chat before it. The
reply has to come from the chat's model too, because each provider's tokenizer counts
differently. Edit your custom instructions and the new size shows from the next reply's count.
Claude Code is left out: its count includes its own prompt (about 570 tokens with Haiku) and the
way it wraps the chat, so it isn't the chat's size. Its chats are estimated throughout.

## Counting exactly

Anthropic's `POST /v1/messages/count_tokens`, OpenAI's `POST /v1/responses/input_tokens` and
Gemini's `POST /v1beta/models/{model}:countTokens` take a request and say how many input tokens it
would be, without running it. All are free. Gemini wants the request wrapped, as
`{ generateContentRequest: … }`, so its counter says how (`tokenCounter.body`).
Anthropic's has a rate limit of its own (thousands of requests a minute), apart from replies.
Anthropic calls its count an estimate too: the real request can differ by a few tokens.

The AI SDK has no call for counting, and the request it sends is fiddly to rebuild by hand: the
system prompt, every message, images as base64. So `countTokens` (`core/ai/count-tokens.ts`) lets
the SDK build a reply's request and stops it before it leaves. It gives the provider a `fetch` that
keeps the request and throws. Then it sends the request's body to the counting endpoint, keeping
only the fields that endpoint takes. `max_tokens` and `stream` don't count toward the input, and
the endpoints refuse them. Each provider definition says where its endpoint is and which fields
it takes (`tokenCounter`).

⌘K → Chat info… has Count exactly for Anthropic, OpenAI and Gemini chats. It counts the chat's next request
and says how far off the total was. `count-tokens.test.ts` shows the body each endpoint gets.

## Caching

A long chat resends the same beginning on every turn. Providers can cache that shared beginning
and charge much less to read it again. OpenAI does this automatically. Anthropic needs the request
to mark where the cached part ends, which pockagent does at the end of the system prompt and of
the latest message. Cached tokens show up in `TokenUsage.cachedInputTokens`, and tokens written to
the cache in `cacheWriteTokens`. See [prompt caching](prompt-caching.md).

## Web searches

A provider's own web search (9.4) is charged per search, on top of the tokens its results add to
the request: $10 per 1,000 searches at Anthropic and OpenAI, $14 per 1,000 for Gemini 3 after 5,000
free a month ($35 per 1,000 prompts that searched on older Gemini); Gemini's free tier, with no
billing on the key's project, has no web search at all. Each search's price goes with
the model's price (`price.search`), and a call's usage counts its searches (`searches`), so a
reply's cost, Usage and the spending limit include them. OpenRouter reports what each call cost
itself, searches included, so it has no separate price. The results' tokens are usually the bigger
part: a search can bring several thousand tokens of pages into the request.

"A search" isn't the same unit everywhere, so each provider says how a call's searches are
counted (`WebSearch.charged`). Anthropic and OpenAI charge each search call. Gemini 3 charges each
query, and one of its search calls can run several (`{ queries: [...] }`); older Gemini charges each
request that searched, however many queries it ran. pockagent doesn't know how much of Gemini 3's
free allowance is left, so its cost can read a little high while you're inside it.

## What we record

Every reply saves its `usage` (`shared/types.ts`, `TokenUsage`), added up over every step of the
[agent loop](agent-loop.md) by `core/ai/usage.ts`. Each reply shows its cost on hover, and the
title's tooltip the chat's total (`shared/usage-display.ts` words them). Claude Code replies record usage too, though
your plan covers the cost.

- **Input tokens include the cache.** `cachedInputTokens` were read from the prompt cache and
  `cacheWriteTokens` were written to it, and both are part of `inputTokens`. They're priced
  differently: on Anthropic a cache read costs a tenth of normal input and a write about 1.25×.
- **The price is saved with the usage.** Each reply keeps the model's price per million tokens
  (`TokenUsage.price`, from models.dev) at the time, so its cost stays what you were charged when
  prices change later. `costOf` (`shared/pricing.ts`) works out the cost from the two. A reply on
  your plan has no price, so no cost. Summaries save theirs the same way.
- **A router's replies say what they cost.** OpenRouter returns each call's cost, since the host it
  sent the call to may charge more or less than its list price. It comes in `providerMetadata` too
  and is saved as `TokenUsage.billed`, which `costOf` uses before the price. A sum of calls keeps it
  only while every call has it: a call that broke off is estimated, so the total goes back to the
  price. The inspector's record keeps it too (since 7.9): before, it priced Claude's 1-hour cache
  writes through OpenRouter at the 5-minute rate, since OpenRouter doesn't say how long a write
  lasts.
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
  none, and nor does a continued reply: the Continue's call was sent the reply's first part, so
  starting the chat's size from it would count that part twice.
- **A long prompt costs more per token** (7.23). Some models charge a second, higher price for a
  call whose prompt passes a size: Claude Haiku 5.5 five times as much past 100K tokens, GPT-5.4
  and later and GPT-6 twice for input (1.5× output) past 272K, Gemini 3.1 Pro the same past 200K.
  The higher price covers **every token of that call**, output and cache included, not just the
  tokens past the line. It's a cost of [attention](how-a-model-works.md#attention-and-the-kv-cache):
  each new token looks back at all the ones before it, so a long prompt is more work per token.
  models.dev lists these as `cost.tiers` (`{ type: 'context', size }`, or the older
  `context_over_200k`), OpenRouter as `pricing.overrides` (`min_prompt_tokens`), and both become
  `ModelPrice.tiers`. `costOf` picks the tier by the call's prompt (`priceAt`), cache reads and
  writes included, so a reply, the usage log and spending limits all come out right; so does the
  cold-chat note's next message, by the chat's size. A reply made of several calls is judged by
  the biggest one (`TokenUsage.promptTokens`), never by their input added up: two 60K calls are
  two prompts under 100K, not one of 120K. A cache price the tier leaves out goes up as
  its input price does. Prices show it ("$0.1 in · $0.5 out per million tokens, 5× past 100K"),
  a reply's cost says which price it was charged, and Chat info's Total says "Past 100K: 5× the
  price per token" once the chat is there.
- **A continued reply is priced once.** Its usage is one total, so a Continue saves today's price
  for all of it. A Continue that adds nothing keeps the price it had.
- **A chat's total is what's on screen.** It adds up the replies and summaries in the chat, so a
  reply you regenerated or edited away leaves it, though you paid for it. The usage log keeps
  every call (below).
- **A reply that breaks off is estimated.** Providers count a reply's tokens when it finishes, in
  its last stream event. A reply you stopped, or whose connection dropped, never gets there, but
  the provider still charged for what it read and wrote. So `estimateUsage` guesses from what was
  sent and the text that arrived, and marks the usage `estimated`. It runs low when the model
  thought in a way the provider hides. Only the model call that broke off is estimated: earlier
  steps of the same run keep the provider's counts. A reply that fails before any words gets no
  usage: a refused request isn't charged.

## The usage log

A chat's messages only remember the usage of the replies and summaries still in it, and the
small model that names each chat leaves nothing at all. To add up what you've spent, every model
call has to be counted where it happens. The **usage meter** (`core/ai/usage-meter.ts`) is
middleware, like the request recorder, on every model `ProviderRegistry` hands out. When a call
finishes, it logs the provider's count, with the model's price at the time and what the call was
for, to a `usage_log` table in the chat database. Unlike the recorder it's always on, and keeps
only numbers, never what was said. A call stopped after words arrived logs an estimate, the way a
reply's usage does.

⌘K → Usage adds the log up (`shared/usage-report.ts`): by day, by model, by chat (11.5) and by
what each call was for. It's where the "every reply resends the chat" idea shows as money: replies
dwarf titles, a long chat's later replies cost more than its first ones, and the Chat table puts
your longest chats at the top.

## A spending limit

Providers bill you after the fact, and an agent loop or a long chat can spend more than you'd
guess. A spending limit is a daily or monthly amount in Settings → Usage. It only adds up what the
usage log already has (`shared/spending.ts`), so it costs nothing to keep. Only money actually
charged counts: calls on a plan (Claude Code) and local models cost nothing extra.

After every logged call, `SpendingWatcher` (`core/ai/spending-limit.ts`) adds up this day's or
month's spend and warns once as it passes 80%, and once as it passes the limit: a toast with the
window open, or a macOS notification when it's hidden, since a quick answer can spend while it
is. It saves what it last warned about, so a restart doesn't warn again, and a new amount starts
over.

**Past the limit, what runs on its own stops** (14.4, `SpendingGate`). An agent left running spends
most, because no one is watching it: each step of the loop is another request, and each request
sends the whole conversation again, the tools' results included. A task that goes round in circles
for 50 steps pays for the first message 50 times, and for every result after it nearly as often, so
its cost grows faster than its steps. So once you're past a limit, on a model that charges:

- a background task stops before its next step (`beforeStep` in the agent loop), its tools' results
  so far kept, and a new one, a scheduled prompt's run or a chat the model starts doesn't begin;
- your own send asks first: the first ↩ shows a bar above the composer, and ↩ again (Send anyway)
  keeps going past that limit until its day or month ends, tasks included;
- a reply that's already writing finishes, since stopping it halfway would still have cost money.

Calls on a plan or a local model never stop: they cost nothing more. Raising the limit lifts it too.

A key can have a limit of its own too (8.16a), in its row in Settings → Providers: two OpenRouter
keys with their own budgets, say. It counts only that key's calls, since each logged call names the
provider it went to and an extra key is a provider of its own
([several keys](models-and-providers.md#several-keys-for-one-provider)), and its warning names the
key: "Anthropic · Work has spent $8.10 of its $10.00 limit this month". The usage dashboard adds
up by account the same way.

Its chart splits each day into what was sent (tokens in, grey) and what the models wrote (tokens
out, red), because the two are priced differently: output tokens cost about five times as much as
input ones on most models, since each is made one at a time by running the whole model, while the
prompt is read in one pass. So a day of long chats is mostly grey, and its cost mostly the red.

It's only as right as the prices, which is why a long prompt's price matters (above): on a key, no
billed cost comes back, so the limit adds up what pockagent works out.
