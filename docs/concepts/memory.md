# Memory

A model remembers nothing. Each request is read fresh (see [context](context.md)), so a model
that seems to "know you" across chats is one whose app keeps notes and sends them. ChatGPT's and
Claude's memory work that way too. The difference is who writes the notes and how they're chosen.

## What pockagent keeps

Memory is a list of short facts: "I use pnpm, not npm", "British spelling". You add them three
ways:

- Settings → Memory, or ⌘K → Remember…
- Remember on a message, which opens its text so you can trim it to the fact.
- A message that starts "remember …": the rest is kept as a fact, and the message is still sent
  as you wrote it (`rememberedFact` in `shared/memory.ts`). It's a plain text match, not a model
  call, so it costs nothing, and a question ("remember when…?") is left alone.

The model never adds to memory itself. Letting it would need a tool it can call ("remember this"),
which comes with tools in Phase 9, or a second model call after each reply to pick facts out, which
costs money on every reply.

## How it's sent

Every chat that uses memory gets all of it in the system prompt, after your instructions and
before what's pinned, as one `<memory>` list under a line saying what it is (`memory.md`,
`memoryText` in `core/ai/context/build-context.ts`). In the system prompt, compaction never
summarises it away. A chat can leave memory out (⌘K → Leave memory out of this chat), and Chat
info says whether it's sent and roughly how many tokens it adds.

Sending everything is the simplest way, and fine while memory is a handful of facts: twenty short
facts are a few hundred tokens. It has two costs. Every request pays for every fact, relevant or
not. And adding or editing a fact changes the system prompt of every chat, so each chat's next
request writes its whole history to the [prompt cache](prompt-caching.md) again.

## When it grows

Bigger memories are where retrieval comes in: store the facts with embeddings (a list of numbers
for what each one means), and send only the few that are close to the current message. That's
the same idea as searching a long document for a question (Phase 9). It trades the simple, predictable
"everything, always" for a smaller request that can miss a fact it should have sent.
