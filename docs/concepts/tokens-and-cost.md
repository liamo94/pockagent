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

A model can only read so many tokens at once: its **context window**. A long chat with big
attachments can outgrow it, and the provider will refuse the request. pockagent doesn't trim long
chats yet. Agents like Claude Code handle this by summarising older turns ("compaction").

## Caching

A long chat resends the same beginning on every turn. Providers can cache that shared beginning
and charge much less to read it again. OpenAI does this automatically. Anthropic needs the request
to mark where the cached part ends, which pockagent doesn't do yet. Cached tokens show up in
`TokenUsage.cachedInputTokens`.

## What we record

Every reply saves its `usage` (`shared/types.ts`, `TokenUsage`), added up over every step of the
[agent loop](agent-loop.md). The UI doesn't show it yet (ROADMAP.md, Phase 2). Claude Code replies
record usage too, though your plan covers the cost.
