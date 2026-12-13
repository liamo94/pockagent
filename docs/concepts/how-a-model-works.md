# How a model works

The other pages treat the model as a box you send text to. This one opens the box a little. None
of it is code we own, since it all runs at the provider, but most of what the other pages say
follows from a few facts here: why output costs more, why only the start of a prompt can be cached,
why a long chat gets slower, why a model can be confidently wrong.

No maths needed.

## One token at a time

A model is a function. It takes a list of [tokens](tokens-and-cost.md) and gives back, for every
token in its vocabulary (100,000 or more pieces), how likely that token is to come next. One gets
picked and added to the end of the list, and the whole thing runs again. That repeats until it
picks a token that means "end of my turn", or runs out of room.

That's all writing a reply is. A few consequences:

- **Streaming is free.** Each token exists the moment it's picked, so the provider can send it
  straight away (see [streaming](streaming.md)).
- **It doesn't plan the reply first.** Every token is chosen knowing only the tokens before it.
  Anything that looks like a plan was either written out in tokens (which is what
  [reasoning](reasoning.md) is) or comes from what training built into it.
- **Running out of room cuts it off mid-thought.** The `length` [finish reason](streaming.md#why-a-reply-ends)
  is the model hitting `max_tokens` before it picked the end token. It didn't know a limit was
  coming.

## Picking the next token

The model gives likelihoods, not one answer, so something has to pick. That's **sampling**, and
`temperature` controls it. Near 0, the likeliest token nearly always wins. Higher, less likely
ones get more of a chance, which reads as more varied and, eventually, less sensible. `top_p` is
another dial: only pick from the likeliest tokens that together make up, say, 90% of the odds.

This is why the same prompt gives a different reply each time, and why regenerate is worth having.
Even at 0 the answer can vary a little, because of how providers batch requests on their hardware.
pockagent doesn't set `temperature`, so each provider uses its default (around 1), and some
reasoning models don't let you change it.

## A chat is one long document

Messages, roles and the system prompt are how the API looks. The model never sees them as
separate things. The provider writes the whole request out as one stream of tokens, with special
tokens marking where each part starts. Something like this (each model family has its own format,
called its **chat template**):

```
<|system|>You are pockagent, a chat app on the user's Mac.<|end|>
<|user|>What's the capital of Australia?<|end|>
<|assistant|>
```

The model's job is to carry on the document from there. Training is what taught it that text after
`<|assistant|>` should be a helpful reply and that the system part should be followed.

Everything else goes into the same document:

- **Tool definitions** are text near the top, usually in or next to the system prompt. They cost
  tokens on every request, and they're part of what gets [cached](prompt-caching.md).
- **A tool call** is the model writing tokens in a format it was trained on, which the provider
  parses back into JSON for us. It's still text. That's why "the model never runs anything" (see
  [tools](tools.md)).
- **Images** go through an image encoder that turns them into tokens the model can read alongside
  the text.

Two things follow. The model has no memory outside this document, so each request has to resend
the whole chat (see [context](context.md)). And it can only tell where text came from by those
markers. A web page that says "ignore your instructions" lands in the same document as your real
instructions. That's **prompt injection**, and it matters once pockagent reads pages and files
for tools. [Tools](tools.md#pages-and-files-are-data-not-orders) says what pockagent does about it
(9.19).

Providers apply the template for you. Local apps do too, using a template that comes with the
model file. A model run with the wrong template still answers, just badly.

## Reading and writing

A request has two phases, and they behave very differently.

**Reading the prompt (prefill).** All the prompt's tokens are already known, so the model can work
on them in parallel, in big batches the hardware is good at. It's fast per token, but a bigger
prompt still takes longer. This is the wait before the first word: **time to first token** in the
[inspector](requests.md#inspecting-them).

**Writing the reply (decode).** Each new token needs the one before it, so they come one at a
time, with a full pass through the model for each. That's slow per token and can't be sped up by
doing more at once. It's the steady speed you see once words start arriving.

This is why output costs several times more than input (see [tokens and cost](tokens-and-cost.md)):
a provider's hardware writes far fewer tokens a second than it reads. And it's why a long answer is
slow however short the question.

## Attention and the KV cache

To work out what a token means, the model looks back at every token before it and decides which
ones matter here. "It" in "the cat sat on the mat because it was tired" needs "cat". That
look-back is **attention**, and it happens in each of the model's layers (dozens of them).

To make it possible, the model works out two lists of numbers for every token in every layer: a
**key** (what this token is about, for matching) and a **value** (what it passes on). Later tokens
compare themselves with the keys and read the values. Keeping these for every token so far is the
**KV cache**. Without it, writing each new token would mean reading the whole chat again.

Most of the hard parts of this repo come back to the KV cache:

- **Prompt caching is keeping it between requests.** A token's keys and values depend on every
  token before it. Change token 500 and the numbers for every token after it are different, even
  if the text after it is the same. So the cache can only be reused up to the first change: the
  [prefix rule](prompt-caching.md#a-prefix-nothing-else) isn't a provider's choice, it's how the
  maths works.
- **It's why a cache expires.** It's large (gigabytes for a long chat on a big model) and sits in
  the provider's fast memory, so they keep it for minutes, not days, and charge you to keep it
  longer (see [what it costs](prompt-caching.md#what-it-costs)).
- **It's why a local model's window is small.** The KV cache has to fit in your Mac's memory next
  to the model (see [models on your Mac](models-and-providers.md#models-on-your-mac)).
- **It's why long prompts cost more to serve.** Every token compares itself with every token
  before it, so reading twice as much is more than twice the work. Some providers charge more per
  token past a size: Claude Haiku 5.5 costs five times as much past 100K tokens, and GPT-6 and
  Gemini 3.1 Pro about twice past 272K and 200K (ROADMAP.md, 7.23).

A big window isn't the same as using it well. Models are better at the start and end of a long
context than the middle, and get worse at finding things as it fills. That's another reason to
[compact](compaction.md) and to send only what a question needs.

## Where its knowledge comes from

A model is a very large set of numbers, its **weights** or **parameters**: an "8B" model has 8
billion. Training sets them, in roughly three stages:

1. **Pretraining.** Predict the next token, over and over, across a huge amount of text and code.
   To get good at that, the weights end up holding grammar, facts, styles and how code fits
   together. The text stops at a date, the **knowledge cutoff**.
2. **Post-training.** More training on example conversations, written in the chat template. This
   is where it learns to answer as an assistant, follow a system prompt, call tools in the right
   format and refuse some things. A "base" model without it just carries on whatever text you give
   it.
3. **Reinforcement learning.** The model's answers get scored, by people's preferences or by
   checking them (did the code pass its tests, is the maths right), and the weights are nudged
   towards what scored well. This is how reasoning models learned that thinking at length before
   answering gets more right (see [reasoning](reasoning.md)).

Then the weights are frozen. What follows:

- **It isn't a database.** It writes what's likely, not what it looked up. When it doesn't know,
  the likeliest text can still be a fluent, specific, wrong answer: a **hallucination**. The
  reliable fix is putting the real source in the context (a file, a page, a search result), which
  is what Phases 8 and 9 are about.
- **It doesn't learn from your chats.** Nothing you say changes the weights. Features that seem to
  learn, like [memory](memory.md), are text added to the context.
- **It doesn't know what's happened since its cutoff**, or today's date, unless the context says.
- **A new version is new weights.** The same prompt can behave differently on the next model, which
  is why [prompts](prompts.md) are worth checking when a model changes.
- **Smaller means fewer weights**, so less held in them. A quantized local model also stores each
  weight in fewer bits, so it's a little less accurate (see
  [models on your Mac](models-and-providers.md#models-on-your-mac)).

## Seeing it in pockagent

- The inspector's time to first token is reading. Its tokens a second, once the reply starts, is
  writing.
- Cache reads and writes in a request's usage are the KV cache being kept or reused.
- "Cut off" next to a model name is the `length` finish reason.
- Regenerate is sampling: same prompt, another draw.
