# Retrieval

A model reads only what's in its [context](context.md), and the context has a size. A 300-page
contract is about 150,000 tokens: more than half of a 200K model's room, and resent with every
message in the chat (every request sends the whole conversation). Long before it stops fitting, it
makes every reply slow and expensive, and [compaction](compaction.md) starts summarising the chat
round it.

The way out is to not send it whole. Send what the model needs for this question, and let it get
the rest when it needs that. That's **retrieval**. Most chat apps do it this way for big files:
ChatGPT sends a file whole up to about 110K tokens and searches anything bigger.

## When pockagent searches instead

A document whose text would take more than **a quarter of the model's room** is searched rather
than sent (`shared/retrieval.ts`). A 200K Claude model has about 136K of room once its longest
reply is set aside, so the line is 34K tokens, about 100 pages of text. A local model with 32K has
about 8K, so for it a 15-page report is already long. That counts for any long text: a PDF going as
its text, an Office or iWork file, a text file, a long page from a link, a long transcript. A
folder's tree, another chat and a skill go as they are.

The chip in the chat says "searched", and its menu has **Send all of it from now on** for when you
want the model to have every word, whatever it costs.

## Passages

First the text is cut into **passages** (chunks) of about 1,600 characters, 400 tokens
(`passagesOf` in `core/ai/context/retrieval.ts`). That size is a trade-off every retrieval system
makes:

- Too small, and a passage loses what it's about: a sentence saying "this does not apply" without
  the clause it's about.
- Too big, and each match brings a lot of text that has nothing to do with the question, so fewer
  matches fit.

Passages end at paragraph breaks, and a new heading starts a new passage, so each is about one
thing where the document allows. Each knows the PDF page it starts on and the heading it's under, so
the model can say where something is ("page 23").

## Finding passages: keyword search with BM25

Something has to decide which passages match a question. pockagent uses **BM25**, the ranking
classic search engines have used since the 1990s, on your Mac. A passage scores for each of the
question's words it contains:

- **More for a rare word.** "Termination" in 3 of 450 passages says a lot; "the" in all of them
  says nothing. This is the IDF part (inverse document frequency).
- **More for using it often, but less for each repeat.** Ten mentions aren't ten times one.
- **Less for being long.** A long passage has more chances to contain any word.

Words are compared without case or accents, and a crude stemmer makes plurals singular, so
"invoices" finds "invoice". That's all: no synonyms, no spelling fixes. In a 450-passage contract
the one clause about "ninety days written notice of termination" comes first for "termination
notice", in a millisecond.

The other way is search by **meaning**: an embedding model turns each passage and the question
into a list of numbers (a vector) placed so that texts about the same thing sit close together, and
the closest passages win. It finds "revenue" for "income", which keywords can't. It needs an
embedding model, though: one on the Mac, slower and weaker, or one at a provider, which means
sending it the whole document. Keyword search was enough to start with. A model that searches for
itself can try other words when one finds nothing, which makes up for a lot. Embeddings are a
follow-up, along with memory by relevance, which needs the same thing.

## Two ways to use it

**With tools** (most models): the message carries the document's **outline**, its headings with the
passage each starts in and its first passage, and a note from pockagent saying it's searched. The
model gets two [tools](tools.md) (`core/ai/tools/documents.ts`):

- `search_document`: the 8 passages that best match some words, with their numbers and pages.
- `read_document`: passages by number, up to 20 at a time, to read around a match or a whole section.

The model decides what to look for, looks again when the first search misses, and reads more when
a passage cuts off. This is how coding agents work: Claude Code doesn't read a big file whole,
it searches it and reads the parts it needs. It costs a round trip or two per question, and the
model has to be good with tools.

**Without tools** (Apple Intelligence, Claude Code working in your folder, any model that can't take
pockagent's tools): the outline goes the same way. Then each message you send brings the passages
of the long documents that best match its own words, picked before the request goes: up to 6, but
no more than an eighth of the model's room, so Apple's on-device model, with about 6,000 tokens to
spare, gets 1. That's
classic **RAG**, retrieval-augmented generation. It works with any model. The model can't look
further, though: if the question's words aren't the document's ("can I get out of this early?"
against "termination"), the passages miss, and the model only knows it from what it got. Its note
says to say so when the passages don't hold the answer.

Each message's passages are picked by its own words, so the same message always brings the same
passages. That keeps the [prompt cache](prompt-caching.md) working: the request's start stays the
same from one reply to the next. An earlier answer also keeps the passages it was based on.

## What it costs

Measured on Mock with a 284,000-character contract: sent whole, the chat is about 73,000 tokens with
every message; searched, about 3,000, plus what the model reads. A search result is about 3,000
tokens and stays in the chat as a tool result, so a long conversation about one document does grow,
but by what the model looked at, not by all of it every time.

What's lost: the model never sees the whole document at once, so "summarise all of it" or "is
anything missing?" is harder. It sees the outline and what it reads. For those, Send all of it.
