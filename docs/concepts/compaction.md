# Compaction

Every request resends the whole chat (see [context](context.md)), so a chat that keeps going
eventually outgrows the model's context window and the provider refuses it: "prompt is too long".
**Compaction** makes room by replacing the older messages with a summary. The model loses their
exact wording but keeps the gist, and the chat carries on.

Claude Code, Codex and the ChatGPT and Claude apps all do some version of this. The choices that
differ are when to compact, what to keep word for word, and where the summary goes.

## In pockagent

```
before:  you · reply · you · reply · you · reply · you (latest)
after:   you · reply · you · reply · [summary] · you (latest)
sent:                               summary  +  you (latest)
```

- **What gets summarised.** Everything before your latest message, back to the last summary
  (`planCompaction` in `core/ai/context/compaction.ts`). The rule itself, `compactionRange`, is in
  `shared/compaction.ts`, because the UI uses it too, to offer Compact only when it would do
  something. Your latest message and the reply to it stay as they are, so the model still has the
  exact words it's answering.
- **Who writes it.** `Summariser`, with the same small model that writes titles (see
  [context](context.md#summarising)). When there's already a summary, the new one folds it in, so
  each summary covers the whole chat before it. This is a **rolling summary**.
- **Where it's saved.** As a message of its own (`role: 'summary'`), just above your latest
  message. `Compactor` (`core/chats/compactor.ts`) saves it only once it's written, so a summary
  that fails or that you stop leaves nothing behind. Stopping while it summarises before a reply
  saves a stopped reply, as Stop does at any other point, so Regenerate is there to try again.
- **What the model is sent.** `buildContext` finds the latest summary and leaves out every message
  before it. The summary goes at the end of the system prompt, under `compacted.md`, which tells
  the model to treat it as what was said before. It goes there rather than as a message, so the
  conversation still starts with one of yours and takes turns, which every provider accepts.
- **What you see.** All your messages stay. The ones the model no longer sees are dimmed, above a
  "Summarised" divider. Click the divider to read the summary.

## When it happens

- **Before a request,** when the chat's size passes 90% of the model's room (`COMPACT_AT`). The
  size starts from the provider's count of the last reply, where there is one, and estimates the
  rest (see [tokens and cost](tokens-and-cost.md#starting-from-the-providers-count)). It's below
  100% because the estimate runs low for code, and a summary costs less than a failed request.
  The estimate includes the tools' definitions, which go with every request and can be more than
  the chat itself once a few MCP servers are on; a summary can't shrink them, so leaving messages
  out counts them as fixed.
- **Between the steps of a reply.** Each tool result is added to the conversation, so a reply that
  started at 85% can pass the limit after a page or two fetched. Before each step after the first,
  the [agent loop](agent-loop.md) asks `makeRoom` whether the conversation still fits: its size is
  the last model call's input as the provider counted it, plus an estimate of what's been added
  since (`sizeBetweenSteps`). Past 90%, the chat's older messages are summarised there and then,
  and the loop goes on with the summary, your message and the reply's own steps so far. It
  happens at most once a reply: after it, there's nothing older than your message left.
- **After the provider refuses a chat as too long anyway.** If nothing has streamed yet,
  `ChatRunner` compacts and tries once more. This catches the estimate being wrong, and covers
  models whose limit we don't know. Claude Code's refusal arrives as plain text that
  `classifyError` reads too. (That's untested against the real Claude Code so far.)
- **Before a Retry** that picks up after a failed reply's tools, as before any other request.
- **When you choose Compact,** in the bar above the composer (which shows from 80%), as Compact
  chat in ⌘K, or as `/compact`. Text after it (`/compact the API decisions`) is added to the
  summary's instructions as a line of its own (`keepLine` in `core/ai/context/summariser.ts`), as
  Claude Code's `/compact` does: you're telling the small model what matters, which it can't know
  from the transcript alone. It isn't fenced off like the transcript is, because it's yours.

If no summary can be written (the small model fails, say), the request leaves out the oldest
messages until the rest fits (`dropOldest`), and a toast says so. Nothing is saved, so the next
request tries to summarise again. It never leaves out your latest message or anything after it (a
reply being continued, or the reply's own steps so far), and what's sent starts with one of yours,
so a tool result is never sent without the call that asked for it. When even that's too long, it
goes as it is and the provider says so. It measures each part by the estimate, scaled up to the
size the request was measured at, since that can start from the provider's count and the
estimate runs low for code.

### A harness's own session

Claude Code or Codex working in a folder keeps its own session, and carrying it on is sent only
your new message (see [harnesses](harnesses.md)). It makes its own room in that session, so
pockagent doesn't compact before such a reply: a summary there would cost a call and change
nothing it's sent. The bar above the composer doesn't warn then either. If the harness says its
session is too long, the chat is compacted and the retry starts a new session, which reads the
chat (summary and all) rather than the session that was too long.

### What's left

A reply whose own tool results fill the window has nothing older left to summarise or leave out,
so its next step is refused. Claude Code clears old tool results within a task; that's on
ROADMAP (Later).

## Trade-offs

- **A summary loses detail.** An exact error message or a line of code from early on may not
  survive. The prompt (`summary.md`) asks for exact names, numbers and code, but it's still a
  summary.
- **The summary model may need several goes.** When the summary model has no more room than the
  chat needs (a chat on Haiku, whose small model is Haiku too), it reads the chat in chunks, each
  folding in the summary so far (see [context](context.md#summarising)). A single message too long
  even for a chunk keeps its end.
- **Attachments don't survive as themselves.** A file sent before the summary is only what the
  summary says about it. Pinned context (Phase 6) is meant to fix this. That's why a PDF sent as
  a file can take at most half the model's room (see [context](context.md#pdfs)): one bigger than
  that would set off compaction by itself, and the next message would summarise it away.
- **Compacting costs a request,** to the small model, and its tokens are saved on the summary
  message.
- **It changes the start of the request,** so the [prompt cache](prompt-caching.md) starts over
  after each compaction. Compacting rarely and in one go, rather than trimming a little every turn, keeps that
  cost low.

The tests show each piece: `compaction.test.ts` for what's summarised and dropped,
`build-context.test.ts` for what's sent, `agent-loop.test.ts` for making room between steps, and
the compaction tests in `chat-service.test.ts` for the whole flow, including Stop while it
summarises, a tool's result filling the model mid-reply, Retry, and Claude Code's session.
