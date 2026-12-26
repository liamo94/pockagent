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

Keyword search was enough to start with: a model that searches for itself can try other words when
one finds nothing, which makes up for a lot. But "how much income did we make" never finds
"Quarterly revenue rose 12%", which shares no word with it. For that you search by meaning.

## Search by meaning: embeddings

An **embedding model** turns a text into a **vector**: a list of a few hundred numbers
(`core/ai/embeddings.ts`, 14.8). It was trained on pairs of texts that mean the same thing, so their
vectors point the same way, and texts that don't point elsewhere. Then "income" and "revenue" sit
close, though the words differ. Each passage is embedded once. Each question is embedded as it's
asked, and the passages whose vectors point closest to its vector win.

**Closeness is the angle between two vectors.** It's measured as its cosine: 1 for the same
direction, 0 for unrelated. pockagent scales every vector to length 1 when it arrives
(`normalised`), and then the cosine is just the dot product: multiply the two lists number by
number and add up. A few thousand passages take a few milliseconds to compare that way, one by
one, so there's no special index (`nearest`). Settings → Tools → Search by meaning has **Try it**,
which shows that number for two texts of yours.

What counts as close depends on the model: some put unrelated texts near 0, others nearer 0.5, so
only the order means much. Compare scores from one model, never across two.

**Vectors only compare within one model.** Each model places meanings its own way, so a vector
from OpenAI's model and one from Gemini's mean nothing side by side: not even the length has to
match. pockagent keeps each vector under its **space**, the model and how many numbers were asked
for (`vectorSpace`: `openai:text-embedding-3-small@512`). Changing the model means embedding
everything again.

**Fewer numbers, nearly as good.** OpenAI's text-embedding-3 and Gemini's gemini-embedding-001 were
trained so that a vector's first numbers carry the most (Matryoshka learning, after the nesting
dolls). Cut to 512 numbers from 1,536 or 3,072, a vector loses little and takes a third of the room
or less: 2 KB a passage. Cut vectors aren't length 1 any more, which is one reason pockagent scales
them all itself.

**A question isn't written like its answer.** Many models embed a question and a passage
differently. Gemini is told which (`taskType: RETRIEVAL_QUERY` or `RETRIEVAL_DOCUMENT`), and
several open models want a few words in front: `search_query: ` and `search_document: ` for
nomic-embed-text (`asInput`). Without them, a question finds other questions rather than its
answer. OpenAI's need neither.

**Where the model runs:**

- **On your Mac**, with Ollama or LM Studio and an embedding model pulled (nomic-embed-text,
  embeddinggemma, qwen3-embedding). Free, and nothing leaves. pockagent tries these first, and only
  these in local-only mode.
- **At a provider**: OpenAI's text-embedding-3-small ($0.02 a million tokens) or Gemini's
  gemini-embedding-001 ($0.15). Very good and very cheap, about 1¢ for a thousand pages with OpenAI,
  but every passage goes to the provider. Each call is in Usage as Embeddings and counts towards
  spending limits.
- **Not Apple's, yet.** macOS has `NLContextualEmbedding` built in, but it's a raw encoder for apps
  to train further, not a search model. In a test of five questions against six passages it put the
  right one first three times, and won by 0.832 to 0.828, which is noise. The older sentence model
  also got three. A retrieval model gets all five.

**Kept, and made once.** The same text with the same model always gives the same vector, so
vectors are kept by a hash of their text in `embeddings.sqlite`, beside the chats and encrypted
with the same key (`core/storage/embedding-store.ts`). A text seen before is never sent, or paid
for, again; that's what will make re-indexing a changed folder cheap. The file isn't in backups
or Export everything, since it can always be made again from the files the passages came from.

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

## A project's knowledge folder: hybrid search

A project can point at a folder of notes, PDFs and documents (Settings → Projects → Knowledge
folder, 14.9). Unlike a document you attach, the folder isn't in any message: chats in the project
get two tools, `search_knowledge` and `read_knowledge` (`core/ai/tools/knowledge.ts`), and a line
in the system prompt saying the folder is there, to search it before answering and to name the file
each fact came from (`core/ai/prompts/knowledge.md`). That's retrieval as an agent does it: the
model asks, as often as it needs, in its own words.

**Indexing** (`core/ai/knowledge/knowledge-index.ts`) walks the folder as a linked folder is walked
(its `.gitignore` too), reads its PDFs, Office, OpenDocument and iWork files and text files, and
cuts each into the same passages as a long document. Files that may hold a key (`.env`, `*.pem`),
lockfiles and anything hidden (`.obsidian`, `.ssh`, `.config`: an app's settings and logins, not
your notes) are left out. Each file's size and time are kept, so indexing again reads only what
changed. Then the passages are embedded, each with its file's path and heading in front, so
"kyoto.txt" counts towards meaning too. Up to 5,000 files and 20,000 passages, about 8 million
tokens: past that, the first ones.

**What it costs is asked first.** A model on the Mac embeds straight away, for nothing. A provider
would get every passage, so Settings says how many tokens and what they'd cost ("about 140K tokens,
about $0.003") and waits for **Search by meaning** or **Keyword only** (Index again asks again). Embedding checks your
spending limit before each batch of 96 and pauses past it, as a background task does, then carries
on once the limit allows (raised, kept going past, or a new day or month). **Stop** stays stopped,
past a relaunch too, until Index again. A question's own embedding is a few tokens: counted in
Usage, never stopped.

**Hybrid search.** Each search runs twice over the same passages: once by meaning (the question's
vector against every passage's) and once by keyword (BM25, as above), 50 from each. The two lists
are merged by **reciprocal rank fusion** (`core/ai/knowledge/hybrid-search.ts`): a passage scores
1 / (60 + its place) in each list it's in, added up, and the best 8 go back. It uses only places,
never scores, so a cosine of 0.6 and a BM25 score of 14 needn't be made comparable, and a passage
both lists put fairly high beats one only one list loves. Meaning finds "notice period" for "how
long before I can leave"; keywords find the exact name, invoice number or error code that meaning
blurs. Each is weak where the other is strong, which is why most search engines and RAG systems
now do both.

With no embedding model, before you've said yes, or when the model can't be reached, it searches by
keyword alone, and the tool's result says so, so the model knows to try other words.

**Keeping it current** (14.10, `core/ai/knowledge/folder-watch.ts`). An index is only as good as
its last read, so each folder is watched while a project uses it. macOS reports changes to a whole
folder tree through one FSEvents stream, which Node's recursive `fs.watch` uses, so watching costs
next to nothing however deep the folder goes. Changes come in bursts (a save writes a file two or
three times, a copy brings hundreds), so indexing waits until the folder has been quiet for two
seconds, then reads what changed by size and time as Index again does. Changes to files it doesn't
read (pictures, `.git`, `node_modules`) are ignored. Since vectors are kept by a hash of their
text, editing one paragraph of a long file re-embeds only that paragraph's passage: the rest hash
the same and still have their vectors. A vector no passage uses any more is deleted with it, and
removing a folder deletes its index and gives the space back to the Mac (`VACUUM`). Settings shows
what's indexed, file by file, and how much space it takes. A folder no project uses is forgotten
when the app starts too (a backup restored, say), and a new recovery code re-encrypts the index
with the chats rather than losing it.
