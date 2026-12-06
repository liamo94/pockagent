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
- **After the provider refuses a chat as too long anyway.** If nothing has streamed yet,
  `ChatRunner` compacts and tries once more. This catches the estimate being wrong, and covers
  models whose limit we don't know. Claude Code's refusal arrives as plain text that
  `classifyError` reads too. (That's untested against the real Claude Code so far.)
- **When you choose Compact,** in the bar above the composer (which shows from 80%) or as Compact
  chat in ⌘K.

If no summary can be written (the small model fails, say), the request leaves out the oldest
messages until the rest fits (`dropOldest`), and a toast says so. Nothing is saved, so the next
request tries to summarise again. It always keeps your latest message, and starts with one of
yours, so a tool result is never sent without the call that asked for it.

## Trade-offs

- **A summary loses detail.** An exact error message or a line of code from early on may not
  survive. The prompt (`summary.md`) asks for exact names, numbers and code, but it's still a
  summary.
- **The summary model may not read it all.** When the summary model has no more room than the
  chat's own (a chat on Haiku, whose small model is Haiku too), the transcript is a little too
  long, so some turns from the middle are left out. The first one stays, since it usually says
  what the chat is for.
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
`build-context.test.ts` for what's sent, and the compaction tests in `chat-service.test.ts` for
the whole flow, including Stop while it summarises.
